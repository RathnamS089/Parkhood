/**
 * Driver booking flow on the server (shared mode, Supabase). The routes under
 * frontend/app/api/driver/bookings (handlers in backend/routes/api/driver/bookings) call these; the database functions live in
 * supabase/migrations/20261211000013_driver_bookings.sql, changed for cash on
 * arrival by 20261215000018_cash_on_arrival.sql (plus booking_hold_create
 * from 000011, which still claims the space through the rush line).
 *
 *   quoteBooking        server price for a window (anyone may ask)
 *   createBooking       checks, prices and creates: instant book is confirmed
 *                       straight away, request-to-book waits for the owner.
 *                       Nothing is paid in the app: the driver pays the owner
 *                       in cash on arrival (docs/cash-payments.md). Idempotent.
 *   listBookings / activeBooking
 *   cancelBooking       free: nothing was paid
 *   checkIn / checkOut  check-in tells the owner to collect the cash; check-out records overstay
 *   checkExtension      checks a later end and prices it
 *   extendBooking       moves the end (the extra is paid in cash too)
 *   submitReview / reportIssue / messageOwner
 *
 * Money is always priced here or in the database, never taken from the browser.
 * `db.call` is a thin wrapper over supabase.rpc so tests can run it on pg.
 */
import { RULES } from "@shared/driver/config";
import type { Booking, CheckoutSummary, Quote, Review } from "@shared/driver/types";
import type { DriverBookingRow } from "./booking-dto";
import type { ServerDb } from "@backend/lib/server-db";
import type { PricingRow } from "@shared/lib/pricing";
import type { TicketView } from "@shared/lib/rush/types";
import type { VehicleClass } from "@shared/types/db";
import { priceForDb, serverQuote } from "./pricing";
import { fitProblem, listingTermsVersion, windowProblem } from "./rules";

export class BookingFlowError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly details?: Record<string, unknown>) {
    super(message);
    this.name = "BookingFlowError";
  }
}

export interface BookingDeps {
  db: ServerDb;
  /** driver_booking_json() row → the app's Booking (photo URLs, test-mode flag). */
  toBooking(row: DriverBookingRow): Booking;
}

export interface ListingRow {
  id: string;
  status: string;
  host_id: string;
  instant_book: boolean;
  buffer_minutes: number;
  min_notice_minutes: number;
  advance_booking_days: number;
  house_rules: string | null;
  restrictions: string | null;
  pricing: (PricingRow & { min_duration_minutes: number; max_duration_minutes: number }) | null;
  spaces: { id: string; label: string; length_cm: number; width_cm: number; max_height_cm: number | null; entrance_width_cm: number | null; supported_classes: VehicleClass[] }[];
  vehicle: { id: string; vehicle_class: VehicleClass; length_cm: number | null; width_cm: number | null; height_cm: number | null } | null;
}

export interface CreateBookingBody {
  parking_id: string;
  vehicle_id: string;
  starts_at: string;
  ends_at: string;
  terms_version: string;
  rush_ticket_id?: string | null;
}

/** Same shape as the app's ExtensionCheck (frontend/driver/services/availability.ts). */
export interface ExtensionCheck { ok: boolean; reason: string | null; quote: Quote | null; latest_possible_end: string | null }

const notFound = () => new BookingFlowError("Booking not found.", 404, "not_found");
const gone = () => new BookingFlowError("This parking space isn't available any more.", 404, "not_found");

async function loadBooking(deps: BookingDeps, bookingId: string, driverId: string) {
  const row = await deps.db.call<DriverBookingRow | null>("driver_booking_json", { p_booking: bookingId, p_driver: driverId });
  return row ? deps.toBooking(row) : null;
}

async function mustLoad(deps: BookingDeps, bookingId: string, driverId: string) {
  const b = await loadBooking(deps, bookingId, driverId);
  if (!b) throw notFound();
  return b;
}

async function loadListing(db: ServerDb, parkingId: string, driverId: string | null = null, vehicleId: string | null = null) {
  return db.call<ListingRow | null>("booking_listing_json", { p_property: parkingId, p_driver: driverId, p_vehicle: vehicleId });
}

const limitsOf = (l: ListingRow) => ({
  min_minutes: l.pricing!.min_duration_minutes, max_minutes: l.pricing!.max_duration_minutes,
  min_notice_minutes: l.min_notice_minutes, advance_booking_days: l.advance_booking_days,
});

// ---------------------------------------------------------------------------
// Quote and create
// ---------------------------------------------------------------------------

export async function quoteBooking(db: ServerDb, input: { parkingId: string; startsAt: string; endsAt: string }, now = Date.now()): Promise<Quote> {
  const l = await loadListing(db, input.parkingId);
  if (!l || l.status !== "published" || !l.pricing) throw new BookingFlowError("Parking not found.", 404, "not_found");
  const problem = windowProblem(limitsOf(l), input.startsAt, input.endsAt, now);
  if (problem) throw new BookingFlowError(problem, 422, "validation");
  return serverQuote(l.id, l.pricing, input.startsAt, input.endsAt);
}

interface CreateResult {
  booking_id?: string;
  replayed?: boolean;
  error?: "invalid" | "not_found" | "vehicle" | "closed" | "notice" | "too_far" | "duration" | "queue" | "already_holding" | "taken";
  ticket?: TicketView;
  blocker?: "held" | "booked";
}

function createError(r: CreateResult): BookingFlowError {
  switch (r.error) {
    case "not_found":
      return gone();
    case "vehicle":
      return new BookingFlowError("Choose one of your vehicles.", 422, "validation");
    case "closed":
      return new BookingFlowError("The space is closed for part of that time. Pick another slot.", 409, "taken", { code: "taken", blocker: "closed" });
    case "notice":
      return new BookingFlowError("That start is too soon for this space. Pick a later start.", 422, "validation");
    case "too_far":
      return new BookingFlowError("That's further ahead than this space takes bookings.", 422, "validation");
    case "duration":
      return new BookingFlowError("That stay is shorter or longer than this space allows.", 422, "validation");
    case "queue":
      return new BookingFlowError("You're in the waiting line for this space. We'll let you in shortly.", 409, "queue", { code: "queue", ticket: r.ticket });
    case "already_holding":
      return new BookingFlowError(
        "You're already booking a time at this space. Finish that booking, or cancel it from My bookings, before picking another.",
        409, "already_holding", { code: "already_holding", booking_id: r.booking_id ?? null });
    case "taken":
      return r.blocker === "held"
        ? new BookingFlowError("Someone is booking part of that time right now. Pick another time, or wait: it frees up if they don't finish.", 409, "taken", { code: "taken", blocker: "held", ticket: r.ticket })
        : new BookingFlowError("Someone just booked part of that time. Pick another slot, or join the waiting queue.", 409, "taken", { code: "taken", blocker: "booked", ticket: r.ticket });
    default:
      return new BookingFlowError("That time can't be booked. Pick 30-minute steps in the future, up to 24 hours long.", 422, "validation");
  }
}

/**
 * POST /driver/bookings. Checks (in order): an earlier request with the same
 * key, the listing, the driver's vehicle and its fit, the owner's terms
 * version, and the window; then prices it and lets the database claim a
 * space. Instant-book: confirmed at once (the rush line still decides who
 * gets a busy space). Request-to-book: pending_approval until the owner
 * answers, owner_answer_minutes at most. Either way the price is what the
 * driver hands the owner in cash.
 */
export async function createBooking(
  deps: BookingDeps,
  input: { driverId: string; body: CreateBookingBody; idempotencyKey: string | null },
  now = Date.now(),
): Promise<Booking> {
  const { driverId, body, idempotencyKey } = input;
  if (idempotencyKey) {
    const earlier = await deps.db.call<string | null>("driver_booking_id_by_key", { p_driver: driverId, p_key: idempotencyKey });
    if (earlier) return mustLoad(deps, earlier, driverId);
  }

  const l = await loadListing(deps.db, body.parking_id, driverId, body.vehicle_id);
  if (!l || l.status !== "published" || !l.pricing) throw gone();
  if (!l.vehicle) throw new BookingFlowError("Choose one of your vehicles.", 422, "validation");
  const misfit = fitProblem(l.spaces, l.vehicle);
  if (misfit) throw new BookingFlowError(misfit, 422, "validation");
  if (body.terms_version !== listingTermsVersion(l)) {
    throw new BookingFlowError("The owner's terms changed. Read and accept them again.", 409, "terms_changed");
  }
  const problem = windowProblem(limitsOf(l), body.starts_at, body.ends_at, now);
  if (problem) throw new BookingFlowError(problem, 422, "validation");

  const quote = serverQuote(l.id, l.pricing, body.starts_at, body.ends_at);
  const r = await deps.db.call<CreateResult>("driver_booking_create", {
    p_driver: driverId, p_property: l.id, p_vehicle: l.vehicle.id, p_starts: body.starts_at, p_ends: body.ends_at,
    p_ticket: body.rush_ticket_id ?? null, p_price: priceForDb(quote), p_idempotency_key: idempotencyKey, p_terms_version: body.terms_version,
  });
  if (r.error || !r.booking_id) throw createError(r);
  return mustLoad(deps, r.booking_id, driverId);
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function listBookings(deps: BookingDeps, driverId: string): Promise<Booking[]> {
  const rows = await deps.db.call<DriverBookingRow[] | null>("driver_bookings_json", { p_driver: driverId, p_limit: 200 });
  return (rows ?? []).map((row) => deps.toBooking(row));
}

export async function activeBooking(deps: BookingDeps, driverId: string): Promise<Booking | null> {
  const row = await deps.db.call<DriverBookingRow | null>("driver_booking_active_json", { p_driver: driverId });
  return row ? deps.toBooking(row) : null;
}

/**
 * POST /driver/bookings/:id/cancel. Free: nothing was paid. A request the
 * owner hasn't answered is withdrawn; a confirmed booking can be cancelled
 * until it starts. The owner is told.
 */
export async function cancelBooking(deps: BookingDeps, input: { driverId: string; bookingId: string; reason: string }): Promise<Booking> {
  const r = await deps.db.call<{ error?: string }>("booking_cancel_by_driver", { p_booking: input.bookingId, p_driver: input.driverId, p_reason: input.reason });
  if (r.error) throw new BookingFlowError("This booking can't be cancelled now.", 409, "not_cancellable");
  return mustLoad(deps, input.bookingId, input.driverId);
}

// ---------------------------------------------------------------------------
// At the space
// ---------------------------------------------------------------------------

export async function checkIn(deps: BookingDeps, input: { driverId: string; bookingId: string; method: "otp" | "qr" | "self" }): Promise<Booking> {
  const b = await mustLoad(deps, input.bookingId, input.driverId);
  // The method the booking shows (access is only revealed once confirmed).
  if (b.access && input.method !== b.access.check_in_method) {
    throw new BookingFlowError("Use the check-in method shown for this space.", 422, "validation");
  }
  const r = await deps.db.call<{ error?: string }>("booking_check_in", { p_booking: input.bookingId, p_driver: input.driverId, p_method: input.method });
  switch (r.error) {
    case undefined:
      break;
    case "method":
      throw new BookingFlowError("Use the check-in method shown for this space.", 422, "validation");
    case "too_early":
      throw new BookingFlowError(`Check-in opens ${RULES.checkInOpensMinutesBefore} minutes before your arrival time.`, 409, "too_early");
    case "ended":
      throw new BookingFlowError("This booking has ended.", 409, "ended");
    case "closed":
      throw new BookingFlowError(`Check-in closed ${RULES.noShowGraceMinutes} minutes after your start time.`, 409, "check_in_closed");
    default:
      throw new BookingFlowError("Only confirmed bookings can be checked in.", 409, "not_confirmed");
  }
  return mustLoad(deps, input.bookingId, input.driverId);
}

export async function checkOut(deps: BookingDeps, input: { driverId: string; bookingId: string }): Promise<CheckoutSummary> {
  const r = await deps.db.call<{ error?: string; actual_minutes: number }>("booking_check_out", { p_booking: input.bookingId, p_driver: input.driverId });
  if (r.error) throw new BookingFlowError("Only an active parking session can be checked out.", 409, "not_active");
  const booking = await mustLoad(deps, input.bookingId, input.driverId);
  const extra = booking.additional_charges.reduce((a, c) => a + c.paise, 0);
  const extended = booking.extensions.reduce((a, e) => a + e.amount_paise, 0);
  return { booking, actual_minutes: r.actual_minutes, additional_charges: booking.additional_charges, final_amount_paise: booking.total_paise + extended + extra };
}

interface PrepareResult {
  error?: "not_active" | "invalid";
  ok?: boolean;
  reason?: "not_after" | "step" | "max_stay" | "unavailable";
  max_minutes?: number;
  latest_possible_end: string | null;
}

/**
 * POST /driver/bookings/:id/extension/check. Is the later end possible, and
 * what does it cost? The slot isn't held: extendBooking checks again.
 */
export async function checkExtension(deps: BookingDeps, input: { driverId: string; bookingId: string; newEndsAt: string }): Promise<ExtensionCheck> {
  const b = await mustLoad(deps, input.bookingId, input.driverId);
  if (b.status !== "active") throw new BookingFlowError("Only an active parking session can be extended.", 409, "not_active");
  const l = await loadListing(deps.db, b.parking.id);
  if (!l?.pricing) throw gone();
  const later = Date.parse(input.newEndsAt) > Date.parse(b.ends_at);
  const quote = later ? serverQuote(l.id, l.pricing, b.ends_at, new Date(Date.parse(input.newEndsAt)).toISOString()) : null;
  const r = await deps.db.call<PrepareResult>("booking_extension_prepare", {
    p_booking: input.bookingId, p_driver: input.driverId, p_new_ends: input.newEndsAt,
    p_extra_parking_paise: quote?.parking_fee_paise ?? 0, p_extra_total_paise: quote?.total_paise ?? 0,
  });
  if (r.error === "not_active") throw new BookingFlowError("Only an active parking session can be extended.", 409, "not_active");
  if (r.error) throw new BookingFlowError("That extension can't be priced. Pick another time.", 422, "validation");
  const latest = r.latest_possible_end ? new Date(r.latest_possible_end).toISOString() : null;
  if (!r.ok) {
    const reason = {
      not_after: "Pick a time after your current departure.",
      step: `Times must be on ${RULES.slotMinutes}-minute steps.`,
      max_stay: `Maximum stay here is ${(r.max_minutes ?? l.pricing.max_duration_minutes) / 60} h.`,
      unavailable: "The space is booked or closed for part of that time.",
    }[r.reason ?? "unavailable"];
    return { ok: false, reason, quote: null, latest_possible_end: latest };
  }
  return { ok: true, reason: null, quote, latest_possible_end: latest };
}

/**
 * POST /driver/bookings/:id/extension. Moves the departure later when the
 * space is still free, at the price checkExtension quoted (worked out here
 * again). The driver pays the extra to the owner in cash, and the owner is
 * told how much more to collect.
 */
export async function extendBooking(deps: BookingDeps, input: { driverId: string; bookingId: string; newEndsAt: string }): Promise<Booking> {
  const check = await checkExtension(deps, input);
  if (!check.ok || !check.quote) throw new BookingFlowError(check.reason ?? "The space isn't free for that long.", 409, "unavailable", { latest_possible_end: check.latest_possible_end });
  const r = await deps.db.call<{ error?: string; ok?: boolean }>("booking_extend", {
    p_booking: input.bookingId, p_driver: input.driverId, p_new_ends: input.newEndsAt,
    p_extra_parking_paise: check.quote.parking_fee_paise, p_extra_total_paise: check.quote.total_paise,
  });
  if (r.error === "not_active") throw new BookingFlowError("Only an active parking session can be extended.", 409, "not_active");
  if (r.error || r.ok === false) throw new BookingFlowError("Someone just booked part of that time. Pick an earlier departure.", 409, "unavailable");
  return mustLoad(deps, input.bookingId, input.driverId);
}

// ---------------------------------------------------------------------------
// After the stay, and problems
// ---------------------------------------------------------------------------

export async function submitReview(
  deps: BookingDeps,
  input: { driverId: string; bookingId: string; parkingRating: number; ownerRating: number; comment: string | null },
): Promise<Review> {
  const r = await deps.db.call<Review & { error?: string }>("booking_review_create", {
    p_booking: input.bookingId, p_driver: input.driverId, p_parking_rating: input.parkingRating, p_owner_rating: input.ownerRating, p_comment: input.comment,
  });
  if (r.error === "not_completed") throw new BookingFlowError("You can review after checking out.", 409, "not_completed");
  if (r.error === "already") throw new BookingFlowError("You've already reviewed this booking.", 409, "already_reviewed");
  if (r.error) throw new BookingFlowError("Pick 1 to 5 stars, and keep the review under 1000 characters.", 422, "validation");
  return r;
}

export async function reportIssue(deps: BookingDeps, input: { driverId: string; bookingId: string; category: string; message: string }): Promise<{ id: string }> {
  const r = await deps.db.call<{ id?: string; error?: string }>("booking_issue_create", {
    p_booking: input.bookingId, p_driver: input.driverId, p_category: input.category, p_message: input.message,
  });
  if (r.error || !r.id) throw new BookingFlowError("Tell us a little more (10 to 1000 characters).", 422, "validation");
  return { id: r.id };
}

export async function messageOwner(deps: BookingDeps, input: { driverId: string; bookingId: string; message: string }): Promise<null> {
  const r = await deps.db.call<{ sent?: boolean; error?: string }>("booking_message_owner", {
    p_booking: input.bookingId, p_driver: input.driverId, p_message: input.message,
  });
  if (r.error === "not_allowed") throw new BookingFlowError("You can message the owner while a booking is upcoming or in progress.", 409, "not_allowed");
  if (r.error) throw new BookingFlowError("Write a message first (up to 500 characters).", 422, "validation");
  return null;
}
