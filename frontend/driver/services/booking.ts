/**
 * bookingService: create, list, details, cancel, check in, check out,
 * extensions, issue reports and owner messages. Status values are the shared
 * set in types.ts. Nothing is paid in the app: the driver pays the owner in
 * cash on arrival and the owner marks it received (booking.cash).
 * In shared mode every action is validated by the backend; the mock applies
 * the same rules locally.
 */
import { APP_MODE, RULES } from "@shared/driver/config";
import { buildQuote, formatINR, overstayCharge } from "@/driver/lib/money";
import { checkInOpensAt } from "@/driver/lib/rules";
import { fmtTime, syncServerClock } from "@shared/driver/lib/time";
import type { Booking, CheckoutSummary, IssueReport } from "@shared/driver/types";
import { validateWindow } from "./availability";
import { ServiceError } from "./errors";
import { request } from "./http";
import { applyCash, cashOf, notify, toBooking } from "./mock/bookings";
import { answerBy, closeRequest } from "./mock/requests";
import { findListing, intervalFree } from "./mock/engine";
import { siteFor } from "@shared/mock/fixtures";
import { checkFit } from "@/driver/lib/fit";
import { publicDetails } from "@/driver/lib/identity";
import { requireUserId } from "./mock/session";
import { rushDetails, rushEnabled, rushService } from "./rush";
import { isLinkedId } from "@shared/mock/linked";
import { linkReady, sendOwnerNote } from "./owner-link";
import { latency, load, mutate, otp, reference, sweep, uuid, type MockBooking, type MockState } from "./mock/store";

export interface CreateBookingInput {
  parking_id: string;
  vehicle_id: string;
  starts_at: string;
  ends_at: string;
  /** The owner's terms version the driver agreed to (SiteInfo.terms_version). */
  terms_version: string;
  /** The driver's waiting-room ticket for this space and day, when the space has a line (see rushService). */
  rush_ticket_id?: string | null;
}
export interface CheckInInput { method: "otp" | "qr" | "self"; arrival_photo?: string | null }

export interface BookingService {
  /** Instant book: confirmed straight away. Request to book: pending_approval until the owner answers. */
  create(input: CreateBookingInput, idempotencyKey: string): Promise<Booking>;
  list(): Promise<Booking[]>;
  get(id: string): Promise<Booking>;
  active(): Promise<Booking | null>;
  cancel(id: string, reason: string): Promise<Booking>;
  checkIn(id: string, input: CheckInInput): Promise<Booking>;
  checkOut(id: string): Promise<CheckoutSummary>;
  /** Moves the departure later when the space is free (check first with availabilityService.checkExtension). The extra time is paid in cash too. */
  extend(id: string, newEndsAt: string): Promise<Booking>;
  reportIssue(input: IssueReport): Promise<{ id: string }>;
  messageOwner(id: string, message: string): Promise<void>;
}

/**
 * MOCK booking insert, shared by checkout and the waiting queue. Applies the
 * backend's rules: own vehicle that fits, licence/ID on file, current terms,
 * valid window, no overlap. Instant book is confirmed straight away; on a
 * request-to-book space the owner answers first (mock/requests.ts). Either
 * way nothing is paid now: the driver pays the owner in cash on arrival.
 */
export function insertMockBooking(s: MockState, uid: string, input: CreateBookingInput, idempotencyKey: string, opts: { forceInstant?: boolean; rushHoldId?: string } = {}) {
  const l = findListing(input.parking_id);
  if (!l) throw new ServiceError("This parking space isn't available any more.", "not_found", 404);
  const v = s.vehicles.find((x) => x.id === input.vehicle_id && x.owner_id === uid);
  if (!v) throw new ServiceError("Choose one of your vehicles.", "validation", 422);
  if (!l.vehicle_types.includes(v.type)) throw new ServiceError("This space doesn't take that vehicle type.", "validation", 422);
  const site = siteFor(l);
  const fit = checkFit(v, site.spaces, l.entrance);
  if (!fit.fits) throw new ServiceError(`Your vehicle doesn't fit this space: ${fit.spaces[0]?.issues[0] ?? "size"}.`, "validation", 422);
  const details = s.driverDetails[uid];
  if (!details) throw new ServiceError("Add your driving licence and ID before booking.", "validation", 422);
  if (input.terms_version !== site.terms_version) throw new ServiceError("The owner's terms changed. Read and accept them again.", "conflict", 409);
  const now = Date.now();
  const err = validateWindow(l, input.starts_at, input.ends_at, now);
  if (err) throw new ServiceError(err, "validation", 422);
  if (!intervalFree(l, Date.parse(input.starts_at), Date.parse(input.ends_at), now, s)) {
    throw new ServiceError("Someone just booked part of that time. Pick another slot, or join the waiting queue.", "conflict", 409);
  }
  const instant = l.instant_book || !!opts.forceInstant;
  const q = buildQuote({ parkingId: l.id, hourlyPaise: l.hourly_paise, startsAt: input.starts_at, endsAt: input.ends_at, source: "mock" });
  const id = uuid();
  const b: MockBooking = {
    id, reference: reference(), listing_id: l.id, driver_id: uid,
    vehicle: { id: v.id, type: v.type, registration_number: v.registration_number, make: v.make, model: v.model, colour: v.colour },
    starts_at: input.starts_at, ends_at: input.ends_at,
    status: instant ? "confirmed" : "pending_approval", needs_approval: !instant,
    hold_expires_at: instant ? null : answerBy(now, input.starts_at),
    parking_fee_paise: q.parking_fee_paise, total_paise: q.total_paise, additional_charges: [],
    cash_status: "due", cash_received_at: null, cash_reported_at: null,
    checked_in_at: null, checked_out_at: null, extensions: [],
    otp: otp(), qr_payload: `parkfee:mock:${id}`, reviewed: false, created_at: new Date(now).toISOString(), idempotency_key: idempotencyKey,
    terms_version: input.terms_version, driver_details: publicDetails(details), rush_hold_id: opts.rushHoldId ?? null,
  };
  s.bookings.push(b);
  const owner = l.owner.first_name;
  const cash = formatINR(q.total_paise);
  notify(s, uid, instant
    ? { kind: "booking", title: "You're booked", body: `${l.title}, ${fmtTime(input.starts_at)}–${fmtTime(input.ends_at)}. Pay ${owner} ${cash} in cash when you arrive.`, href: `/bookings/${id}` }
    : { kind: "booking", title: `Request sent to ${owner}`, body: `${owner} has until ${fmtTime(b.hold_expires_at!)} to accept. If they do, you pay ${cash} in cash when you arrive.`, href: `/bookings/${id}` });
  return b;
}

function own(id: string) {
  const uid = requireUserId();
  const s = load();
  sweep(s);
  const b = s.bookings.find((x) => x.id === id && x.driver_id === uid);
  if (!b) throw new ServiceError("Booking not found.", "not_found", 404);
  return b;
}

export const mockBooking: BookingService & {
  simulateOwnerApproval(id: string): Promise<Booking>;
  simulateOwnerDecline(id: string): Promise<Booking>;
  simulateCash(id: string, received: boolean): Promise<Booking>;
} = {
  async create(input, idempotencyKey) {
    await Promise.all([latency(500), linkReady()]);
    const uid = requireUserId();
    const dup = mutate((s) => {
      sweep(s);
      return s.bookings.find((b) => b.idempotency_key === idempotencyKey && b.driver_id === uid);
    });
    if (dup) return toBooking(dup);
    // Instant-book time is first come, first served across every driver: the
    // rush server holds it (or refuses with 409) before the booking exists here.
    const l = findListing(input.parking_id);
    const rush = l?.instant_book && rushEnabled()
      ? (await rushService.hold({ ticketId: input.rush_ticket_id, parkingId: input.parking_id, starts_at: input.starts_at, ends_at: input.ends_at })).hold
      : null;
    let booking: Booking;
    try {
      booking = mutate((s) => toBooking(insertMockBooking(s, uid, input, idempotencyKey, rush ? { rushHoldId: rush.id } : {})));
    } catch (e) {
      if (rush) void rushService.release(rush.id).catch(() => {});
      throw e;
    }
    // Nothing to pay first: the rush server's claim becomes a booking at once.
    if (rush) {
      try {
        await rushService.confirm(rush.id);
      } catch (e) {
        const code = rushDetails(e).code;
        if (code !== "expired" && code !== "released") throw e;
        mutate((s) => {
          const b = s.bookings.find((x) => x.id === booking.id);
          if (b) { b.status = "expired"; b.cash_status = "none"; }
        });
        throw new ServiceError("That time went to another driver a moment ago. Pick another time.", "conflict", 409);
      }
    }
    return booking;
  },
  async list() {
    await Promise.all([latency(320), linkReady()]);
    const uid = requireUserId();
    return mutate((s) => {
      sweep(s);
      return s.bookings.filter((b) => b.driver_id === uid).sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at)).map((b) => toBooking(b));
    });
  },
  async get(id) {
    await Promise.all([latency(240), linkReady()]);
    const b = mutate(() => own(id));
    return toBooking(b);
  },
  async active() {
    const uid = load().sessionUserId;
    if (!uid) return null;
    const s = load();
    sweep(s);
    const b = s.bookings.find((x) => x.driver_id === uid && x.status === "active")
      ?? s.bookings.filter((x) => x.driver_id === uid && x.status === "confirmed").sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
    return b ? toBooking(b) : null;
  },
  async cancel(id, reason) {
    await latency(400);
    // Nothing was paid, so there is nothing to refund: the time goes back to other drivers.
    return mutate((s) => {
      const b = own(id);
      const now = Date.now();
      if (!["pending_approval", "confirmed"].includes(b.status) || Date.parse(b.starts_at) <= now) {
        throw new ServiceError("This booking can't be cancelled any more.", "conflict", 409);
      }
      const request = b.status === "pending_approval";
      b.status = "cancelled";
      b.cancelled_by = "driver";
      b.cash_status = "none";
      b.hold_expires_at = null;
      notify(s, b.driver_id, { kind: "booking", title: request ? "Request withdrawn" : "Booking cancelled", body: `Nothing to pay. Reason: ${reason || "not given"}.`, href: `/bookings/${b.id}` });
      return toBooking(b, now);
    });
  },
  async checkIn(id, input) {
    await latency(450);
    return mutate((s) => {
      const b = own(id);
      const now = Date.now();
      if (b.status !== "confirmed") throw new ServiceError("Only confirmed bookings can be checked in.", "conflict", 409);
      if (now < checkInOpensAt(b)) throw new ServiceError(`Check-in opens ${RULES.checkInOpensMinutesBefore} minutes before your arrival time.`, "conflict", 409);
      if (now >= Date.parse(b.ends_at)) throw new ServiceError("This booking has ended.", "conflict", 409);
      if (now >= Date.parse(b.starts_at) + RULES.noShowGraceMinutes * 60_000) throw new ServiceError(`Check-in closed ${RULES.noShowGraceMinutes} minutes after your start time.`, "conflict", 409);
      const l = findListing(b.listing_id)!;
      if (l.check_in_method !== input.method && !(input.method === "self" && l.check_in_method === "self")) {
        throw new ServiceError("Use the check-in method shown for this space.", "validation", 422);
      }
      b.status = "active";
      b.checked_in_at = new Date(now).toISOString();
      // The owner hears about it through the owner link (host spaces): "Driver arrived, collect ₹X cash".
      notify(s, b.driver_id, { kind: "cash", title: `Pay ${l.owner.first_name} ${formatINR(cashOf(b).amount_paise)} in cash`, body: `You're checked in at ${l.title}. Hand over the cash now; ${l.owner.first_name} marks it received.`, href: `/bookings/${b.id}/active` });
      return toBooking(b, now);
    });
  },
  async checkOut(id) {
    await latency(500);
    return mutate((s) => {
      const b = own(id);
      if (b.status !== "active") throw new ServiceError("Only an active parking session can be checked out.", "conflict", 409);
      const l = findListing(b.listing_id)!;
      const now = Date.now();
      const overMin = Math.floor((now - Date.parse(b.ends_at)) / 60_000);
      const charge = overstayCharge(l.hourly_paise, overMin);
      if (charge > 0) b.additional_charges.push({ label: `Overstay ${overMin} min (after ${RULES.overstayGraceMinutes} min grace)`, paise: charge });
      b.status = "completed";
      b.checked_out_at = new Date(now).toISOString();
      notify(s, b.driver_id, { kind: "booking", title: "Checked out", body: `Thanks for parking with ${l.owner.first_name}. Rate your stay?`, href: `/bookings/${b.id}/check-out` });
      const booking = toBooking(b, now);
      return { booking, actual_minutes: Math.max(1, Math.round((now - Date.parse(b.checked_in_at ?? b.starts_at)) / 60_000)), additional_charges: b.additional_charges, final_amount_paise: booking.cash.amount_paise };
    });
  },
  async extend(id, newEndsAt) {
    await latency(450);
    return mutate((s) => {
      const b = own(id);
      if (b.status !== "active") throw new ServiceError("Only an active parking session can be extended.", "conflict", 409);
      const l = findListing(b.listing_id)!;
      const now = Date.now();
      const from = Date.parse(b.ends_at), to = Date.parse(newEndsAt);
      if (!(to > from) || (to / 60_000) % RULES.slotMinutes) throw new ServiceError("Pick a later departure on a 30-minute step.", "validation", 422);
      if ((to - Date.parse(b.starts_at)) / 60_000 > l.max_minutes) throw new ServiceError(`Maximum stay here is ${l.max_minutes / 60} h.`, "validation", 422);
      if (!intervalFree(l, from, to, now, s, b.id)) throw new ServiceError("The space is booked or closed for part of that time.", "conflict", 409);
      const q = buildQuote({ parkingId: l.id, hourlyPaise: l.hourly_paise, startsAt: b.ends_at, endsAt: newEndsAt, source: "mock" });
      b.extensions.push({ id: uuid(), previous_ends_at: b.ends_at, new_ends_at: newEndsAt, amount_paise: q.total_paise, created_at: new Date(now).toISOString() });
      b.ends_at = newEndsAt;
      notify(s, b.driver_id, { kind: "booking", title: `Extended until ${fmtTime(newEndsAt)}`, body: `${formatINR(q.total_paise)} more in cash to ${l.owner.first_name}: ${formatINR(cashOf(b).amount_paise)} in all.`, href: `/bookings/${b.id}/active` });
      return toBooking(b, now);
    });
  },
  async reportIssue(input) {
    await latency(400);
    const b = own(input.booking_id);
    const id = uuid();
    mutate((s) => void s.issues.push({ ...input, id, created_at: new Date().toISOString() }));
    // Host spaces: the owner sees the report too (the admin space still gets it as a dispute).
    if (isLinkedId(b.listing_id)) await sendOwnerNote(b.id, "issue", input.message, input.category);
    return { id };
  },
  async messageOwner(id, message) {
    await latency(300);
    const b = own(id);
    if (!message.trim()) throw new ServiceError("Write a message first.", "validation", 422);
    const owner = findListing(b.listing_id)!.owner.first_name;
    // Host spaces: the message reaches the host workspace through the owner link.
    const delivered = isLinkedId(b.listing_id) && (await sendOwnerNote(b.id, "message", message));
    if (isLinkedId(b.listing_id) && !delivered) throw new ServiceError(`Couldn't reach ${owner} just now. Try again in a moment.`, "unavailable", 503);
    const note = delivered ? "" : " (mock: owners of demo spaces don't receive messages)";
    mutate((s) => notify(s, b.driver_id, { kind: "booking", title: `Message sent to ${owner}`, body: `“${message.slice(0, 80)}”${note}`, href: `/bookings/${id}` }));
  },
  /** MOCK ONLY (demo spaces have no owner): what the host workspace does when the owner accepts a request. */
  async simulateOwnerApproval(id) {
    await latency(400);
    return mutate((s) => {
      const b = own(id);
      if (b.status !== "pending_approval") throw new ServiceError("This booking isn't waiting for the owner.", "conflict", 409);
      const owner = findListing(b.listing_id)!.owner.first_name;
      b.status = "confirmed";
      b.hold_expires_at = null;
      notify(s, b.driver_id, { kind: "booking", title: `${owner} accepted. You're booked`, body: `The exact address and entry steps are now in your booking. Pay ${formatINR(cashOf(b).amount_paise)} in cash when you arrive.`, href: `/bookings/${b.id}` });
      return toBooking(b);
    });
  },
  /** MOCK ONLY: the owner declines. Nothing was paid, so the time is simply free again. */
  async simulateOwnerDecline(id) {
    await latency(400);
    return mutate((s) => {
      const bk = own(id);
      if (!closeRequest(s, bk, "declined", Date.now())) throw new ServiceError("This booking isn't waiting for the owner.", "conflict", 409);
      return toBooking(bk);
    });
  },
  /** MOCK ONLY (demo spaces have no owner): the owner marks the cash received, or reports it wasn't paid. */
  async simulateCash(id, received) {
    await latency(400);
    return mutate((s) => {
      const b = own(id);
      if (!["active", "completed"].includes(b.status) || b.cash_status === "received") throw new ServiceError("There's no cash waiting to be confirmed on this booking.", "conflict", 409);
      applyCash(s, b, received, Date.now());
      return toBooking(b);
    });
  },
};

async function withClock<T extends { server_now?: string }>(p: Promise<T>) {
  const v = await p;
  syncServerClock(v.server_now);
  return v;
}

export const sharedBooking: BookingService = {
  create: (input, idempotencyKey) => withClock(request<Booking>("/driver/bookings", { method: "POST", body: input, idempotencyKey })),
  list: () => request<Booking[]>("/driver/bookings"),
  get: (id) => withClock(request<Booking>(`/driver/bookings/${id}`)),
  active: () => request<Booking | null>("/driver/bookings/active"),
  cancel: (id, reason) => request<Booking>(`/driver/bookings/${id}/cancel`, { method: "POST", body: { reason } }),
  checkIn: (id, input) => withClock(request<Booking>(`/driver/bookings/${id}/check-in`, { method: "POST", body: input })),
  checkOut: (id) => request<CheckoutSummary>(`/driver/bookings/${id}/check-out`, { method: "POST" }),
  extend: (id, newEndsAt) => withClock(request<Booking>(`/driver/bookings/${id}/extension`, { method: "POST", body: { new_ends_at: newEndsAt } })),
  reportIssue: (input) => request<{ id: string }>(`/driver/bookings/${input.booking_id}/issues`, { method: "POST", body: input }),
  async messageOwner(id, message) {
    await request(`/driver/bookings/${id}/messages`, { method: "POST", body: { message } });
  },
};

export const bookingService: BookingService = APP_MODE === "shared" ? sharedBooking : mockBooking;
