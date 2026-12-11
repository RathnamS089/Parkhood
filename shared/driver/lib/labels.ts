import type { BookingStatus, CancellationPolicy, CancellationPolicyKey, Facility, PaymentStatus, PlaceCategory, VehicleType } from "@shared/driver/types";

export const VEHICLE_LABEL: Record<VehicleType, string> = {
  two_wheeler: "Two-wheeler", hatchback: "Hatchback", sedan: "Sedan", suv: "SUV", other: "Other",
};

export const FACILITY_LABEL: Record<Facility, string> = {
  cctv: "CCTV", security_guard: "Security guard", lighting: "Lit at night", ev_charging: "EV charging",
  covered: "Covered", gated: "Gated", independent_access: "Independent access", water_tap: "Water tap",
};

export const PLACE_CATEGORY_LABEL: Record<PlaceCategory, string> = {
  restaurant: "Restaurant", office: "Office", hospital: "Hospital", metro: "Metro", shopping: "Shopping",
  address: "Address", landmark: "Landmark", area: "Area",
};

export type Tone = "neutral" | "success" | "warning" | "danger" | "info";
export const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: Tone }> = {
  pending_approval: { label: "Awaiting owner", tone: "warning" },
  payment_pending: { label: "Payment pending", tone: "warning" },
  confirmed: { label: "Confirmed", tone: "success" },
  active: { label: "Parked now", tone: "info" },
  completed: { label: "Completed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
  expired: { label: "Expired", tone: "neutral" },
  no_show: { label: "No-show", tone: "danger" },
  disputed: { label: "In dispute", tone: "warning" },
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  not_started: "Not paid", pending: "Payment pending", authorized: "Authorised", captured: "Paid",
  failed: "Payment failed", refund_pending: "Refund pending", refunded: "Refunded", partially_refunded: "Partly refunded",
};

export const POLICIES: Record<CancellationPolicyKey, CancellationPolicy> = {
  flexible: { key: "flexible", title: "Flexible", summary: "Full refund up to 1 hour before arrival. 50% after that, until arrival.", full_refund_hours: 1, late_refund_percent: 50 },
  moderate: { key: "moderate", title: "Moderate", summary: "Full refund up to 6 hours before arrival. 50% after that, until arrival.", full_refund_hours: 6, late_refund_percent: 50 },
  strict: { key: "strict", title: "Strict", summary: "Full refund up to 24 hours before arrival. No refund after that.", full_refund_hours: 24, late_refund_percent: 0 },
};

/** Tabs on My bookings. */
export const BOOKING_TABS = {
  upcoming: ["pending_approval", "payment_pending", "confirmed"],
  active: ["active"],
  completed: ["completed", "disputed"],
  cancelled: ["cancelled", "expired", "no_show"],
} as const satisfies Record<string, readonly BookingStatus[]>;
export type BookingTab = keyof typeof BOOKING_TABS;
