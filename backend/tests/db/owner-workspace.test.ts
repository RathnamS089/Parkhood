/**
 * The host workspace on the shared backend (migrations 000017 and 000018)
 * against the real SQL: the owner checks a driver in with the code from their
 * booking, is told to collect the cash, marks it received (or not received,
 * which opens a dispute), confirms the car has left, and cancels a booking
 * (nothing to refund). Also: the weekly hours the host workspace writes mean
 * what it shows.
 */
import { afterAll, describe, expect, it } from "vitest";
import { toDriverBooking, type DriverBookingRow } from "@backend/lib/bookings/booking-dto";
import { createBooking, extendBooking, type BookingDeps } from "@backend/lib/bookings/flow";
import { checkInCredentialMatches } from "@backend/lib/bookings/access-codes";
import { cancelBooking, checkInBooking, departBooking, markCash } from "@backend/lib/owner/flow";
import { weekToWindows } from "@backend/lib/owner/listing-map";
import type { ServerDb } from "@backend/lib/server-db";
import { OWNER_WEEKDAYS } from "@shared/owner/types";
import { asUser, makeHostWithListing, createUser, pool } from "./helpers";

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

/** A driver books an instant-book space: confirmed straight away, ₹80 cash on arrival. */
async function confirmed(dayOffset = 2) {
  const l = await listing();
  const driverId = await createUser(email(), "Ravi Kumar");
  const { rows } = await pool.query(
    "insert into public.vehicles (owner_id, vehicle_class, registration_number, make_model) values ($1, 'sedan', 'KA01AB1234', 'Honda City') returning id",
    [driverId],
  );
  const day = dayIST(dayOffset);
  const created = await createBooking(deps, {
    driverId, idempotencyKey: null,
    body: { parking_id: l.propertyId, vehicle_id: rows[0].id, starts_at: at(day, 10), ends_at: at(day, 12), terms_version: TERMS },
  });
  return { l, driverId, created, bookingId: created.id };
}

/** Moves the booking so it starts in a few minutes (inside the check-in window), on 30-minute steps. */
const startSoon = (id: string) =>
  pool.query(
    `update public.bookings set starts_at = to_timestamp(ceil(extract(epoch from now() + interval '1 minute') / 1800) * 1800),
       ends_at = to_timestamp(ceil(extract(epoch from now() + interval '1 minute') / 1800) * 1800) + interval '2 hours' where id = $1`,
    [id],
  );

async function driverView(bookingId: string, driverId: string, accessSecret?: string) {
  const row = (await pool.query("select public.driver_booking_json($1, $2) as j", [bookingId, driverId])).rows[0].j as DriverBookingRow;
  return toDriverBooking(row, { supabaseUrl: "https://x.supabase.co", accessSecret });
}

/** Booked, then checked in by the owner: the cash is due now. */
async function arrived() {
  const r = await confirmed();
  await startSoon(r.bookingId);
  await checkInBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, method: "otp" });
  return r;
}

afterAll(() => pool.end());

describe("the owner at the space", () => {
  it("shows the driver a code once confirmed, which the owner's check-in accepts, then asks the owner to collect the cash", async () => {
    const r = await confirmed();
    const dv = await driverView(r.bookingId, r.driverId, SECRET);
    expect(dv).toMatchObject({ status: "confirmed", cash: { amount_paise: 8000, status: "due" } });
    expect(dv.access).toMatchObject({ check_in_method: "otp", otp: expect.stringMatching(/^\d{6}$/), qr_payload: expect.stringMatching(/^parkfee:check-in:v1:/) });
    expect(checkInCredentialMatches(SECRET, r.bookingId, { method: "otp", otp: dv.access!.otp! })).toBe(true);
    expect(checkInCredentialMatches(SECRET, r.bookingId, { method: "qr", qr_payload: dv.access!.qr_payload! })).toBe(true);
    // Without the secret the driver checks themselves in, as before.
    expect((await driverView(r.bookingId, r.driverId)).access).toMatchObject({ check_in_method: "self", otp: null, qr_payload: null });

    await expect(checkInBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, method: "otp" })).rejects.toMatchObject({ status: 409, code: "too_early" });
    await startSoon(r.bookingId);
    const ob = await checkInBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, method: "otp" });
    expect(ob).toMatchObject({ status: "active", checkedInAt: expect.any(String), cash: { status: "due", amountPaise: 8000 } });
    expect(await one("select check_in_method from public.parking_sessions where booking_id = $1", [r.bookingId])).toEqual({ check_in_method: "otp" });
    // The owner: "Driver arrived: collect ₹80 cash".
    expect(await one("select kind, title, body, link from public.notifications where user_id = $1 and dedupe_key = $2", [r.l.hostId, `checked-in:host:${r.bookingId}`]))
      .toEqual({
        kind: "cash", title: "Driver arrived: collect ₹80 cash", link: `/host/bookings/${r.bookingId}`,
        body: expect.stringContaining("Ravi has parked and is booked until"),
      });
    // The driver: pay now.
    expect(await one("select title, body, link from public.notifications where user_id = $1 and dedupe_key = $2", [r.driverId, `checked-in:driver:${r.bookingId}`]))
      .toEqual({ title: "You're checked in", body: expect.stringContaining("Pay Arjun ₹80 in cash now."), link: `/bookings/${r.bookingId}/active` });
    // Once in, a second check-in is refused.
    await expect(checkInBooking(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, method: "qr" })).rejects.toMatchObject({ status: 409, code: "not_confirmed" });
  });

  it("only lets the space's owner act on the booking", async () => {
    const r = await confirmed();
    const other = await makeHostWithListing(email());
    await expect(checkInBooking(pgDb, { hostId: other.hostId, bookingId: r.bookingId, method: "otp" })).rejects.toThrow(/booking not found/);
    await expect(cancelBooking(owner, { hostId: other.hostId, bookingId: r.bookingId, reason: "Other" })).rejects.toThrow(/booking not found/);
    await expect(markCash(pgDb, { hostId: other.hostId, bookingId: r.bookingId, received: true })).rejects.toThrow(/booking not found/);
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

describe("cash on arrival", () => {
  it("can't be marked before the driver arrives", async () => {
    const r = await confirmed();
    await expect(markCash(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, received: true })).rejects.toMatchObject({ status: 409, code: "not_arrived" });
  });

  it("marks the cash received, and the driver sees it", async () => {
    const r = await arrived();
    const ob = await markCash(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, received: true });
    expect(ob.cash).toMatchObject({ status: "received", amountPaise: 8000, receivedAt: expect.any(String) });
    expect(await driverView(r.bookingId, r.driverId)).toMatchObject({ cash: { status: "received", amount_paise: 8000, received_at: expect.any(String) } });
    expect(await one("select kind, title, body from public.notifications where user_id = $1 and dedupe_key = $2", [r.driverId, `cash-received:driver:${r.bookingId}`]))
      .toEqual({ kind: "cash", title: "Cash received", body: "Arjun marked your ₹80 cash as received. Thanks for parking with ParkFee." });
    // Received is final.
    await expect(markCash(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, received: true })).rejects.toMatchObject({ status: 409, code: "already_received" });
    await expect(markCash(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, received: false })).rejects.toMatchObject({ status: 409, code: "already_received" });
  });

  it("reports cash not received as a dispute for the admin space, and settles it if the cash turns up", async () => {
    const r = await arrived();
    const ob = await markCash(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, received: false, note: "Driver said they'd pay later" });
    expect(ob.cash).toMatchObject({ status: "not_received", reportedAt: expect.any(String) });
    const d = await one("select id, reason, description, raised_by, status from public.disputes where booking_id = $1", [r.bookingId]);
    expect(d).toMatchObject({
      reason: "cash_not_received", raised_by: r.l.hostId, status: "open",
      description: expect.stringMatching(/^The owner says the ₹80 cash for booking .+ was not received\. Note: Driver said they'd pay later$/),
    });
    expect(await one("select title from public.notifications where user_id = $1 and dedupe_key = $2", [r.driverId, `cash-not-received:driver:${r.bookingId}`]))
      .toEqual({ title: "Arjun says the cash wasn't received" });
    await expect(markCash(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, received: false })).rejects.toMatchObject({ status: 409, code: "already_reported" });

    // The driver paid after all.
    expect((await markCash(pgDb, { hostId: r.l.hostId, bookingId: r.bookingId, received: true })).cash.status).toBe("received");
    expect(await one("select status, resolution from public.disputes where id = $1", [d.id]))
      .toEqual({ status: "resolved", resolution: "The owner marked the cash as received." });
  });

  it("adds an extension to the cash and tells the owner how much more to collect", async () => {
    const r = await arrived();
    const b = await driverView(r.bookingId, r.driverId);
    const newEnd = new Date(Date.parse(b.ends_at) + 60 * 60_000).toISOString();
    const extended = await extendBooking(deps, { driverId: r.driverId, bookingId: r.bookingId, newEndsAt: newEnd });
    expect(new Date(extended.ends_at).toISOString()).toBe(newEnd);
    expect(extended.cash).toMatchObject({ amount_paise: 8000 + 4000, status: "due" });
    expect(await one("select kind, title from public.notifications where user_id = $1 and booking_id = $2 and dedupe_key like 'extended:host:%'", [r.l.hostId, r.bookingId]))
      .toEqual({ kind: "cash", title: "Parking extended: collect ₹40 more" });
  });
});

describe("the owner cancels", () => {
  it("cancels with nothing to refund and tells the driver", async () => {
    const r = await confirmed();
    const ob = await cancelBooking(owner, { hostId: r.l.hostId, bookingId: r.bookingId, reason: "Maintenance: gate motor broken" });
    expect(ob).toMatchObject({ status: "cancelled", cancellation: { reason: "Maintenance: gate motor broken" }, cash: { status: "none" } });
    expect(await driverView(r.bookingId, r.driverId)).toMatchObject({ status: "cancelled", cancelled_by: "owner", cash: { status: "none" } });
    expect(await one("select title, body from public.notifications where user_id = $1 and dedupe_key = $2", [r.driverId, `cancelled-by-host:driver:${r.bookingId}`]))
      .toEqual({ title: "Arjun cancelled your booking", body: "Sorry about that. You haven't paid anything. Try another space nearby." });
    // Twice is refused.
    await expect(cancelBooking(owner, { hostId: r.l.hostId, bookingId: r.bookingId, reason: "Other" })).rejects.toMatchObject({ status: 409, code: "not_cancellable" });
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
