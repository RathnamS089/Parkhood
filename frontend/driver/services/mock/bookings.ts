import { RULES } from "@shared/driver/config";
import { POLICIES } from "@shared/driver/lib/labels";
import type { Booking, BookingCash } from "@shared/driver/types";
import { findListing } from "./engine";
import { entrancePhotoFor, photosFor } from "@shared/mock/fixtures";
import { formatINR } from "@/driver/lib/money";
import { notify, type MockBooking, type MockState } from "./store";

const REVEAL = new Set(["confirmed", "active", "completed", "disputed"]);
/** Bookings that never went ahead owe nothing. */
const NOTHING_DUE = new Set(["pending_approval", "cancelled", "expired", "no_show"]);

/**
 * Cash on arrival: the parking charges, plus extensions and any overstay. Due
 * until the owner marks it received (or not received).
 */
export function cashOf(b: MockBooking): BookingCash {
  const amount = b.total_paise + b.extensions.reduce((a, e) => a + e.amount_paise, 0) + b.additional_charges.reduce((a, c) => a + c.paise, 0);
  const status = b.cash_status && b.cash_status !== "due" ? b.cash_status : NOTHING_DUE.has(b.status) && b.status !== "pending_approval" ? "none" : "due";
  return { amount_paise: amount, status, received_at: b.cash_received_at ?? null, reported_at: b.cash_reported_at ?? null };
}

/** Project a mock booking to the API shape. Access details only once confirmed. */
export function toBooking(b: MockBooking, now = Date.now()): Booking {
  const l = findListing(b.listing_id)!;
  const photos = photosFor(l);
  return {
    id: b.id, reference: b.reference, status: b.status,
    parking: { id: l.id, title: l.title, approx_area: l.approx_area, approx_location: l.approx, cover_photo: photos[0], is_mock: true },
    owner: { id: l.owner.id, first_name: l.owner.first_name, avatar_url: l.owner.avatar_url },
    vehicle: b.vehicle, starts_at: b.starts_at, ends_at: b.ends_at, checked_in_at: b.checked_in_at, checked_out_at: b.checked_out_at,
    hold_expires_at: b.hold_expires_at, needs_approval: b.needs_approval ?? false, cancelled_by: b.cancelled_by ?? null,
    parking_fee_paise: b.parking_fee_paise, total_paise: b.total_paise, additional_charges: b.additional_charges, cash: cashOf(b),
    cancellation_policy: POLICIES[l.policy], access_method: l.access_method,
    access: REVEAL.has(b.status) ? {
      address: l.exact.address, location: { lat: l.exact.lat, lng: l.exact.lng }, entrance_photo: entrancePhotoFor(l), instructions: l.instructions,
      check_in_method: l.check_in_method, otp: l.check_in_method === "otp" ? b.otp : null, qr_payload: l.check_in_method === "qr" ? b.qr_payload : null,
    } : null,
    extensions: b.extensions, reviewed: b.reviewed, created_at: b.created_at, server_now: new Date(now).toISOString(),
    check_in_deadline: new Date(Date.parse(b.starts_at) + RULES.noShowGraceMinutes * 60_000).toISOString(),
    driver_details: b.driver_details ?? null, terms_version: b.terms_version ?? null,
  };
}

export { notify };

/**
 * MOCK: the owner's answer about the cash, applied to the driver's booking
 * (from the demo buttons, or from the owner link for host spaces).
 */
export function applyCash(s: MockState, b: MockBooking, received: boolean, now: number) {
  const owner = findListing(b.listing_id)?.owner.first_name ?? "The owner";
  const amount = formatINR(cashOf(b).amount_paise);
  const at = new Date(now).toISOString();
  if (received) {
    b.cash_status = "received";
    b.cash_received_at = at;
    notify(s, b.driver_id, { kind: "cash", title: `${owner} received your cash`, body: `${amount} paid in cash for booking ${b.reference}. Thanks!`, href: `/bookings/${b.id}` });
  } else {
    b.cash_status = "not_received";
    b.cash_reported_at = at;
    notify(s, b.driver_id, { kind: "cash", title: `${owner} says the cash wasn't received`, body: `${amount} for booking ${b.reference}. ParkFee will look into it. If you paid, reply from your booking or report an issue.`, href: `/bookings/${b.id}` });
  }
  syncCashDispute(s, b, owner, now);
}

/**
 * An owner's "cash not received" report is a dispute for the admin space; if
 * the owner then marks the cash received, the dispute closes itself.
 */
export function syncCashDispute(s: MockState, b: MockBooking, owner: string, now: number) {
  const id = `cash-${b.id}`;
  const at = new Date(now).toISOString();
  const open = s.issues.some((i) => i.id === id);
  if (b.cash_status === "not_received" && !open) {
    s.issues.push({ id, booking_id: b.id, category: "cash_not_received", message: `${owner} reported that the ${formatINR(cashOf(b).amount_paise)} cash for this booking wasn't received.`, created_at: at, raised_by: `${owner} (host)` });
  }
  if (b.cash_status === "received" && open && s.admin && !["resolved", "rejected"].includes(s.admin.disputes[id]?.status ?? "open")) {
    s.admin.disputes[id] = { status: "resolved", resolution: `${owner} marked the cash received.`, resolved_at: at };
  }
}

