/**
 * Driver booking endpoints against the real SQL (migration 000013 on top of
 * the rush line in 000011, with cash on arrival from 000018): the server flow
 * in backend/lib/bookings/flow.ts runs end to end on local Postgres.
 */
import { afterAll, describe, expect, it } from "vitest";
import {
  activeBooking, BookingFlowError, cancelBooking, checkExtension, checkIn, checkOut, createBooking, extendBooking, listBookings, messageOwner, quoteBooking,
  reportIssue, submitReview, type BookingDeps, type CreateBookingBody,
} from "@backend/lib/bookings/flow";
import { toDriverBooking, type DriverBookingRow } from "@backend/lib/bookings/booking-dto";
import type { ServerDb } from "@backend/lib/server-db";
import { asUser, createUser, insertBooking, makeHostWithListing, pool } from "./helpers";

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

let n = 0;
const email = () => `bk${Date.now()}_${n++}@example.test`;
const TERMS = "t-z0pppr"; // "No overnight parking" + "Reverse in, please"
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const dayIST = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + offset * 86_400_000));
const at = (day: string, hh: number, mm = 0) => new Date(`${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`).toISOString();

async function listing(opts: { instant?: boolean; spaces?: 1 | 2 } = {}) {
  const l = await makeHostWithListing(email());
  await pool.query(
    `update public.properties set status = 'published', verified_at = now(), buffer_minutes = 0, instant_book = $2,
       house_rules = 'No overnight parking', restrictions = 'Reverse in, please' where id = $1`,
    [l.propertyId, opts.instant ?? true],
  );
  await pool.query("insert into public.property_pricing (property_id, hourly_paise, min_duration_minutes, max_duration_minutes) values ($1, 4000, 60, 720)", [l.propertyId]);
  await pool.query(
    "insert into public.availability_schedules (property_id, weekday, start_time, end_time) select $1, d, '06:00'::time, '23:00'::time from generate_series(0, 6) d",
    [l.propertyId],
  );
  if (opts.spaces === 1) await pool.query("update public.parking_spaces set is_active = false where id = $1", [l.spaceB]);
  return l;
}

async function driver(name = "Ravi Kumar") {
  const id = await createUser(email(), name);
  const { rows } = await pool.query(
    "insert into public.vehicles (owner_id, vehicle_class, registration_number, make_model, length_cm, width_cm, height_cm) values ($1, 'sedan', 'KA01AB1234', 'Honda City', 440, 180, 150) returning id",
    [id],
  );
  return { id, vehicle: rows[0].id as string };
}

const body = (propertyId: string, vehicle: string, starts: string, ends: string, over: Partial<CreateBookingBody> = {}): CreateBookingBody =>
  ({ parking_id: propertyId, vehicle_id: vehicle, starts_at: starts, ends_at: ends, terms_version: TERMS, ...over });

async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof BookingFlowError) return { status: e.status, code: e.code, message: e.message, details: e.details };
    throw e;
  }
  throw new Error("expected a refusal");
}

const one = async (sql: string, args: unknown[]) => (await pool.query(sql, args)).rows[0];

/** A booking in a given state, straight into the table, around the real clock. */
async function placed(status: string, startMs: number, endMs: number) {
  const l = await listing({ spaces: 1 });
  // Open around the clock for these, whatever time the tests run.
  await pool.query("insert into public.availability_exceptions (property_id, kind, during) values ($1, 'open', tstzrange(now() - interval '1 day', now() + interval '2 days'))", [l.propertyId]);
  const d = await driver();
  const id = await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d.id, start: iso(startMs), end: iso(endMs), status });
  await pool.query("update public.bookings set vehicle_id = $2, hold_expires_at = null where id = $1", [id, d.vehicle]);
  return { ...l, driver: d, bookingId: id };
}

afterAll(() => pool.end());

describe("quote and create", () => {
  it("quotes on the server and confirms an instant-book space straight away, with the parking fee as cash on arrival", async () => {
    const l = await listing();
    const d = await driver();
    const day = dayIST(1);
    const q = await quoteBooking(pgDb, { parkingId: l.propertyId, startsAt: at(day, 10), endsAt: at(day, 12) });
    expect(q).toMatchObject({ parking_fee_paise: 8000, total_paise: 8000, source: "backend" });

    const b = await createBooking(deps, { driverId: d.id, body: body(l.propertyId, d.vehicle, at(day, 10), at(day, 12)), idempotencyKey: "key-instant-1" });
    expect(b).toMatchObject({
      status: "confirmed", hold_expires_at: null, total_paise: 8000, terms_version: TERMS,
      cash: { amount_paise: 8000, status: "due", received_at: null, reported_at: null },
    });
    expect(b.access?.address).toContain("JP Nagar");
    const r = await one("select space_id, service_fee_paise, tax_paise, commission_paise, host_payout_paise, idempotency_key, vehicle_snapshot from public.bookings where id = $1", [b.id]);
    expect(r).toMatchObject({ space_id: l.spaceA, service_fee_paise: 0, tax_paise: 0, commission_paise: 0, host_payout_paise: 8000, idempotency_key: "key-instant-1" });
    expect(r.vehicle_snapshot).toMatchObject({ registration_number: "KA01AB1234" });
    // The driver's turn in the rush line for that day is done.
    expect((await one("select status, booking_id from public.booking_queue_tickets where user_id = $1", [d.id]))).toMatchObject({ status: "done", booking_id: b.id });
    expect(await one("select body from public.notifications where user_id = $1 and dedupe_key = $2", [d.id, `confirmed:driver:${b.id}`]))
      .toEqual({ body: expect.stringContaining("₹80 in cash when you arrive") });
    expect(await one("select title, body from public.notifications where user_id = $1 and dedupe_key = $2", [l.hostId, `confirmed:host:${b.id}`]))
      .toEqual({ title: "New booking", body: expect.stringContaining("Collect ₹80 in cash when they arrive.") });
  });

  it("refuses a price with fees on top: there are none", async () => {
    const l = await listing();
    const d = await driver();
    const day = dayIST(1);
    const r = await pgDb.call<{ error?: string }>("driver_booking_create", {
      p_driver: d.id, p_property: l.propertyId, p_vehicle: d.vehicle, p_starts: at(day, 15), p_ends: at(day, 16), p_ticket: null,
      p_price: { parking_fee_paise: 4000, service_fee_paise: 400, tax_paise: 72, total_paise: 4472 },
    });
    expect(r).toEqual({ error: "invalid" });
  });

  it("returns the same booking for the same Idempotency-Key, even when both requests arrive together", async () => {
    const l = await listing();
    const d = await driver();
    const day = dayIST(1);
    const input = { driverId: d.id, body: body(l.propertyId, d.vehicle, at(day, 14), at(day, 16)), idempotencyKey: "key-twice-0001" };
    const [a, b] = await Promise.all([createBooking(deps, input), createBooking(deps, input)]);
    expect(a.id).toBe(b.id);
    expect((await createBooking(deps, input)).id).toBe(a.id);
    expect((await one("select count(*)::int as n from public.bookings where driver_id = $1", [d.id])).n).toBe(1);
  });

  it("lets exactly one of 8 drivers hold the same time on a one-space listing", async () => {
    const l = await listing({ spaces: 1 });
    const ds = await Promise.all(Array.from({ length: 8 }, () => driver()));
    const day = dayIST(2);
    const settled = await Promise.allSettled(ds.map((d) => createBooking(deps, { driverId: d.id, body: body(l.propertyId, d.vehicle, at(day, 18), at(day, 20)), idempotencyKey: null })));
    expect(settled.filter((s) => s.status === "fulfilled")).toHaveLength(1);
    for (const s of settled) {
      if (s.status === "rejected") expect(s.reason).toMatchObject({ status: 409, code: "taken", details: { code: "taken", blocker: "booked" } });
    }
    expect((await one("select count(*)::int as n from public.bookings where property_id = $1 and status = 'confirmed'", [l.propertyId])).n).toBe(1);
  });

  it("sends a request-to-book straight to the owner (000018), and a clashing request is refused", async () => {
    const l = await listing({ instant: false, spaces: 1 });
    const [a, b] = [await driver(), await driver()];
    const day = dayIST(3);
    const req = await createBooking(deps, { driverId: a.id, body: body(l.propertyId, a.vehicle, at(day, 9), at(day, 11)), idempotencyKey: null });
    expect(req).toMatchObject({ status: "pending_approval", needs_approval: true, access: null, cash: { amount_paise: 8000, status: "due" } });
    expect(Date.parse(req.hold_expires_at!) - Date.now()).toBeGreaterThan(14 * MIN);
    expect(await one("select title from public.notifications where user_id = $1", [l.hostId])).toEqual({ title: "New booking request" });
    expect(await refusal(createBooking(deps, { driverId: b.id, body: body(l.propertyId, b.vehicle, at(day, 10), at(day, 12)), idempotencyKey: null })))
      .toMatchObject({ status: 409, code: "taken", details: { blocker: "booked" } });
  });

  it("refuses changed terms, closed hours, someone else's vehicle and a suspended driver", async () => {
    const l = await listing();
    const [d, other] = [await driver(), await driver()];
    const day = dayIST(4);
    expect(await refusal(createBooking(deps, { driverId: d.id, body: body(l.propertyId, d.vehicle, at(day, 10), at(day, 12), { terms_version: "t-old" }), idempotencyKey: null })))
      .toMatchObject({ status: 409, code: "terms_changed" });
    expect(await refusal(createBooking(deps, { driverId: d.id, body: body(l.propertyId, d.vehicle, at(day, 22), at(day, 23, 30)), idempotencyKey: null })))
      .toMatchObject({ status: 409, code: "taken", details: { blocker: "closed" } });
    expect(await refusal(createBooking(deps, { driverId: d.id, body: body(l.propertyId, other.vehicle, at(day, 10), at(day, 12)), idempotencyKey: null })))
      .toMatchObject({ status: 422, message: "Choose one of your vehicles." });
    await pool.query("update public.profiles set suspended_at = now() where id = $1", [d.id]);
    await expect(createBooking(deps, { driverId: d.id, body: body(l.propertyId, d.vehicle, at(day, 10), at(day, 12)), idempotencyKey: null }))
      .rejects.toMatchObject({ code: "42501" });
  });

  it("is server-only: a signed-in user can't call the functions directly", async () => {
    const d = await driver();
    await expect(asUser(d.id, (c) => c.query("select public.driver_bookings_json($1)", [d.id]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(d.id, (c) => c.query("select public.booking_check_in($1, $2, 'self')", [d.id, d.id]))).rejects.toMatchObject({ code: "42501" });
  });
});

describe("list, active and cancelling", () => {
  it("lists newest first, picks the next booking, and cancels for free (nothing was paid)", async () => {
    const l = await listing();
    const d = await driver();
    const [d1, d2] = [dayIST(5), dayIST(6)];
    const early = await createBooking(deps, { driverId: d.id, body: body(l.propertyId, d.vehicle, at(d1, 10), at(d1, 12)), idempotencyKey: null });
    expect((await activeBooking(deps, d.id))?.id).toBe(early.id);
    const late = await createBooking(deps, { driverId: d.id, body: body(l.propertyId, d.vehicle, at(d2, 10), at(d2, 12)), idempotencyKey: null });
    expect((await listBookings(deps, d.id)).map((b) => b.id)).toEqual([late.id, early.id]);

    const cancelled = await cancelBooking(deps, { driverId: d.id, bookingId: early.id, reason: "Plans changed" });
    expect(cancelled).toMatchObject({ status: "cancelled", cancelled_by: "driver", cash: { status: "none" } });
    expect(await one("select title from public.notifications where user_id = $1 and dedupe_key = $2", [l.hostId, `cancelled:host:${early.id}`]))
      .toEqual({ title: "Booking cancelled" });
    expect(await refusal(cancelBooking(deps, { driverId: d.id, bookingId: early.id, reason: "" }))).toMatchObject({ status: 409, code: "not_cancellable" });
    expect((await activeBooking(deps, d.id))?.id).toBe(late.id);
    // The time is free again.
    const other = await driver();
    expect((await createBooking(deps, { driverId: other.id, body: body(l.propertyId, other.vehicle, at(d1, 10), at(d1, 12)), idempotencyKey: null })).status).toBe("confirmed");
  });
});

describe("check-in and check-out", () => {
  it("opens 30 minutes before the start and closes 10 minutes after it", async () => {
    const now = Date.now();
    const soon = await placed("confirmed", now + 20 * MIN, now + 2 * 60 * MIN);
    const b = await checkIn(deps, { driverId: soon.driver.id, bookingId: soon.bookingId, method: "self" });
    expect(b).toMatchObject({ status: "active" });
    expect(b.checked_in_at).not.toBeNull();
    expect(await one("select check_in_method from public.parking_sessions where booking_id = $1", [soon.bookingId])).toEqual({ check_in_method: "self_service" });
    expect(await one("select kind, title from public.notifications where user_id = $1 and dedupe_key = $2", [soon.hostId, `checked-in:host:${soon.bookingId}`]))
      .toEqual({ kind: "cash", title: "Driver arrived: collect ₹100 cash" });

    const early = await placed("confirmed", now + 2 * 60 * MIN, now + 4 * 60 * MIN);
    expect(await refusal(checkIn(deps, { driverId: early.driver.id, bookingId: early.bookingId, method: "self" }))).toMatchObject({ status: 409, code: "too_early" });
    const late = await placed("confirmed", now - 15 * MIN, now + 60 * MIN);
    expect(await refusal(checkIn(deps, { driverId: late.driver.id, bookingId: late.bookingId, method: "self" }))).toMatchObject({ status: 409, code: "check_in_closed" });
    const asked = await placed("pending_approval", now + 20 * MIN, now + 60 * MIN);
    expect(await refusal(checkIn(deps, { driverId: asked.driver.id, bookingId: asked.bookingId, method: "self" }))).toMatchObject({ status: 409, code: "not_confirmed" });
    // Someone else's booking is simply not found.
    await expect(checkIn(deps, { driverId: early.driver.id, bookingId: soon.bookingId, method: "self" })).rejects.toMatchObject({ status: 404 });
  });

  it("charges overstay after the 10-minute grace: 25 min late = one 30-minute block at 1.5x", async () => {
    const now = Date.now();
    const s = await placed("active", now - 2 * 60 * MIN, now - 25 * MIN - 5_000);
    await pool.query("insert into public.parking_sessions (booking_id, check_in_method, checked_in_at) values ($1, 'self_service', $2)", [s.bookingId, iso(now - 2 * 60 * MIN)]);
    const out = await checkOut(deps, { driverId: s.driver.id, bookingId: s.bookingId });
    expect(out.booking.status).toBe("completed");
    expect(out.additional_charges).toEqual([{ label: "Overstay 25 min (after 10 min grace)", paise: 3000 }]);
    expect(out.final_amount_paise).toBe(10000 + 3000);
    expect(out.booking.cash).toMatchObject({ amount_paise: 13000, status: "due" });
    expect(out.actual_minutes).toBe(120);
    expect(await refusal(checkOut(deps, { driverId: s.driver.id, bookingId: s.bookingId }))).toMatchObject({ status: 409 });

    const onTime = await placed("active", now - 60 * MIN, now + 30 * MIN);
    expect((await checkOut(deps, { driverId: onTime.driver.id, bookingId: onTime.bookingId })).additional_charges).toEqual([]);
  });
});

describe("extensions", () => {
  it("checks a later end, then extends straight away with the extra added to the cash", async () => {
    const now = Date.now();
    const start = Math.floor(now / (30 * MIN)) * 30 * MIN;
    const s = await placed("active", start, start + 2 * 60 * MIN);
    const newEnd = iso(start + 3 * 60 * MIN);
    const check = await checkExtension(deps, { driverId: s.driver.id, bookingId: s.bookingId, newEndsAt: newEnd });
    expect(check).toMatchObject({ ok: true, reason: null, quote: { parking_fee_paise: 4000, total_paise: 4000 } });
    // Asking again for the same end reuses the offer.
    await checkExtension(deps, { driverId: s.driver.id, bookingId: s.bookingId, newEndsAt: newEnd });
    expect(await one("select count(*)::int as n from public.booking_extensions where booking_id = $1 and status = 'payment_pending'", [s.bookingId])).toEqual({ n: 1 });

    const b = await extendBooking(deps, { driverId: s.driver.id, bookingId: s.bookingId, newEndsAt: newEnd });
    expect(iso(Date.parse(b.ends_at))).toBe(newEnd);
    expect(b.extensions).toEqual([expect.objectContaining({ amount_paise: 4000 })]);
    expect(b.cash).toMatchObject({ amount_paise: 10000 + 4000, status: "due" });
    expect(await one("select count(*)::int as n from public.booking_extensions where booking_id = $1 and status = 'approved'", [s.bookingId])).toEqual({ n: 1 });
    expect(await one("select title from public.notifications where user_id = $1 and booking_id = $2 and kind = 'cash' and dedupe_key like 'extended:%'", [s.hostId, s.bookingId]))
      .toEqual({ title: "Parking extended: collect ₹40 more" });
  });

  it("refuses an extension when someone has booked the time in between", async () => {
    const now = Date.now();
    const start = Math.floor(now / (30 * MIN)) * 30 * MIN;
    const s = await placed("active", start, start + 60 * MIN);
    const other = await driver();
    await insertBooking(pool, { ...s, spaceId: s.spaceA, driverId: other.id, start: iso(start + 90 * MIN), end: iso(start + 180 * MIN), status: "confirmed" });
    expect(await refusal(extendBooking(deps, { driverId: s.driver.id, bookingId: s.bookingId, newEndsAt: iso(start + 120 * MIN) })))
      .toMatchObject({ status: 409, code: "unavailable", details: { latest_possible_end: iso(start + 90 * MIN) } });
  });

  it("explains a clash and says how late it can go", async () => {
    const now = Date.now();
    const start = Math.floor(now / (30 * MIN)) * 30 * MIN;
    const s = await placed("active", start, start + 60 * MIN);
    const other = await driver();
    // Someone booked the same space from 90 minutes after the start.
    await insertBooking(pool, { ...s, spaceId: s.spaceA, driverId: other.id, start: iso(start + 90 * MIN), end: iso(start + 180 * MIN), status: "confirmed" });
    const r = await checkExtension(deps, { driverId: s.driver.id, bookingId: s.bookingId, newEndsAt: iso(start + 120 * MIN) });
    expect(r).toEqual({ ok: false, reason: "The space is booked or closed for part of that time.", quote: null, latest_possible_end: iso(start + 90 * MIN) });
    expect(await checkExtension(deps, { driverId: s.driver.id, bookingId: s.bookingId, newEndsAt: iso(start + 60 * MIN) }))
      .toMatchObject({ ok: false, reason: "Pick a time after your current departure." });
  });
});

describe("after the stay", () => {
  it("takes one review per completed booking, as the listing pages read it", async () => {
    const now = Date.now();
    const s = await placed("confirmed", now + 60 * MIN, now + 120 * MIN);
    const input = { driverId: s.driver.id, bookingId: s.bookingId, parkingRating: 5, ownerRating: 4, comment: " Easy to find " };
    expect(await refusal(submitReview(deps, input))).toMatchObject({ status: 409, code: "not_completed" });
    await pool.query("update public.bookings set status = 'active' where id = $1", [s.bookingId]);
    await pool.query("update public.bookings set status = 'completed' where id = $1", [s.bookingId]);
    const r = await submitReview(deps, input);
    expect(r).toMatchObject({ booking_id: s.bookingId, author_name: "Ravi", parking_rating: 5, owner_rating: 4, comment: "Easy to find" });
    expect(await one("select overall, ratings, direction, subject_id from public.reviews where id = $1", [r.id]))
      .toEqual({ overall: 5, ratings: { parking: 5, communication: 4 }, direction: "driver_to_host", subject_id: s.hostId });
    expect(await refusal(submitReview(deps, input))).toMatchObject({ status: 409, code: "already_reviewed" });
    expect((deps.toBooking(await pgDb.call<DriverBookingRow>("driver_booking_json", { p_booking: s.bookingId, p_driver: s.driver.id }))).reviewed).toBe(true);
  });

  it("turns a reported problem into a dispute for the admin queue and tells the owner", async () => {
    const now = Date.now();
    const s = await placed("confirmed", now + 60 * MIN, now + 120 * MIN);
    const { id } = await reportIssue(deps, { driverId: s.driver.id, bookingId: s.bookingId, category: "space_taken", message: "A car is parked in my space." });
    expect(await one("select reason, description, raised_by, status from public.disputes where id = $1", [id]))
      .toEqual({ reason: "space_occupied", description: "Space is occupied: A car is parked in my space.", raised_by: s.driver.id, status: "open" });
    expect(await one("select title from public.notifications where user_id = $1 and dedupe_key = $2", [s.hostId, `issue:host:${id}`])).toEqual({ title: "A driver reported a problem" });
    expect(await refusal(reportIssue(deps, { driverId: s.driver.id, bookingId: s.bookingId, category: "other", message: "short" }))).toMatchObject({ status: 422 });
  });

  it("relays a message to the owner while the booking is live, not after", async () => {
    const now = Date.now();
    const s = await placed("confirmed", now + 60 * MIN, now + 120 * MIN);
    expect(await messageOwner(deps, { driverId: s.driver.id, bookingId: s.bookingId, message: "Running 15 minutes late, sorry." })).toBeNull();
    expect(await one("select kind, title, body from public.notifications where user_id = $1 and kind = 'message'", [s.hostId]))
      .toMatchObject({ kind: "message", body: "Running 15 minutes late, sorry." });
    await pool.query("update public.bookings set status = 'cancelled' where id = $1", [s.bookingId]);
    expect(await refusal(messageOwner(deps, { driverId: s.driver.id, bookingId: s.bookingId, message: "Hello?" }))).toMatchObject({ status: 409 });
  });
});
