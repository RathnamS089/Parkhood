import { RULES } from "@shared/driver/config";
import type { Booking, CancellationPolicy } from "@shared/driver/types";

/** Refund for a driver cancellation at `now`. Platform fee and GST are refunded only with a full refund. */
export function refundFor(policy: CancellationPolicy, b: Pick<Booking, "total_paise" | "parking_fee_paise" | "starts_at">, now: number) {
  const hoursBefore = (Date.parse(b.starts_at) - now) / 3_600_000;
  if (hoursBefore >= policy.full_refund_hours) return { paise: b.total_paise, full: true };
  if (hoursBefore > 0) return { paise: Math.round((b.parking_fee_paise * policy.late_refund_percent) / 100), full: false };
  return { paise: 0, full: false };
}

export function checkInOpensAt(b: Pick<Booking, "starts_at">) {
  return Date.parse(b.starts_at) - RULES.checkInOpensMinutesBefore * 60_000;
}

/** Not checked in by this time → no-show, and the slot goes to the waiting queue. */
export function checkInDeadline(b: Pick<Booking, "starts_at">) {
  return Date.parse(b.starts_at) + RULES.noShowGraceMinutes * 60_000;
}

/** Which actions the UI offers. The backend re-validates every one of them. */
export function bookingActions(b: Booking, now: number) {
  const start = Date.parse(b.starts_at), end = Date.parse(b.ends_at);
  const upcoming = b.status === "confirmed" || b.status === "pending_approval" || b.status === "payment_pending";
  return {
    pay: b.status === "payment_pending",
    navigate: (b.status === "confirmed" || b.status === "active") && !!b.access,
    checkIn: b.status === "confirmed" && now >= checkInOpensAt(b) && now < Math.min(end, checkInDeadline(b)),
    checkInOpensSoon: b.status === "confirmed" && now < checkInOpensAt(b),
    extend: b.status === "active",
    checkOut: b.status === "active",
    cancel: upcoming && now < start,
    receipt: b.status === "completed" || b.status === "cancelled" || b.status === "active" || b.status === "confirmed",
    review: b.status === "completed" && !b.reviewed,
    report: b.status !== "expired",
    contactOwner: b.status === "confirmed" || b.status === "active",
  };
}
