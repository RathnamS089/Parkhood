/**
 * The host workspace on the shared backend (migration 000017) against the real
 * SQL: the owner checks a driver in with the code from their booking, confirms
 * they've left, and cancels a booking (full refund at Razorpay, no earning).
 * Also: the weekly hours the host workspace writes mean what it shows.
 */
import { afterAll, describe, expect, it } from "vitest";
import { createBookingOrder, verifyCheckout, type PaymentsDb } from "@backend/lib/payments/flow";
import { razorpayClient } from "@backend/lib/payments/razorpay";
import { toDriverBooking, type DriverBookingRow } from "@backend/lib/payments/booking-dto";
import { createBooking, type BookingDeps } from "@backend/lib/bookings/flow";
import { checkInCredentialMatches } from "@backend/lib/bookings/access-codes";
import { cancelBooking, checkInBooking, departBooking, ownerEarnings } from "@backend/lib/owner/flow";
import { weekToWindows } from "@backend/lib/owner/listing-map";
import { OWNER_WEEKDAYS } from "@shared/owner/types";
import { asUser, createUser, insertBooking, makeHostWithListing, pool } from "./helpers";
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
const SECRET = "test-access-secret";

let n = 0;
const email = () => `ows${Date.now()}_${n++}@example.test`;
const TERMS = "t-z0pppr";
const dayIST = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + offset * 86_400_000));
const at = (day: string, hh: number) => new Date(`${day}T${String(hh).padStart(2, "0")}:00:00+05:30`).toISOString();
const one = async (sql: string, args: unknown[]) => (await pool.query(sql, args)).rows[0];

async function listing() {
  const l = await makeHostWithListing(email());
  await pool.query(
    `update public.properties set status = 'published', verified_at = now(), buffer_minutes = 0, instant_book = true, cancellation_policy = 'moderate',
       house_rules = 'No overnight parking', restrictions = 'Reverse in, please' where id = $1`,
    [l.propertyId],
  );
  await pool.query("update public.profiles set full_name = 'Arjun Mehta' where id = $1", [l.hostId]);
  await pool.query("insert into public.property_pricing (property_id, hourly_paise, min_duration_minutes, max_duration_minutes) values ($1, 4000, 60, 720)", [l.propertyId]);
  await pool.query(
    "insert into public.availability_schedules (property_id, weekday, start_time, end_time) select $1, d, '00:00'::time, '24:00'::time from generate_series(0, 6) d",
    [l.propertyId],
  );
  return l;
}

/** A driver books an instant-book space and pays: confirmed. */
async function confirmed(dayOffset = 2) {
  const l = await listing();
  const driverId = await createUser(email(), "Ravi Kumar");
  const { rows } = await pool.query(
    "insert into public.vehicles (owner_id, vehicle_class, registration_number, make_model) values ($1, 'sedan', 'KA01AB1234', 'Honda City') returning id",
    [driverId],
  );
  const fake = fakeRazorpay();
  const rzp = razorpayClient({ keyId: TEST_KEY_ID, keySecret: TEST_KEY_SECRET, baseUrl: "https://fake.razorpay.test/v1", fetch: fake.fetch });
  const day = dayIST(dayOffset);
  const created = await createBooking(deps, {
    driverId, idempotencyKey: null,
    body: { parking_id: l.propertyId, vehicle_id: rows[0].id, starts_at: at(day, 10), ends_at: at(day, 12), terms_version: TERMS },
  });
  const order = await createBookingOrder({ db: pgDb, rzp }, { driverId, bookingId: created.id, purpose: "booking" });
  const { payment, signature } = fake.pay(order.id);
  await verifyCheckout({ db: pgDb, rzp, keySecret: TEST_KEY_SECRET }, { driverId, orderId: order.id, paymentId: payment.id, signature });
  return { l, driverId, fake, rzp, created, payment, bookingId: created.id, owner: { db: pgDb, rzp } };
}

/** Moves the booking so it starts in a few minutes (inside the check-in window). */
const startSoon = (id: string) =>
  pool.query("update public.bookings set starts_at = now() + interval '5 minutes', ends_at = now() + interval '125 minutes' where id = $1", [id]);

async function driverView(bookingId: string, driverId: string, accessSecret?: string) {
  const row = (await pool.query("select public.driver_booking_json($1, $2) as j", [bookingId, driverId])).rows[0].j as DriverBookingRow;
  return toDriverBooking(row, { supabaseUrl: "https://x.supabase.co", razorpayKeyId: TEST_KEY_ID, accessSecret });
}

afterAll(() => pool.end());

describe("the owner at the space", () => {
  it("shows the driver a code once confirmed, which the owner's check-in accepts", async () => {
    const r = await confirmed();
    const dv = await driverView(r.bookingId, r.driverId, SECRET);
    expect(dv.access).toMatchObject({ check_in_method: "otp", otp: expect.stringMatching(/^\d{6}$/), qr_payload: expect.stringMatching(/^parkfee:check-in:v1:/) });
    expect(checkInCredentialMatches(SECRET, r.bookingId, { method: "otp", otp: dv.access!.otp! })).toBe(true);
    expect(checkInCredentialMatches(SECRET, r.bookingId, { method: "qr", qr_payload: dv.access!.qr_payload! })).toBe(true);
    // Without the secret the driver checks themselves in, as before.
    expect((await driverView(r.bookingId, r.driverId)).access).toMatchObject({ check_in_method: "self", otp: null, qr_payload: null });

    await expect(checkInBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, method: "otp" })).rejects.toMatchObject({ status: 409, code: "too_early" });
    await startSoon(r.bookingId);
    const ob = await checkInBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, method: "otp" });
    expect(ob).toMatchObject({ status: "active", checkedInAt: expect.any(String) });
    expect(await one("select check_in_method from public.parking_sessions where booking_id = $1", [r.bookingId])).toEqual({ check_in_method: "otp" });
    expect(await one("select title, link from public.notifications where user_id = $1 and dedupe_key = $2", [r.driverId, `checked-in:driver:${r.bookingId}`]))
      .toEqual({ title: "You're checked in", link: `/bookings/${r.bookingId}/active` });
    // Once in, a second check-in is refused.
    await expect(checkInBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, method: "qr" })).rejects.toMatchObject({ status: 409, code: "not_confirmed" });
  });

  it("only lets the space's owner act on the booking", async () => {
    const r = await confirmed();
    const other = await makeHostWithListing(email());
    await expect(checkInBooking(pgDb, { hostId: other.hostId, bookingId: r.bookingId, method: "otp" })).rejects.toThrow(/booking not found/);
    await expect(cancelBooking({ db: pgDb, rzp: null }, { hostId: other.hostId, bookingId: r.bookingId, reason: "Other" })).rejects.toThrow(/booking not found/);
  });

  it("checks the car out when the owner confirms it left, and tells the driver", async () => {
    const r = await confirmed();
    await expect(departBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId })).rejects.toMatchObject({ status: 409, code: "not_active" });
    await startSoon(r.bookingId);
    await checkInBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, method: "qr" });
    const ob = await departBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId });
    expect(ob).toMatchObject({ status: "completed", checkedOutAt: expect.any(String) });
    expect((await one("select checkout_confirmed_by_host_at is not null as yes from public.parking_sessions where booking_id = $1", [r.bookingId])).yes).toBe(true);
    expect(await one("select title, body from public.notifications where user_id = $1 and dedupe_key = $2", [r.driverId, `checked-out:driver:${r.bookingId}`]))
      .toEqual({ title: "Checked out", body: "The owner confirmed you've left. Thanks for parking with ParkFee." });
  });
});

describe("the owner cancels", () => {
  it("refunds the driver everything at Razorpay, reverses the earning and tells the driver", async () => {
    const r = await confirmed();
    expect(await one("select status, net_paise from public.host_earnings where booking_id = $1", [r.bookingId])).toEqual({ status: "pending", net_paise: 6800 });
    const ob = await cancelBooking(r.owner, { hostId: r.l.hostId, bookingId: r.bookingId, reason: "Maintenance: gate motor broken" });
    expect(ob).toMatchObject({ status: "cancelled", cancellation: { reason: "Maintenance: gate motor broken" }, refundPaise: r.created.total_paise });
    expect(r.fake.refunds).toHaveLength(1);
    expect(r.fake.refunds[0]).toMatchObject({ payment_id: r.payment.id, amount: r.created.total_paise });
    expect(await one("select status, net_paise from public.host_earnings where booking_id = $1", [r.bookingId])).toEqual({ status: "reversed", net_paise: 0 });
    expect(await driverView(r.bookingId, r.driverId)).toMatchObject({ status: "cancelled", cancelled_by: "owner", refund_paise: r.created.total_paise });
    expect(await one("select title, body from public.notifications where user_id = $1 and dedupe_key = $2", [r.driverId, `cancelled-by-host:driver:${r.bookingId}`]))
      .toMatchObject({ title: "Arjun cancelled your booking", body: expect.stringContaining(`full ₹${(r.created.total_paise / 100).toFixed(2)}`) });
    expect((await ownerEarnings(pgDb, r.l.hostId)).payout.pendingPaise).toBe(0);
    // Twice is refused.
    await expect(cancelBooking(r.owner, { hostId: r.l.hostId, bookingId: r.bookingId, reason: "Other" })).rejects.toMatchObject({ status: 409, code: "not_cancellable" });
  });

  it("keeps the refund open for the cron when Razorpay can't be reached, and won't cancel mid-payment", async () => {
    const r = await confirmed();
    await cancelBooking({ db: pgDb, rzp: null }, { hostId: r.l.hostId, bookingId: r.bookingId, reason: "Emergency" });
    expect(await one("select status, provider_refund_id, amount_paise from public.refunds where booking_id = $1", [r.bookingId]))
      .toEqual({ status: "pending", provider_refund_id: null, amount_paise: r.created.total_paise });

    // A driver who is paying right now (a payment hold) can't be cancelled under them.
    const l = await listing();
    const driverId = await createUser(email(), "Meera Rao");
    const day = dayIST(4);
    const paying = await insertBooking(pool, { propertyId: l.propertyId, spaceId: l.spaceA, hostId: l.hostId, driverId, start: at(day, 9), end: at(day, 11) });
    await expect(cancelBooking({ db: pgDb, rzp: null }, { hostId: l.hostId, bookingId: paying, reason: "Other" })).rejects.toMatchObject({ status: 409, code: "paying" });
  });
});

describe("weekly hours from the host workspace", () => {
  it("writes overnight and 24-hour days that open when the host workspace says", async () => {
    const l = await makeHostWithListing(email());
    const week = OWNER_WEEKDAYS.map((day) => ({ day, enabled: false, opens: "09:00", closes: "18:00", overnight: false }));
    week[0] = { day: "Mon", enabled: true, opens: "20:00", closes: "06:00", overnight: true };
    week[2] = { day: "Wed", enabled: true, opens: "18:00", closes: "00:00", overnight: true };
    week[4] = { day: "Fri", enabled: true, opens: "07:00", closes: "07:00", overnight: true };
    await asUser(l.hostId, (c) => c.query("select public.set_weekly_schedule($1, $2)", [l.propertyId, JSON.stringify(weekToWindows(week))]));
    // A Monday in the future (IST), and checks on the open ranges the booking SQL uses.
    const monday = [...Array(14).keys()].map((i) => dayIST(i + 1)).find((d) => new Date(`${d}T12:00:00+05:30`).getUTCDay() === 1)!;
    const plus = (d: string, days: number) => new Date(Date.parse(`${d}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const open = async (from: string, to: string) =>
      (await one("select public.property_open_ranges($1, $2, $3) @> tstzrange($2, $3) as ok", [l.propertyId, from, to])).ok as boolean;
    const ist = (d: string, t: string) => new Date(`${d}T${t}:00+05:30`).toISOString();
    expect(await open(ist(monday, "21:00"), ist(plus(monday, 1), "05:30"))).toBe(true);
    expect(await open(ist(plus(monday, 1), "05:30"), ist(plus(monday, 1), "06:30"))).toBe(false);
    expect(await open(ist(plus(monday, 2), "18:00"), ist(plus(monday, 2), "23:59"))).toBe(true);
    expect(await open(ist(plus(monday, 4), "07:00"), ist(plus(monday, 5), "06:59"))).toBe(true);
    expect(await open(ist(plus(monday, 5), "06:30"), ist(plus(monday, 5), "07:30"))).toBe(false);
  });
});
