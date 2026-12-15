import { RULES } from "@shared/driver/config";
import { POLICIES } from "@shared/driver/lib/labels";
import type { Booking } from "@shared/driver/types";
import { findListing } from "./engine";
import { entrancePhotoFor, photosFor } from "@shared/mock/fixtures";
import type { MockBooking } from "./store";

const REVEAL = new Set(["confirmed", "active", "completed", "disputed"]);

/** Project a mock booking to the API shape. Access details only once confirmed. */
export function toBooking(b: MockBooking, now = Date.now()): Booking {
  const l = findListing(b.listing_id)!;
  const photos = photosFor(l);
  return {
    id: b.id, reference: b.reference, status: b.status, payment_status: b.payment_status,
    parking: { id: l.id, title: l.title, approx_area: l.approx_area, approx_location: l.approx, cover_photo: photos[0], is_mock: true },
    owner: { id: l.owner.id, first_name: l.owner.first_name, avatar_url: l.owner.avatar_url },
    vehicle: b.vehicle, starts_at: b.starts_at, ends_at: b.ends_at, checked_in_at: b.checked_in_at, checked_out_at: b.checked_out_at,
    hold_expires_at: b.hold_expires_at, needs_approval: b.needs_approval ?? false, cancelled_by: b.cancelled_by ?? null, parking_fee_paise: b.parking_fee_paise, platform_fee_paise: b.platform_fee_paise,
    tax_paise: b.tax_paise, total_paise: b.total_paise, additional_charges: b.additional_charges, refund_paise: b.refund_paise,
    cancellation_policy: POLICIES[l.policy], access_method: l.access_method,
    access: REVEAL.has(b.status) ? {
      address: l.exact.address, location: { lat: l.exact.lat, lng: l.exact.lng }, entrance_photo: entrancePhotoFor(l), instructions: l.instructions,
      check_in_method: l.check_in_method, otp: l.check_in_method === "otp" ? b.otp : null, qr_payload: l.check_in_method === "qr" ? b.qr_payload : null,
    } : null,
    extensions: b.extensions, reviewed: b.reviewed, created_at: b.created_at, server_now: new Date(now).toISOString(),
    check_in_deadline: new Date(Date.parse(b.starts_at) + RULES.noShowGraceMinutes * 60_000).toISOString(),
    driver_details: b.driver_details ?? null, terms_version: b.terms_version ?? null,
    payment: b.payment ?? null,
    cashback_used_paise: b.cashback_used_paise ?? 0,
    cashback_returned_paise: b.cashback_returned_paise ?? 0,
  };
}

export { notify } from "./store";

export const holdExpiry = (now: number) => new Date(now + RULES.holdMinutes * 60_000).toISOString();
