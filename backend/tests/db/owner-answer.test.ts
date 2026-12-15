/**
 * Pay first, then the owner answers (migration 000016) against the real SQL:
 * a request-to-book booking is paid through the server payment flow with an
 * in-memory Razorpay, the owner accepts or declines it (or doesn't answer in
 * time), refunds reach Razorpay, and the owner's earnings turn into payout
 * records.
 */
import { afterAll, describe, expect, it } from "vitest";
import { cancelBooking, createBookingOrder, verifyCheckout, type PaymentsDb } from "@backend/lib/payments/flow";
import { razorpayClient } from "@backend/lib/payments/razorpay";
import { toDriverBooking, type DriverBookingRow } from "@backend/lib/payments/booking-dto";
import { createBooking, type BookingDeps } from "@backend/lib/bookings/flow";
import { answerRequest, expireRequests, ownerBookings, ownerEarnings, OwnerFlowError, requestPayout } from "@backend/lib/owner/flow";
import { asUser, createUser, makeHostWithListing, pool } from "./helpers";
import { fakeRazorpay, TEST_KEY_ID, TEST_KEY_SECRET } from "../unit/payments/fake-razorpay";

const pgDb: PaymentsDb = {
  async call<T>(fn: string, args: Record<string, unknown>) {
    const names = Object.keys(args);
    const params = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
    const values = names.map((n) => (args[n] !== null && typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n]));
    return (await pool.query(`select public.${fn}(${params}) as r`, values)).rows[0].r as T;
  },
};
const deps: BookingDeps = { db: pgDb, toBooking: (row) => toDriverBooking(row, { supabaseUrl: "https://x.supabase.co" }) };

let n = 0;
const email = () => `own${Date.now()}_${n++}@example.test`;
const TERMS = "t-z0pppr";
const MIN = 60_000;
const dayIST = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + offset * 86_400_000));
const at = (day: string, hh: number, mm = 0) => new Date(`${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`).toISOString();
const one = async (sql: string, args: unknown[]) => (await pool.query(sql, args)).rows[0];

async function requestListing(policy = "moderate") {
  const l = await makeHostWithListing(email());
  await pool.query(
    `update public.properties set status = 'published', verified_at = now(), buffer_minutes = 0, instant_book = false, cancellation_policy = $2,
       house_rules = 'No overnight parking', restrictions = 'Reverse in, please' where id = $1`,
    [l.propertyId, policy],
  );
  await pool.query("update public.profiles set full_name = 'Arjun Mehta' where id = $1", [l.hostId]);
  await pool.query("insert into public.property_pricing (property_id, hourly_paise, min_duration_minutes, max_duration_minutes) values ($1, 4000, 60, 720)", [l.propertyId]);
  await pool.query(
    "insert into public.availability_schedules (property_id, weekday, start_time, end_time) select $1, d, '06:00'::time, '23:00'::time from generate_series(0, 6) d",
    [l.propertyId],
  );
  return l;
}

async function driver() {
  const id = await createUser(email(), "Ravi Kumar");
  const { rows } = await pool.query(
    "insert into public.vehicles (owner_id, vehicle_class, registration_number, make_model, length_cm, width_cm, height_cm) values ($1, 'sedan', 'KA01AB1234', 'Honda City', 440, 180, 150) returning id",
    [id],
  );
  return { id, vehicle: rows[0].id as string };
}

function payments() {
  const fake = fakeRazorpay();
  const rzp = razorpayClient({ keyId: TEST_KEY_ID, keySecret: TEST_KEY_SECRET, baseUrl: "https://fake.razorpay.test/v1", fetch: fake.fetch });
  return { fake, rzp };
}

/** A driver books a request-to-book space and pays for it. */
async function paidRequest(opts: { policy?: string; dayOffset?: number; hour?: number } = {}) {
  // dayOffset 2+ keeps the start well past the 15-minute answer window.
  const l = await requestListing(opts.policy);
  const d = await driver();
  const { fake, rzp } = payments();
  const day = dayIST(opts.dayOffset ?? 2);
  const hour = opts.hour ?? 10;
  const created = await createBooking(deps, {
    driverId: d.id, idempotencyKey: null,
    body: { parking_id: l.propertyId, vehicle_id: d.vehicle, starts_at: at(day, hour), ends_at: at(day, hour + 2), terms_version: TERMS },
  });
  const order = await createBookingOrder({ db: pgDb, rzp }, { driverId: d.id, bookingId: created.id, purpose: "booking" });
  const { payment, signature } = fake.pay(order.id);
  const v = await verifyCheckout({ db: pgDb, rzp, keySecret: TEST_KEY_SECRET }, { driverId: d.id, orderId: order.id, paymentId: payment.id, signature });
  return { l, d, fake, rzp, created, payment, v, bookingId: created.id, owner: { db: pgDb, rzp } };
}

async function driverView(bookingId: string, driverId: string) {
  const row = (await pool.query("select public.driver_booking_json($1, $2) as j", [bookingId, driverId])).rows[0].j as DriverBookingRow;
  return toDriverBooking(row, { supabaseUrl: "https://x.supabase.co", razorpayKeyId: TEST_KEY_ID });
}

afterAll(() => pool.end());

describe("pay first, then the owner answers", () => {
  it("holds a request-to-book time for payment, hides it from the owner until paid, then asks the owner", async () => {
    const l = await requestListing();
    const d = await driver();
    const day = dayIST(3);
    const b = await createBooking(deps, {
      driverId: d.id, idempotencyKey: null,
      body: { parking_id: l.propertyId, vehicle_id: d.vehicle, starts_at: at(day, 9), ends_at: at(day, 11), terms_version: TERMS },
    });
    expect(b).toMatchObject({ status: "payment_pending", needs_approval: true, payment_status: "not_started" });
    expect(Date.parse(b.hold_expires_at!) - Date.now()).toBeGreaterThan(9 * MIN);
    // Nothing for the owner yet: the driver hasn't paid.
    expect(await ownerBookings(pgDb, l.hostId)).toEqual([]);
    expect((await one("select count(*)::int as n from public.notifications where user_id = $1", [l.hostId])).n).toBe(0);

    const { fake, rzp } = payments();
    const order = await createBookingOrder({ db: pgDb, rzp }, { driverId: d.id, bookingId: b.id, purpose: "booking" });
    expect(order.amount_paise).toBe(b.total_paise);
    const { payment, signature } = fake.pay(order.id);
    const v = await verifyCheckout({ db: pgDb, rzp, keySecret: TEST_KEY_SECRET }, { driverId: d.id, orderId: order.id, paymentId: payment.id, signature });
    expect(v.result.status).toBe("captured");

    const after = await driverView(b.id, d.id);
    expect(after).toMatchObject({ status: "pending_approval", payment_status: "captured", needs_approval: true, access: null });
    const answerBy = Date.parse(after.hold_expires_at!);
    expect(answerBy - Date.now()).toBeGreaterThan(14 * MIN);
    expect(answerBy - Date.now()).toBeLessThanOrEqual(15 * MIN + 5000);
    // No earnings until the owner accepts.
    expect((await one("select count(*)::int as n from public.host_earnings where booking_id = $1", [b.id])).n).toBe(0);
    expect(await one("select title from public.notifications where user_id = $1 and booking_id = $2", [l.hostId, b.id])).toEqual({ title: "New paid booking request" });

    const [ob] = await ownerBookings(pgDb, l.hostId);
    expect(ob).toMatchObject({
      id: b.id, status: "pending_approval", paymentStatus: "paid", answerBy: after.hold_expires_at, bay: 1,
      parkingFeePaise: 8000, expectedPaise: 6800, customer: { name: "Ravi", initials: "RK" },
      vehicle: { type: "Sedan", model: "Honda City", plate_masked: "KA •••• 1234" },
    });
    expect(JSON.stringify(ob)).not.toContain("KA01AB1234");
  });

  it("confirms on accept, creates the owner's earnings at 15% commission, and tells the driver", async () => {
    const r = await paidRequest();
    const ob = await answerRequest(r.owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: true });
    expect(ob).toMatchObject({ status: "confirmed", answerBy: null, paymentStatus: "paid" });
    expect(await driverView(r.bookingId, r.d.id)).toMatchObject({ status: "confirmed", hold_expires_at: null });
    expect((await driverView(r.bookingId, r.d.id)).access?.address).toContain("JP Nagar");
    expect(await one("select gross_paise, commission_paise, net_paise, status from public.host_earnings where booking_id = $1", [r.bookingId]))
      .toEqual({ gross_paise: 8000, commission_paise: 1200, net_paise: 6800, status: "pending" });
    expect(await one("select title from public.notifications where user_id = $1 and booking_id = $2 and dedupe_key like 'confirmed:%'", [r.d.id, r.bookingId]))
      .toEqual({ title: "Arjun accepted. You're booked" });
    expect(r.fake.refunds).toHaveLength(0);
    // A second answer is refused.
    await expect(answerRequest(r.owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: false })).rejects.toMatchObject({ status: 409, code: "not_pending" });
  });

  it("declines with a full refund at Razorpay, fees included, and frees the time", async () => {
    const r = await paidRequest();
    const ob = await answerRequest(r.owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: false, reason: "Gate under repair" });
    expect(ob).toMatchObject({ status: "cancelled", cancellation: { reason: "Gate under repair" } });
    expect(r.fake.refunds).toHaveLength(1);
    expect(r.fake.refunds[0]).toMatchObject({ payment_id: r.payment.id, amount: r.created.total_paise });
    const dv = await driverView(r.bookingId, r.d.id);
    expect(dv).toMatchObject({ status: "cancelled", cancelled_by: "owner", refund_paise: r.created.total_paise });
    expect((await one("select count(*)::int as n from public.host_earnings where booking_id = $1", [r.bookingId])).n).toBe(0);
    expect(await one("select title, body from public.notifications where user_id = $1 and dedupe_key = $2", [r.d.id, `request-declined:driver:${r.bookingId}`]))
      .toMatchObject({ title: "Arjun declined your request", body: expect.stringContaining("full ₹89.44") });
    // The time is free again for another driver.
    const other = await driver();
    const again = await createBooking(deps, {
      driverId: other.id, idempotencyKey: null,
      body: { parking_id: r.l.propertyId, vehicle_id: other.vehicle, starts_at: r.created.starts_at, ends_at: r.created.ends_at, terms_version: TERMS },
    });
    expect(again.status).toBe("payment_pending");
  });

  it("expires a request nobody answered, refunds it in full, and refuses a late answer", async () => {
    const r = await paidRequest();
    await pool.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [r.bookingId]);
    // The owner answers after the deadline but before any sweep: too late, and the driver is refunded.
    await expect(answerRequest(r.owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: true }))
      .rejects.toMatchObject({ status: 409, code: "expired" });
    expect(r.fake.refunds).toHaveLength(1);
    expect(await driverView(r.bookingId, r.d.id)).toMatchObject({ status: "expired", refund_paise: r.created.total_paise });
    expect(await one("select title from public.notifications where user_id = $1 and dedupe_key = $2", [r.l.hostId, `request-expired:host:${r.bookingId}`]))
      .toEqual({ title: "Booking request expired" });

    // The sweep finds requests by itself too, and only once.
    const s = await paidRequest({ dayOffset: 4 });
    await pool.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [s.bookingId]);
    expect(await expireRequests(s.owner, { driverId: s.d.id })).toEqual({ expired: 1, refunded: 1 });
    expect(await expireRequests(s.owner, { driverId: s.d.id })).toEqual({ expired: 0, refunded: 0 });
    expect(s.fake.refunds[0]).toMatchObject({ amount: s.created.total_paise });
    expect((await one("select status from public.bookings where id = $1", [s.bookingId])).status).toBe("expired");
  });

  it("keeps the refund open for the cron when Razorpay can't be reached", async () => {
    const r = await paidRequest();
    await answerRequest({ db: pgDb, rzp: null }, { hostId: r.l.hostId, bookingId: r.bookingId, accept: false });
    expect(await one("select status, provider_refund_id, amount_paise from public.refunds where booking_id = $1", [r.bookingId]))
      .toEqual({ status: "pending", provider_refund_id: null, amount_paise: r.created.total_paise });
  });

  it("refunds a driver who withdraws a paid request in full, whatever the policy", async () => {
    const r = await paidRequest({ policy: "strict" });
    // Strict would refund nothing this close to the start.
    await pool.query("update public.bookings set starts_at = date_trunc('hour', now()) + interval '3 hours', ends_at = date_trunc('hour', now()) + interval '5 hours' where id = $1", [r.bookingId]);
    const c = await cancelBooking({ db: pgDb, rzp: r.rzp }, { driverId: r.d.id, bookingId: r.bookingId, reason: "Found a spot" });
    expect(c).toEqual({ refund_paise: r.created.total_paise, refund_sent: true });
    expect(await one("select title from public.notifications where user_id = $1 and booking_id = $2 and dedupe_key like 'cancelled:%'", [r.l.hostId, r.bookingId]))
      .toEqual({ title: "Booking request withdrawn" });
  });

  it("only lets the space's owner answer, and only through the server", async () => {
    const r = await paidRequest();
    const stranger = await makeHostWithListing(email());
    await expect(answerRequest(r.owner, { hostId: stranger.hostId, bookingId: r.bookingId, accept: true })).rejects.toMatchObject({ code: "P0002" });
    await expect(asUser(r.l.hostId, (c) => c.query("select public.owner_booking_answer($1, $2, true)", [r.bookingId, r.l.hostId])))
      .rejects.toMatchObject({ code: "42501" });
    await expect(asUser(r.l.hostId, (c) => c.query("select public.owner_payout_request($1)", [r.l.hostId]))).rejects.toMatchObject({ code: "42501" });
  });

  it("refunds a late payment on a request whose payment hold ran out", async () => {
    const l = await requestListing();
    const d = await driver();
    const { fake, rzp } = payments();
    const day = dayIST(5);
    const b = await createBooking(deps, {
      driverId: d.id, idempotencyKey: null,
      body: { parking_id: l.propertyId, vehicle_id: d.vehicle, starts_at: at(day, 9), ends_at: at(day, 10), terms_version: TERMS },
    });
    const order = await createBookingOrder({ db: pgDb, rzp }, { driverId: d.id, bookingId: b.id, purpose: "booking" });
    await pool.query("update public.bookings set status = 'expired' where id = $1", [b.id]);
    const { payment, signature } = fake.pay(order.id);
    const v = await verifyCheckout({ db: pgDb, rzp, keySecret: TEST_KEY_SECRET }, { driverId: d.id, orderId: order.id, paymentId: payment.id, signature });
    expect(v.result.status).toBe("failed");
    expect(fake.refunds[0]).toMatchObject({ amount: b.total_paise });
  });
});

describe("owner earnings and payout records", () => {
  it("makes earnings ready a day after the booking ends, records a payout, and settles it when ParkFee pays", async () => {
    const r = await paidRequest();
    await answerRequest(r.owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: true });
    let e = await ownerEarnings(pgDb, r.l.hostId);
    expect(e.entries).toHaveLength(1);
    expect(e.entries[0]).toMatchObject({ bookingId: r.bookingId, grossPaise: 8000, commissionPaise: 1200, refundPaise: 0, status: "pending", customerName: "Ravi" });
    expect(e.payout).toMatchObject({ eligiblePaise: 0, pendingPaise: 6800, canRequest: false, manual: true, commissionBps: 1500 });
    await expect(requestPayout(pgDb, r.l.hostId)).rejects.toMatchObject({ code: "nothing" });

    // The booking ended two days ago and was completed.
    await pool.query(
      "update public.bookings set starts_at = now() - interval '50 hours', ends_at = now() - interval '48 hours', status = 'active' where id = $1",
      [r.bookingId]);
    await pool.query("update public.bookings set status = 'completed' where id = $1", [r.bookingId]);
    e = await ownerEarnings(pgDb, r.l.hostId);
    expect(e.entries[0].status).toBe("available");
    expect(e.payout).toMatchObject({ eligiblePaise: 6800, pendingPaise: 0, canRequest: true });

    e = await requestPayout(pgDb, r.l.hostId);
    expect(e.payout).toMatchObject({ eligiblePaise: 0, inPayoutPaise: 6800, canRequest: false });
    expect(e.payout.history).toEqual([expect.objectContaining({ amountPaise: 6800, status: "processing", bookings: 1, reference: null })]);
    expect(e.entries[0]).toMatchObject({ status: "in_payout", payoutId: e.payout.history[0].id });
    expect(await one("select title from public.notifications where user_id = $1 and kind = 'payout'", [r.l.hostId])).toEqual({ title: "Payout requested" });
    await expect(requestPayout(pgDb, r.l.hostId)).rejects.toBeInstanceOf(OwnerFlowError);

    await pgDb.call("payout_mark", { p_payout: e.payout.history[0].id, p_status: "processed", p_reference: "UTR123456" });
    e = await ownerEarnings(pgDb, r.l.hostId);
    expect(e.payout).toMatchObject({ paidPaise: 6800, inPayoutPaise: 0 });
    expect(e.payout.history[0]).toMatchObject({ status: "settled", reference: "UTR123456" });
    expect(e.entries[0].status).toBe("settled");
  });

  it("shows a partial refund on the ledger as the refunded part of the fee", async () => {
    const r = await paidRequest();
    await answerRequest(r.owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: true });
    // Moderate policy, less than 6 hours before the start: half the parking fee back.
    await pool.query("update public.bookings set starts_at = date_trunc('hour', now()) + interval '3 hours', ends_at = date_trunc('hour', now()) + interval '5 hours' where id = $1", [r.bookingId]);
    const c = await cancelBooking({ db: pgDb, rzp: r.rzp }, { driverId: r.d.id, bookingId: r.bookingId, reason: "" });
    expect(c.refund_paise).toBe(4000);
    const e = await ownerEarnings(pgDb, r.l.hostId);
    expect(e.entries[0]).toMatchObject({ grossPaise: 8000, refundPaise: 4000, commissionPaise: 600 });
    expect(e.payout.pendingPaise).toBe(3400);
  });
});
