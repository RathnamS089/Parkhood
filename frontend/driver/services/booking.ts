/**
 * bookingService: create (as a payment hold), list, details, cancel,
 * check in, check out, extensions, issue reports and owner messages.
 * Status values are the shared set in types.ts; payment status is separate.
 * In shared mode every action is validated by the backend; the mock applies
 * the same rules locally.
 */
import { APP_MODE, RULES } from "@shared/driver/config";
import { buildQuote, overstayCharge } from "@/driver/lib/money";
import { refundFor, checkInOpensAt } from "@/driver/lib/rules";
import { syncServerClock } from "@shared/driver/lib/time";
import { POLICIES } from "@shared/driver/lib/labels";
import type { Booking, CheckoutSummary, IssueReport } from "@shared/driver/types";
import { validateWindow } from "./availability";
import { ServiceError } from "./errors";
import { request } from "./http";
import { flushDemoRefunds, refundDemoPayment } from "./payment";
import { splitRefund } from "@/driver/lib/rewards";
import { returnCash, unlockCashback, voidCashback } from "./mock/rewards";
import { holdExpiry, notify, toBooking } from "./mock/bookings";
import { closeRequest } from "./mock/requests";
import { findListing, intervalFree } from "./mock/engine";
import { siteFor } from "@shared/mock/fixtures";
import { checkFit } from "@/driver/lib/fit";
import { publicDetails } from "@/driver/lib/identity";
import { requireUserId } from "./mock/session";
import { rushEnabled, rushService } from "./rush";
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
  create(input: CreateBookingInput, idempotencyKey: string): Promise<Booking>;
  list(): Promise<Booking[]>;
  get(id: string): Promise<Booking>;
  active(): Promise<Booking | null>;
  cancel(id: string, reason: string): Promise<Booking>;
  checkIn(id: string, input: CheckInInput): Promise<Booking>;
  checkOut(id: string): Promise<CheckoutSummary>;
  reportIssue(input: IssueReport): Promise<{ id: string }>;
  messageOwner(id: string, message: string): Promise<void>;
}

/**
 * MOCK booking insert, shared by checkout and the waiting queue. Applies the
 * backend's rules: own vehicle that fits, licence/ID on file, current terms,
 * valid window, no overlap. Every booking starts as a 10-minute payment hold;
 * on a request-to-book space (needs_approval) payment sends it to the owner
 * (mock/requests.ts) instead of confirming it.
 */
export function insertMockBooking(s: MockState, uid: string, input: CreateBookingInput, idempotencyKey: string, opts: { forceInstant?: boolean; holdMs?: number; rushHoldId?: string } = {}) {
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
    status: "payment_pending", needs_approval: !instant,
    payment_status: "not_started", hold_expires_at: opts.holdMs != null ? new Date(now + opts.holdMs).toISOString() : holdExpiry(now),
    parking_fee_paise: q.parking_fee_paise, platform_fee_paise: q.platform_fee_paise, tax_paise: q.tax_paise, total_paise: q.total_paise,
    additional_charges: [], refund_paise: 0, checked_in_at: null, checked_out_at: null, extensions: [],
    otp: otp(), qr_payload: `parkfee:mock:${id}`, reviewed: false, created_at: new Date(now).toISOString(), idempotency_key: idempotencyKey,
    terms_version: input.terms_version, driver_details: publicDetails(details), rush_hold_id: opts.rushHoldId ?? null,
  };
  s.bookings.push(b);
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

export const mockBooking: BookingService & { simulateOwnerApproval(id: string): Promise<Booking>; simulateOwnerDecline(id: string): Promise<Booking> } = {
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
    try {
      return mutate((s) => toBooking(insertMockBooking(s, uid, input, idempotencyKey, rush ? { holdMs: rush.ms_left, rushHoldId: rush.id } : {})));
    } catch (e) {
      if (rush) void rushService.release(rush.id).catch(() => {});
      throw e;
    }
  },
  async list() {
    await Promise.all([latency(320), linkReady()]);
    const uid = requireUserId();
    const out = mutate((s) => {
      sweep(s);
      return s.bookings.filter((b) => b.driver_id === uid).sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at)).map((b) => toBooking(b));
    });
    void flushDemoRefunds();
    return out;
  },
  async get(id) {
    await Promise.all([latency(240), linkReady()]);
    const b = mutate(() => own(id));
    void flushDemoRefunds();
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
    // Check and price the refund first; a Razorpay test payment is refunded for
    // real (test mode) before the booking flips to cancelled.
    const pre = mutate(() => {
      const b = own(id);
      const now = Date.now();
      if (!["pending_approval", "payment_pending", "confirmed"].includes(b.status) || Date.parse(b.starts_at) <= now) {
        throw new ServiceError("This booking can't be cancelled any more.", "conflict", 409);
      }
      const paid = b.payment_status === "captured";
      // A paid request the owner hasn't accepted yet comes back in full, whatever the policy.
      const refund = !paid ? 0 : b.status === "pending_approval" ? b.total_paise : refundFor(POLICIES[findListing(b.listing_id)!.policy], b, now).paise;
      // Paid partly with ParkFee cash: that share comes back as ParkFee cash.
      return {
        paid, refund, split: splitRefund(refund, b.total_paise, b.cashback_used_paise ?? 0), payment: b.payment ?? null,
        rushHoldId: b.status === "payment_pending" ? b.rush_hold_id ?? null : null,
      };
    });
    // Hand the time straight back to other drivers instead of waiting for the hold to run out.
    if (pre.rushHoldId && rushEnabled()) await rushService.release(pre.rushHoldId).catch(() => {});
    const viaRazorpay = pre.paid && pre.payment?.provider === "razorpay" && !!pre.payment.payment_id;
    if (viaRazorpay && pre.split.to_payment > 0) await refundDemoPayment(pre.payment!.payment_id!, pre.split.to_payment);
    return mutate((s) => {
      const b = own(id);
      const now = Date.now();
      b.status = "cancelled";
      b.cancelled_by = "driver";
      b.refund_paise = pre.refund;
      b.cashback_returned_paise = pre.split.to_cash;
      returnCash(s, b, pre.split.to_cash, now);
      voidCashback(s, b.id);
      b.payment_status = pre.paid ? (pre.refund === b.total_paise ? "refunded" : pre.refund > 0 ? "partially_refunded" : "captured") : "not_started";
      b.hold_expires_at = null;
      const how = viaRazorpay ? "Razorpay test refund, no real money" : "mock, no money moved";
      const cashBack = pre.split.to_cash ? ` ₹${(pre.split.to_cash / 100).toFixed(0)} went back to your ParkFee cash.` : "";
      notify(s, b.driver_id, { kind: "booking", title: "Booking cancelled", body: pre.paid ? `Refund of ₹${(pre.split.to_payment / 100).toFixed(0)} (${how}).${cashBack} Reason: ${reason || "not given"}.` : "Your hold was released.", href: `/bookings/${b.id}` });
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
      notify(s, b.driver_id, { kind: "booking", title: "You're checked in", body: `Parking at ${l.title} until your departure time.`, href: `/bookings/${b.id}/active` });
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
      unlockCashback(s, b.id, now);
      notify(s, b.driver_id, { kind: "booking", title: "Checked out", body: `Thanks for parking with ${l.owner.first_name}. Rate your stay?`, href: `/bookings/${b.id}/check-out` });
      const booking = toBooking(b, now);
      const extra = b.additional_charges.reduce((a, c) => a + c.paise, 0);
      return { booking, actual_minutes: Math.max(1, Math.round((now - Date.parse(b.checked_in_at ?? b.starts_at)) / 60_000)), additional_charges: b.additional_charges, final_amount_paise: b.total_paise + b.extensions.reduce((a, e) => a + e.amount_paise, 0) + extra };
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
      if (b.payment_status !== "captured") {
        // A request made before pay-first: accepting starts the payment hold, as it used to.
        b.status = "payment_pending";
        b.needs_approval = false;
        b.hold_expires_at = holdExpiry(Date.now());
        notify(s, b.driver_id, { kind: "booking", title: "Request accepted", body: "Pay within 10 minutes to confirm your parking.", href: `/checkout?booking=${b.id}` });
        return toBooking(b);
      }
      b.status = "confirmed";
      b.hold_expires_at = null;
      notify(s, b.driver_id, { kind: "booking", title: `${owner} accepted. You're booked`, body: "The exact address and entry steps are now in your booking.", href: `/bookings/${b.id}` });
      return toBooking(b);
    });
  },
  /** MOCK ONLY: the owner declines. A paid request is refunded in full. */
  async simulateOwnerDecline(id) {
    await latency(400);
    const b = mutate((s) => {
      const bk = own(id);
      if (!closeRequest(s, bk, "declined", Date.now())) throw new ServiceError("This booking isn't waiting for the owner.", "conflict", 409);
      return toBooking(bk);
    });
    await flushDemoRefunds();
    return b;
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
  reportIssue: (input) => request<{ id: string }>(`/driver/bookings/${input.booking_id}/issues`, { method: "POST", body: input }),
  async messageOwner(id, message) {
    await request(`/driver/bookings/${id}/messages`, { method: "POST", body: { message } });
  },
};

export const bookingService: BookingService = APP_MODE === "shared" ? sharedBooking : mockBooking;
