import { RULES } from "@/driver/config";
import { POLICIES } from "@/driver/lib/labels";
import type { Booking } from "@/driver/types";
import { findListing } from "./engine";
import { photosFor } from "./fixtures";
import { uuid, type MockBooking, type MockState } from "./store";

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
    hold_expires_at: b.hold_expires_at, parking_fee_paise: b.parking_fee_paise, platform_fee_paise: b.platform_fee_paise,
    tax_paise: b.tax_paise, total_paise: b.total_paise, additional_charges: b.additional_charges, refund_paise: b.refund_paise,
    cancellation_policy: POLICIES[l.policy], access_method: l.access_method,
    access: REVEAL.has(b.status) ? {
      address: l.exact.address, location: { lat: l.exact.lat, lng: l.exact.lng }, entrance_photo: photos[1], instructions: l.instructions,
      check_in_method: l.check_in_method, otp: l.check_in_method === "otp" ? b.otp : null, qr_payload: l.check_in_method === "qr" ? b.qr_payload : null,
    } : null,
    extensions: b.extensions, reviewed: b.reviewed, created_at: b.created_at, server_now: new Date(now).toISOString(),
  };
}

export function notify(s: MockState, userId: string, n: { kind: "booking" | "payment" | "reminder" | "system"; title: string; body: string; href: string | null }) {
  s.notifications.unshift({ id: uuid(), user_id: userId, read_at: null, created_at: new Date().toISOString(), ...n });
}

export const holdExpiry = (now: number) => new Date(now + RULES.holdMinutes * 60_000).toISOString();
