/**
 * Mock mode: what the backend does to a host workspace, done in the browser.
 * Pure functions over a Workspace (the adapter in ../services.ts loads and
 * saves it), so they are unit tested directly. The shared backend applies the
 * same rules in SQL (owner_booking_check_in, booking_cancel_by_host,
 * owner_booking_cash); see docs/owner-workspace.md and docs/cash-payments.md.
 */
import {
  canAct, cancellationReasons, displayPlate, formatTime, money, overlaps, refreshLedger, reserved,
  type BookingAction, type Workspace,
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

const lapsedMessage = "This request ran out before you answered, so the time is free again.";

/**
 * The host's own demo requests that weren't answered by their answer-by time
 * expire (drivers' requests through the owner link expire on the driver side).
 */
export function expireMockRequests(state: Workspace, now = Date.now()) {
  let changed = false;
  for (const booking of state.bookings) {
    if (booking.linked || booking.status !== "pending_approval" || !booking.answerBy || Date.parse(booking.answerBy) > now) continue;
    booking.status = "expired";
    booking.cash = { ...booking.cash, status: "none" };
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "cancellation", title: "Request " + booking.reference + " expired",
      description: `It wasn't answered by ${formatTime(booking.answerBy)}, so the time is free again.`, at: new Date(now).toISOString(), read: false, href: "/host/bookings/" + booking.id });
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
  if (action === "approve") booking.status = "confirmed";
  if (action === "reject") {
    booking.status = "cancelled";
    booking.cancellation = { reason: "Owner declined the booking request", details: "" };
    booking.cash = { ...booking.cash, status: "none" };
  }
  if (action === "check_in") {
    const credential = input.credential;
    const verified = credential?.method === "qr"
      ? readCheckInQr(credential.qr_payload, booking, true)
      : credential?.otp === demoOtp;
    if (!verified) throw new Error("That demo code does not match this booking. Check the code and try again.");
    booking.status = "active";
    booking.checkedInAt = new Date(now).toISOString();
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "arrival", title: `${booking.customer.name} arrived: collect ${money(booking.cash.amountPaise)} cash`,
      description: booking.vehicle.model + " · " + displayPlate(booking.vehicle.plate_masked) + " · Bay " + booking.bay + ". Mark it received once you have it.", at: new Date(now).toISOString(), read: false, href: "/host/bookings/" + id });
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
    // The extra time is paid in cash too, at the owner's rate.
    const extra = Math.round((listing.hourlyPaise * (Date.parse(end) - Date.parse(booking.endsAt))) / 3_600_000);
    booking.endsAt = end;
    booking.cash = { ...booking.cash, amountPaise: booking.cash.amountPaise + extra };
    booking.expectedPaise = booking.cash.amountPaise;
    delete booking.extension;
  }
  if (action === "reject_extension") delete booking.extension;
  if (action === "cancel") {
    if (!cancellationReasons.some(reason => reason === input.reason)) throw new Error("Choose a cancellation reason.");
    booking.status = "cancelled";
    booking.cancellation = { reason: input.reason!, details: input.details?.trim() ?? "" };
    booking.cash = { ...booking.cash, status: "none" };
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "cancellation", title: "Booking " + booking.reference + " cancelled",
      description: booking.customer.name + " · " + booking.cancellation.reason, at: new Date().toISOString(), read: false, href: "/host/bookings/" + id });
  }
  if (action === "cash_received") {
    booking.cash = { ...booking.cash, status: "received", receivedAt: new Date(now).toISOString() };
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "cash", title: `Cash received: ${money(booking.cash.amountPaise)}`,
      description: `${booking.customer.name} paid in cash for ${booking.reference}.`, at: new Date(now).toISOString(), read: false, href: "/host/bookings/" + id });
  }
  if (action === "cash_not_received") {
    booking.cash = { ...booking.cash, status: "not_received", reportedAt: new Date(now).toISOString() };
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "cash", title: "Reported: cash not received",
      description: `${booking.reference} · ${money(booking.cash.amountPaise)}. ParkFee will contact ${booking.customer.name} and you. Mark it received if they pay later.`, at: new Date(now).toISOString(), read: false, href: "/host/bookings/" + id });
  }
  // The cash ledger follows the bookings.
  refreshLedger(state);
  return booking;
}
