/**
 * Request-to-book with cash on arrival (migrations 000016 and 000018) against
 * the real SQL: the driver asks, the owner accepts or declines (or doesn't
 * answer in time). Nothing is paid in ParkFee, so a decline or an expiry just
 * frees the time, and an accepted request tells the driver how much cash to
 * bring.
 */
import { afterAll, describe, expect, it } from "vitest";
import { toDriverBooking, type DriverBookingRow } from "@backend/lib/bookings/booking-dto";
import { cancelBooking as driverCancel, createBooking, type BookingDeps } from "@backend/lib/bookings/flow";
import { answerRequest, expireRequests, ownerBookings } from "@backend/lib/owner/flow";
import type { ServerDb } from "@backend/lib/server-db";
import { asUser, createUser, makeHostWithListing, pool } from "./helpers";

/** ServerDb over pg, calling the functions with named arguments like supabase.rpc does. */
const pgDb: ServerDb = {
  async call<T>(fn: string, args: Record<string, unknown>) {
    const names = Object.keys(args);
    const params = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
    const values = names.map((n) => (args[n] !== null && typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n]));
    return (await pool.query(`select public.${fn}(${params}) as r`, values)).rows[0].r as T;
  },
};
const deps: BookingDeps = { db: pgDb, toBooking: (row) => toDriverBooking(row, { supabaseUrl: "https://x.supabase.co" }) };
const owner = { db: pgDb };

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

/** A driver asks to park on a request-to-book space. */
async function request(opts: { policy?: string; dayOffset?: number; hour?: number } = {}) {
  // dayOffset 2+ keeps the start well past the 15-minute answer window.
  const l = await requestListing(opts.policy);
  const d = await driver();
  const day = dayIST(opts.dayOffset ?? 2);
  const hour = opts.hour ?? 10;
  const created = await createBooking(deps, {
    driverId: d.id, idempotencyKey: null,
    body: { parking_id: l.propertyId, vehicle_id: d.vehicle, starts_at: at(day, hour), ends_at: at(day, hour + 2), terms_version: TERMS },
  });
  return { l, d, created, bookingId: created.id };
}

async function driverView(bookingId: string, driverId: string) {
  const row = (await pool.query("select public.driver_booking_json($1, $2) as j", [bookingId, driverId])).rows[0].j as DriverBookingRow;
  return toDriverBooking(row, { supabaseUrl: "https://x.supabase.co" });
}

afterAll(() => pool.end());

describe("request to book, paid in cash on arrival", () => {
  it("asks the owner straight away, with nothing to pay now", async () => {
    const r = await request({ dayOffset: 3 });
    expect(r.created).toMatchObject({
      status: "pending_approval", needs_approval: true, access: null, total_paise: 8000,
      cash: { amount_paise: 8000, status: "due", received_at: null, reported_at: null },
    });
    const answerBy = Date.parse(r.created.hold_expires_at!);
    expect(answerBy - Date.now()).toBeGreaterThan(14 * MIN);
    expect(answerBy - Date.now()).toBeLessThanOrEqual(15 * MIN + 5000);
    // No fee or commission: the owner keeps the whole parking fee.
    expect(await one("select service_fee_paise, tax_paise, commission_paise, host_payout_paise from public.bookings where id = $1", [r.bookingId]))
      .toEqual({ service_fee_paise: 0, tax_paise: 0, commission_paise: 0, host_payout_paise: 8000 });
    expect(await one("select title, body, link from public.notifications where user_id = $1 and booking_id = $2", [r.l.hostId, r.bookingId]))
      .toEqual({ title: "New booking request", body: expect.stringContaining("They pay you ₹80 in cash when they arrive."), link: `/host/bookings/${r.bookingId}` });
    expect(await one("select title, body from public.notifications where user_id = $1 and booking_id = $2", [r.d.id, r.bookingId]))
      .toMatchObject({ title: "Request sent to Arjun", body: expect.stringContaining("You pay nothing now") });

    const [ob] = await ownerBookings(pgDb, r.l.hostId);
    expect(ob).toMatchObject({
      id: r.bookingId, status: "pending_approval", answerBy: r.created.hold_expires_at, bay: 1,
      parkingFeePaise: 8000, expectedPaise: 8000, cash: { amountPaise: 8000, status: "due" },
      customer: { name: "Ravi", initials: "RK" }, vehicle: { type: "Sedan", model: "Honda City", plate_masked: "KA •••• 1234" },
    });
    expect(JSON.stringify(ob)).not.toContain("KA01AB1234");
  });

  it("confirms on accept and tells the driver how much cash to bring", async () => {
    const r = await request();
    const ob = await answerRequest(owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: true });
    expect(ob).toMatchObject({ status: "confirmed", answerBy: null, cash: { status: "due", amountPaise: 8000 } });
    const dv = await driverView(r.bookingId, r.d.id);
    expect(dv).toMatchObject({ status: "confirmed", hold_expires_at: null, cash: { amount_paise: 8000, status: "due" } });
    expect(dv.access?.address).toContain("JP Nagar");
    expect(await one("select title, body from public.notifications where user_id = $1 and dedupe_key = $2", [r.d.id, `confirmed:driver:${r.bookingId}`]))
      .toEqual({ title: "Arjun accepted. You're booked", body: expect.stringContaining("Pay Arjun ₹80 in cash when you arrive.") });
    // A second answer is refused.
    await expect(answerRequest(owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: false })).rejects.toMatchObject({ status: 409, code: "not_pending" });
  });

  it("declines without any refund, since nothing was paid, and frees the time", async () => {
    const r = await request();
    const ob = await answerRequest(owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: false, reason: "Gate under repair" });
    expect(ob).toMatchObject({ status: "cancelled", cancellation: { reason: "Gate under repair" }, cash: { status: "none" } });
    expect(await driverView(r.bookingId, r.d.id)).toMatchObject({ status: "cancelled", cancelled_by: "owner", cash: { status: "none" } });
    expect(await one("select title, body from public.notifications where user_id = $1 and dedupe_key = $2", [r.d.id, `request-declined:driver:${r.bookingId}`]))
      .toEqual({ title: "Arjun declined your request", body: "You haven't paid anything. Try another space nearby." });
    // The time is free again for another driver.
    const other = await driver();
    const again = await createBooking(deps, {
      driverId: other.id, idempotencyKey: null,
      body: { parking_id: r.l.propertyId, vehicle_id: other.vehicle, starts_at: r.created.starts_at, ends_at: r.created.ends_at, terms_version: TERMS },
    });
    expect(again.status).toBe("pending_approval");
  });

  it("expires a request nobody answered and refuses a late answer", async () => {
    const r = await request();
    await pool.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [r.bookingId]);
    await expect(answerRequest(owner, { hostId: r.l.hostId, bookingId: r.bookingId, accept: true }))
      .rejects.toMatchObject({ status: 409, code: "expired" });
    expect(await driverView(r.bookingId, r.d.id)).toMatchObject({ status: "expired", cash: { status: "none" } });
    expect(await one("select title from public.notifications where user_id = $1 and dedupe_key = $2", [r.l.hostId, `request-expired:host:${r.bookingId}`]))
      .toEqual({ title: "Booking request expired" });

    // The sweep finds requests by itself too, and only once.
    const s = await request({ dayOffset: 4 });
    await pool.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [s.bookingId]);
    expect(await expireRequests(owner, { driverId: s.d.id })).toEqual({ expired: 1 });
    expect(await expireRequests(owner, { driverId: s.d.id })).toEqual({ expired: 0 });
    expect((await one("select status from public.bookings where id = $1", [s.bookingId])).status).toBe("expired");
  });

  it("an unanswered request that ran out doesn't block a new booking of the same time", async () => {
    const r = await request({ dayOffset: 5 });
    await pool.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [r.bookingId]);
    const other = await driver();
    const again = await createBooking(deps, {
      driverId: other.id, idempotencyKey: null,
      body: { parking_id: r.l.propertyId, vehicle_id: other.vehicle, starts_at: r.created.starts_at, ends_at: r.created.ends_at, terms_version: TERMS },
    });
    expect(again.status).toBe("pending_approval");
    expect((await one("select status from public.bookings where id = $1", [r.bookingId])).status).toBe("expired");
  });

  it("lets the driver withdraw a request for free, whatever the policy, and tells the owner", async () => {
    const r = await request({ policy: "strict" });
    await pool.query("update public.bookings set starts_at = date_trunc('hour', now()) + interval '3 hours', ends_at = date_trunc('hour', now()) + interval '5 hours' where id = $1", [r.bookingId]);
    const b = await driverCancel(deps, { driverId: r.d.id, bookingId: r.bookingId, reason: "Found a spot" });
    expect(b).toMatchObject({ status: "cancelled", cancelled_by: "driver", cash: { status: "none" } });
    expect(await one("select title from public.notifications where user_id = $1 and booking_id = $2 and dedupe_key like 'cancelled:%'", [r.l.hostId, r.bookingId]))
      .toEqual({ title: "Booking request withdrawn" });
    await expect(driverCancel(deps, { driverId: r.d.id, bookingId: r.bookingId, reason: "" })).rejects.toMatchObject({ status: 409, code: "not_cancellable" });
  });

  it("only lets the space's owner answer, and only through the server", async () => {
    const r = await request();
    const stranger = await makeHostWithListing(email());
    await expect(answerRequest(owner, { hostId: stranger.hostId, bookingId: r.bookingId, accept: true })).rejects.toMatchObject({ code: "P0002" });
    await expect(asUser(r.l.hostId, (c) => c.query("select public.owner_booking_answer($1, $2, true)", [r.bookingId, r.l.hostId])))
      .rejects.toMatchObject({ code: "42501" });
    await expect(asUser(r.l.hostId, (c) => c.query("select public.owner_booking_cash($1, $2, true)", [r.bookingId, r.l.hostId])))
      .rejects.toMatchObject({ code: "42501" });
  });

  it("has no payment functions left", async () => {
    for (const fn of ["payment_capture", "refund_open", "owner_payout_request", "owner_earnings_json", "admin_refund", "booking_payment_status"]) {
      expect((await one("select count(*)::int as n from pg_proc where proname = $1", [fn])).n).toBe(0);
    }
    expect(await one("select value #>> '{}' as v from public.platform_config where key = 'commission_bps'", [])).toEqual({ v: "0" });
  });
});
