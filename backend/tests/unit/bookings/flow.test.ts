/**
 * The booking flow's own decisions with a fake database: what it checks
 * before calling SQL, what it sends, and how it words every refusal.
 * backend/tests/db/driver-bookings.test.ts runs the same flow on the real functions.
 */
import { describe, expect, it } from "vitest";
import {
  activeBooking, BookingFlowError, cancelBooking, checkExtension, checkIn, checkOut, createBooking, extendBooking, listBookings, messageOwner, quoteBooking,
  reportIssue, submitReview, type BookingDeps, type ListingRow,
} from "@backend/lib/bookings/flow";
import { toDriverBooking, type DriverBookingRow } from "@backend/lib/bookings/booking-dto";

const at = (local: string) => new Date(`${local}+05:30`).toISOString();
const NOW = Date.parse(at("2027-01-13T09:05:00"));
const PARKING = "11111111-1111-4111-8111-111111111111";
const VEHICLE = "22222222-2222-4222-8222-222222222222";
const DRIVER = "33333333-3333-4333-8333-333333333333";
const BOOKING = "44444444-4444-4444-8444-444444444444";

function listing(over: Partial<ListingRow> = {}): ListingRow {
  return {
    id: PARKING, status: "published", host_id: "h", instant_book: true, buffer_minutes: 0, min_notice_minutes: 30, advance_booking_days: 14,
    house_rules: "No overnight parking", restrictions: "Reverse in, please",
    pricing: { hourly_paise: 4000, min_duration_minutes: 60, max_duration_minutes: 720 },
    spaces: [{ id: "s1", label: "A", length_cm: 500, width_cm: 250, max_height_cm: null, entrance_width_cm: null, supported_classes: ["hatchback", "sedan"] }],
    vehicle: { id: VEHICLE, vehicle_class: "sedan", length_cm: 440, width_cm: 180, height_cm: 150 },
    ...over,
  };
}

function row(over: Partial<DriverBookingRow> = {}): DriverBookingRow {
  return {
    id: BOOKING, reference: "ABCD1234", db_status: "confirmed",
    parking: { id: PARKING, title: "Covered spot", approx_area: "JP Nagar", is_mock: false, approx_location: { lat: 12.9, lng: 77.58 }, cover_photo_path: null },
    owner: { id: "h", first_name: "Asha", avatar_url: null },
    vehicle: { id: VEHICLE, type: "sedan", registration_number: "KA01AB1234", make_model: "Honda City" },
    starts_at: at("2027-01-13T10:00:00"), ends_at: at("2027-01-13T12:00:00"), checked_in_at: null, checked_out_at: null,
    hold_expires_at: null, parking_fee_paise: 8000, total_paise: 8000,
    cash: { amount_paise: 8000, status: "due", received_at: null, reported_at: null },
    cancellation_policy: "moderate", access_method: "open_access", access: null, extensions: [], reviewed: false,
    created_at: at("2027-01-13T09:05:00"), ...over,
  };
}

const TERMS = "t-z0pppr"; // listingTermsVersion of listing() above

/** A db whose functions are plain handlers; every call is recorded. */
function fakeDeps(handlers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const deps: BookingDeps = {
    db: {
      async call<T>(fn: string, args: Record<string, unknown>) {
        calls.push({ fn, args });
        const h = handlers[fn];
        if (!h) throw new Error(`unexpected call ${fn}`);
        return h(args) as T;
      },
    },
    toBooking: (r) => toDriverBooking(r, { supabaseUrl: "https://x.supabase.co", now: NOW }),
  };
  return { deps, calls, fns: () => calls.map((c) => c.fn) };
}

const body = (over: Record<string, unknown> = {}) => ({
  parking_id: PARKING, vehicle_id: VEHICLE, starts_at: at("2027-01-13T10:00:00"), ends_at: at("2027-01-13T12:00:00"), terms_version: TERMS, ...over,
});

async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof BookingFlowError) return { status: e.status, code: e.code, message: e.message, details: e.details };
    throw e;
  }
  throw new Error("expected a refusal");
}

describe("quoteBooking", () => {
  it("prices published listings on the server", async () => {
    const { deps } = fakeDeps({ booking_listing_json: () => listing() });
    const q = await quoteBooking(deps.db, { parkingId: PARKING, startsAt: at("2027-01-13T10:00:00"), endsAt: at("2027-01-13T12:00:00") }, NOW);
    expect(q).toMatchObject({ parking_fee_paise: 8000, total_paise: 8000, source: "backend" });
    expect(q).not.toHaveProperty("platform_fee_paise");
  });
  it("is 404 for unpublished listings and 422 for a bad window", async () => {
    const { deps } = fakeDeps({ booking_listing_json: () => listing({ status: "paused" }) });
    expect(await refusal(quoteBooking(deps.db, { parkingId: PARKING, startsAt: at("2027-01-13T10:00:00"), endsAt: at("2027-01-13T12:00:00") }, NOW))).toMatchObject({ status: 404 });
    const ok = fakeDeps({ booking_listing_json: () => listing() });
    expect(await refusal(quoteBooking(ok.deps.db, { parkingId: PARKING, startsAt: at("2027-01-13T10:00:00"), endsAt: at("2027-01-13T10:30:00") }, NOW)))
      .toMatchObject({ status: 422, message: "Minimum stay here is 1 h." });
  });
});

describe("createBooking", () => {
  it("checks, prices on the server and returns the stored booking", async () => {
    const { deps, calls } = fakeDeps({
      driver_booking_id_by_key: () => null,
      booking_listing_json: () => listing(),
      driver_booking_create: () => ({ booking_id: BOOKING }),
      driver_booking_json: () => row(),
    });
    const b = await createBooking(deps, { driverId: DRIVER, body: body({ rush_ticket_id: "t1" }), idempotencyKey: "key-12345678" }, NOW);
    expect(b).toMatchObject({ id: BOOKING, status: "confirmed", total_paise: 8000, cash: { amount_paise: 8000, status: "due" } });
    const create = calls.find((c) => c.fn === "driver_booking_create")!.args;
    expect(create).toMatchObject({
      p_driver: DRIVER, p_property: PARKING, p_vehicle: VEHICLE, p_ticket: "t1", p_idempotency_key: "key-12345678", p_terms_version: TERMS,
      p_price: { parking_fee_paise: 8000, service_fee_paise: 0, tax_paise: 0, total_paise: 8000 },
    });
    // No fees, and the browser never sets the commission or the host's share.
    expect(create.p_price).not.toHaveProperty("commission_paise");
  });

  it("returns the earlier booking for a repeated Idempotency-Key without creating another", async () => {
    const { deps, fns } = fakeDeps({ driver_booking_id_by_key: () => BOOKING, driver_booking_json: () => row() });
    expect((await createBooking(deps, { driverId: DRIVER, body: body(), idempotencyKey: "key-12345678" }, NOW)).id).toBe(BOOKING);
    expect(fns()).toEqual(["driver_booking_id_by_key", "driver_booking_json"]);
  });

  it("refuses before touching the database: vehicle, fit, terms, window", async () => {
    const cases: [Partial<ListingRow>, Record<string, unknown>, object][] = [
      [{ vehicle: null }, {}, { status: 422, message: "Choose one of your vehicles." }],
      [{ vehicle: { id: VEHICLE, vehicle_class: "suv", length_cm: 470, width_cm: 190, height_cm: 170 } }, {}, { status: 422, message: "This space doesn't take that vehicle type." }],
      [{}, { terms_version: "t-old" }, { status: 409, code: "terms_changed" }],
      [{}, { starts_at: at("2027-01-13T09:30:00") }, { status: 422, message: "This owner needs 30 minutes notice. Pick a later start." }],
      [{ status: "paused" }, {}, { status: 404 }],
    ];
    for (const [l, b, expected] of cases) {
      const { deps, fns } = fakeDeps({ driver_booking_id_by_key: () => null, booking_listing_json: () => listing(l) });
      expect(await refusal(createBooking(deps, { driverId: DRIVER, body: body(b), idempotencyKey: null }, NOW))).toMatchObject(expected);
      expect(fns()).not.toContain("driver_booking_create");
    }
  });

  it("passes the rush line's answers through with details the app reads", async () => {
    const ticket = { id: "t1", state: "waiting", position: 3 };
    const answers: [object, object][] = [
      [{ error: "queue", ticket }, { status: 409, code: "queue", details: { code: "queue", ticket } }],
      [{ error: "taken", blocker: "held" }, { status: 409, code: "taken", details: { code: "taken", blocker: "held" }, message: expect.stringContaining("Someone is booking part of that time right now.") }],
      [{ error: "taken", blocker: "booked" }, { status: 409, code: "taken", message: "Someone just booked part of that time. Pick another slot, or join the waiting queue." }],
      [{ error: "closed" }, { status: 409, code: "taken", details: { blocker: "closed" } }],
      [{ error: "already_holding", booking_id: BOOKING }, { status: 409, code: "already_holding", details: { booking_id: BOOKING } }],
      [{ error: "not_found" }, { status: 404 }],
      [{ error: "invalid" }, { status: 422 }],
    ];
    for (const [answer, expected] of answers) {
      const { deps } = fakeDeps({ booking_listing_json: () => listing(), driver_booking_create: () => answer });
      expect(await refusal(createBooking(deps, { driverId: DRIVER, body: body(), idempotencyKey: null }, NOW))).toMatchObject(expected);
    }
  });
});

describe("reading", () => {
  it("maps the list and the active booking", async () => {
    const { deps } = fakeDeps({ driver_bookings_json: () => [row(), row({ id: "b2", db_status: "checked_in" })], driver_booking_active_json: () => null });
    expect((await listBookings(deps, DRIVER)).map((b) => b.status)).toEqual(["confirmed", "active"]);
    // Old holds from before cash on arrival read as expired.
    expect(deps.toBooking(row({ db_status: "payment_pending" })).status).toBe("expired");
    expect(await activeBooking(deps, DRIVER)).toBeNull();
  });
});

describe("check-in and check-out", () => {
  const confirmed = row({ db_status: "confirmed", access: { address: "12, 5th Cross", lat: 12.9, lng: 77.58, instructions: "", entrance_photo_path: null } });

  it("insists on the method the booking shows", async () => {
    const { deps, fns } = fakeDeps({ driver_booking_json: () => confirmed });
    expect(await refusal(checkIn(deps, { driverId: DRIVER, bookingId: BOOKING, method: "otp" }))).toMatchObject({ status: 422 });
    expect(fns()).not.toContain("booking_check_in");
  });

  it("words the database's refusals", async () => {
    const words: [string, string][] = [
      ["too_early", "Check-in opens 30 minutes before your arrival time."],
      ["closed", "Check-in closed 10 minutes after your start time."],
      ["ended", "This booking has ended."],
      ["not_confirmed", "Only confirmed bookings can be checked in."],
    ];
    for (const [error, message] of words) {
      const { deps } = fakeDeps({ driver_booking_json: () => confirmed, booking_check_in: () => ({ error }) });
      expect(await refusal(checkIn(deps, { driverId: DRIVER, bookingId: BOOKING, method: "self" }))).toMatchObject({ status: 409, message });
    }
  });

  it("totals the stay at check-out: booking + extensions + overstay", async () => {
    const done = row({
      db_status: "completed", overstay_minutes: 25, overstay_paise: 3000,
      extensions: [{ id: "e1", previous_ends_at: at("2027-01-13T12:00:00"), new_ends_at: at("2027-01-13T13:00:00"), amount_paise: 4940, created_at: at("2027-01-13T11:30:00") }],
    });
    const { deps } = fakeDeps({ booking_check_out: () => ({ booking_id: BOOKING, actual_minutes: 205, overstay_minutes: 25, overstay_paise: 3000 }), driver_booking_json: () => done });
    const s = await checkOut(deps, { driverId: DRIVER, bookingId: BOOKING });
    expect(s.additional_charges).toEqual([{ label: "Overstay 25 min (after 10 min grace)", paise: 3000 }]);
    expect(s).toMatchObject({ actual_minutes: 205, final_amount_paise: 8000 + 4940 + 3000 });
    const refused = fakeDeps({ booking_check_out: () => ({ error: "not_active" }) });
    expect(await refusal(checkOut(refused.deps, { driverId: DRIVER, bookingId: BOOKING }))).toMatchObject({ status: 409 });
  });
});

describe("checkExtension", () => {
  const active = row({ db_status: "active" });

  it("prices the extra time from the current end and offers it", async () => {
    const { deps, calls } = fakeDeps({
      driver_booking_json: () => active, booking_listing_json: () => listing(),
      booking_extension_prepare: () => ({ ok: true, extension_id: "e1", latest_possible_end: at("2027-01-13T15:00:00") }),
    });
    const r = await checkExtension(deps, { driverId: DRIVER, bookingId: BOOKING, newEndsAt: at("2027-01-13T13:00:00") });
    expect(r).toMatchObject({ ok: true, reason: null, quote: { starts_at: at("2027-01-13T12:00:00"), parking_fee_paise: 4000, total_paise: 4000 } });
    expect(r.latest_possible_end).toBe(at("2027-01-13T15:00:00"));
    expect(calls.find((c) => c.fn === "booking_extension_prepare")!.args).toMatchObject({ p_extra_parking_paise: 4000, p_extra_total_paise: 4000 });
  });

  it("explains why not, with the latest possible end", async () => {
    const { deps } = fakeDeps({
      driver_booking_json: () => active, booking_listing_json: () => listing(),
      booking_extension_prepare: () => ({ ok: false, reason: "unavailable", latest_possible_end: at("2027-01-13T12:30:00") }),
    });
    expect(await checkExtension(deps, { driverId: DRIVER, bookingId: BOOKING, newEndsAt: at("2027-01-13T14:00:00") }))
      .toEqual({ ok: false, reason: "The space is booked or closed for part of that time.", quote: null, latest_possible_end: at("2027-01-13T12:30:00") });
  });

  it("is only for a session in progress", async () => {
    const { deps } = fakeDeps({ driver_booking_json: () => row({ db_status: "confirmed" }) });
    expect(await refusal(checkExtension(deps, { driverId: DRIVER, bookingId: BOOKING, newEndsAt: at("2027-01-13T13:00:00") }))).toMatchObject({ status: 409 });
  });
});

describe("extendBooking", () => {
  const active = row({ db_status: "active" });

  it("checks again, then applies it at the quoted price", async () => {
    const { deps, calls } = fakeDeps({
      driver_booking_json: () => active, booking_listing_json: () => listing(),
      booking_extension_prepare: () => ({ ok: true, extension_id: "e1", latest_possible_end: at("2027-01-13T15:00:00") }),
      booking_extend: () => ({ ok: true, extension_id: "e1" }),
    });
    await extendBooking(deps, { driverId: DRIVER, bookingId: BOOKING, newEndsAt: at("2027-01-13T13:00:00") });
    expect(calls.find((c) => c.fn === "booking_extend")!.args).toEqual({
      p_booking: BOOKING, p_driver: DRIVER, p_new_ends: at("2027-01-13T13:00:00"), p_extra_parking_paise: 4000, p_extra_total_paise: 4000,
    });
  });

  it("refuses when the space isn't free, or someone took it in between", async () => {
    const busy = fakeDeps({
      driver_booking_json: () => active, booking_listing_json: () => listing(),
      booking_extension_prepare: () => ({ ok: false, reason: "unavailable", latest_possible_end: at("2027-01-13T12:30:00") }),
    });
    expect(await refusal(extendBooking(busy.deps, { driverId: DRIVER, bookingId: BOOKING, newEndsAt: at("2027-01-13T14:00:00") })))
      .toMatchObject({ status: 409, code: "unavailable", details: { latest_possible_end: at("2027-01-13T12:30:00") } });
    expect(busy.fns()).not.toContain("booking_extend");
    const raced = fakeDeps({
      driver_booking_json: () => active, booking_listing_json: () => listing(),
      booking_extension_prepare: () => ({ ok: true, extension_id: "e1", latest_possible_end: null }),
      booking_extend: () => ({ ok: false, reason: "unavailable" }),
    });
    expect(await refusal(extendBooking(raced.deps, { driverId: DRIVER, bookingId: BOOKING, newEndsAt: at("2027-01-13T13:00:00") })))
      .toMatchObject({ status: 409, code: "unavailable" });
  });
});

describe("cancelBooking", () => {
  it("cancels for free and returns the booking, or says it can't", async () => {
    const { deps, calls } = fakeDeps({ booking_cancel_by_driver: () => ({ booking_id: BOOKING }), driver_booking_json: () => row({ db_status: "cancelled", cancelled_by: "driver" }) });
    expect(await cancelBooking(deps, { driverId: DRIVER, bookingId: BOOKING, reason: "Plans changed" })).toMatchObject({ status: "cancelled", cancelled_by: "driver" });
    expect(calls[0]).toEqual({ fn: "booking_cancel_by_driver", args: { p_booking: BOOKING, p_driver: DRIVER, p_reason: "Plans changed" } });
    const late = fakeDeps({ booking_cancel_by_driver: () => ({ error: "not_cancellable" }) });
    expect(await refusal(cancelBooking(late.deps, { driverId: DRIVER, bookingId: BOOKING, reason: "" }))).toMatchObject({ status: 409, code: "not_cancellable" });
  });
});

describe("after the stay", () => {
  it("maps review, issue and message refusals", async () => {
    const review = (error: string) => fakeDeps({ booking_review_create: () => ({ error }) }).deps;
    const input = { driverId: DRIVER, bookingId: BOOKING, parkingRating: 5, ownerRating: 4, comment: null };
    expect(await refusal(submitReview(review("not_completed"), input))).toMatchObject({ status: 409, message: "You can review after checking out." });
    expect(await refusal(submitReview(review("already"), input))).toMatchObject({ status: 409, message: "You've already reviewed this booking." });
    expect(await refusal(reportIssue(fakeDeps({ booking_issue_create: () => ({ error: "invalid" }) }).deps, { driverId: DRIVER, bookingId: BOOKING, category: "other", message: "short" })))
      .toMatchObject({ status: 422 });
    expect(await refusal(messageOwner(fakeDeps({ booking_message_owner: () => ({ error: "not_allowed" }) }).deps, { driverId: DRIVER, bookingId: BOOKING, message: "hi" })))
      .toMatchObject({ status: 409 });
  });

});
