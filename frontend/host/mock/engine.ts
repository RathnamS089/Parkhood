/**
 * Mock mode: what the backend does to a host workspace, done in the browser.
 * Pure functions over a Workspace (the adapter in ../services.ts loads and
 * saves it), so they are unit tested directly. The shared backend applies the
 * same rules in SQL (owner_booking_check_in, booking_cancel_by_host, the
 * payout functions); see docs/owner-workspace.md.
 */
import {
  canAct, cancellationReasons, displayPlate, formatTime, money, overlaps, refreshLedger, reserved, totalNet,
  type BookingAction, type Payout, type Workspace,
} from "@shared/owner/domain";
import { readCheckInQr, type CheckInCredential } from "@shared/owner/check-in";
import { demoOtp } from "./demo";

export type BookingActionInput = { credential?: CheckInCredential; reason?: string; details?: string };

export function getListing(state: Workspace, id: string) {
  const listing = state.listings.find(value => value.id === id && value.ownerId === state.owner.id);
  if (!listing) throw new Error("This parking space could not be found.");
  return listing;
}

export function getBooking(state: Workspace, id: string) {
  const booking = state.bookings.find(value => value.id === id);
  if (!booking) throw new Error("This booking could not be found.");
  getListing(state, booking.listingId);
  return booking;
}

const lapsedMessage = "This request ran out before you answered, so the driver got a full refund.";

/**
 * The host's own demo requests that weren't answered by their answer-by time
 * expire and are refunded in full (drivers' requests through the owner link
 * expire on the driver side).
 */
export function expireMockRequests(state: Workspace, now = Date.now()) {
  let changed = false;
  for (const booking of state.bookings) {
    if (booking.linked || booking.status !== "pending_approval" || !booking.answerBy || Date.parse(booking.answerBy) > now) continue;
    booking.status = "expired";
    if (booking.paymentStatus === "paid") booking.paymentStatus = "refunded";
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "cancellation", title: "Request " + booking.reference + " expired",
      description: `It wasn't answered by ${formatTime(booking.answerBy)}, so ${booking.customer.name} was refunded in full (demo, no money moves).`, at: new Date(now).toISOString(), read: false, href: "/host/bookings/" + booking.id });
    changed = true;
  }
  return changed;
}

export function transitionMockBooking(state: Workspace, id: string, action: BookingAction, input: BookingActionInput = {}, now = Date.now()) {
  const booking = getBooking(state, id);
  if (action === "approve" || action === "reject") {
    expireMockRequests(state, now);
    if (booking.status === "expired" && booking.answerBy) throw new Error(lapsedMessage);
  }
  if (!canAct(booking, action, now)) throw new Error("This action is unavailable for the current booking status.");
  if (action === "approve") {
    // Pay first: a paid request is booked. One from before pay-first waits for payment, as it used to.
    booking.status = booking.paymentStatus === "paid" ? "confirmed" : "payment_pending";
  }
  if (action === "reject") {
    booking.status = "cancelled";
    booking.cancellation = { reason: "Owner declined the booking request", details: "" };
    if (booking.paymentStatus === "paid") booking.paymentStatus = "refunded";
  }
  if (action === "check_in") {
    const credential = input.credential;
    const verified = credential?.method === "qr"
      ? readCheckInQr(credential.qr_payload, booking, true)
      : credential?.otp === demoOtp;
    if (!verified) throw new Error("That demo code does not match this booking. Check the code and try again.");
    booking.status = "active";
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "arrival", title: booking.customer.name + " has arrived",
      description: booking.vehicle.model + " · " + displayPlate(booking.vehicle.plate_masked), at: new Date().toISOString(), read: false, href: "/host/bookings/" + id });
  }
  if (action === "depart") {
    booking.status = "completed";
    booking.checkedOutAt = new Date(now).toISOString();
  }
  if (action === "approve_extension" && booking.extension) {
    const listing = getListing(state, booking.listingId);
    const end = booking.extension.endsAt;
    if (Date.parse(end) <= Date.parse(booking.endsAt)) throw new Error("The requested departure must be later than the current departure.");
    const conflict = state.bookings.some(other => other.id !== id && other.listingId === listing.id && other.bay === booking.bay && reserved(other) && overlaps(booking.endsAt, end, other.startsAt, other.endsAt));
    const blocked = listing.availability.blocks.some(block => overlaps(booking.endsAt, end, block.startsAt, block.endsAt));
    if (conflict || blocked) throw new Error("The requested extension overlaps another reservation or a blocked period.");
    booking.endsAt = end;
    delete booking.extension;
  }
  if (action === "reject_extension") delete booking.extension;
  if (action === "cancel") {
    if (!cancellationReasons.some(reason => reason === input.reason)) throw new Error("Choose a cancellation reason.");
    booking.status = "cancelled";
    booking.cancellation = { reason: input.reason!, details: input.details?.trim() ?? "" };
    if (booking.paymentStatus === "paid") booking.paymentStatus = "refund_pending";
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "cancellation", title: "Booking " + booking.reference + " cancelled",
      description: booking.customer.name + " · " + booking.cancellation.reason, at: new Date().toISOString(), read: false, href: "/host/bookings/" + id });
  }
  // The ledger follows: an entry once confirmed, reversed by a full refund.
  refreshLedger(state, now);
  return booking;
}

/**
 * A payout request (demo): everything ready to pay out goes into one payout
 * record. Like the shared backend, it's a record for ParkFee to pay by bank
 * transfer; automatic payouts need Razorpay Route and the owner's KYC.
 */
export function requestMockPayout(state: Workspace, now = Date.now()): Payout {
  refreshLedger(state, now);
  if (!state.payout.account) throw new Error("Add a payout account first.");
  if (state.payout.history.some(item => item.status === "processing")) throw new Error("Your last payout request is still being paid. You can ask again once it's done.");
  const ready = state.entries.filter(entry => entry.status === "available");
  if (!ready.length) throw new Error("Nothing is ready to pay out yet. Earnings are ready a day after each booking ends.");
  const payout: Payout = { id: crypto.randomUUID(), amountPaise: totalNet(ready), at: new Date(now).toISOString(), status: "processing", reference: null, bookings: ready.length };
  for (const entry of ready) { entry.status = "in_payout"; entry.payoutId = payout.id; }
  state.payout.history.unshift(payout);
  state.notifications.unshift({ id: crypto.randomUUID(), kind: "payout", title: "Payout requested",
    description: `${money(payout.amountPaise)} for ${ready.length} booking${ready.length === 1 ? "" : "s"}. ParkFee pays it to your account by bank transfer.`, at: payout.at, read: false, href: "/host/payouts" });
  refreshLedger(state, now);
  return payout;
}

/** Demo only: what ParkFee does once the bank transfer has gone (payout_mark in the shared backend). */
export function markMockPayoutSent(state: Workspace, id: string, now = Date.now()) {
  const payout = state.payout.history.find(item => item.id === id);
  if (!payout || payout.status !== "processing") throw new Error("This payout isn't waiting to be paid.");
  payout.status = "settled";
  payout.at = new Date(now).toISOString();
  payout.reference = "DEMO-UTR-" + id.slice(0, 8).toUpperCase();
  for (const entry of state.entries) if (entry.payoutId === id) entry.status = "settled";
  state.notifications.unshift({ id: crypto.randomUUID(), kind: "payout", title: "Payout sent",
    description: `${money(payout.amountPaise)} was sent to ${state.payout.account?.masked ?? "your account"} (demo, no money moves).`, at: payout.at, read: false, href: "/host/payouts" });
  refreshLedger(state, now);
  return payout;
}
