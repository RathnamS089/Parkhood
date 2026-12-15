import type { BookingStatus, CancellationPolicy, CancellationPolicyKey, CashStatus, Facility, PlaceCategory, VehicleType } from "@shared/driver/types";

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
  confirmed: { label: "Confirmed", tone: "success" },
  active: { label: "Parked now", tone: "info" },
  completed: { label: "Completed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
  expired: { label: "Expired", tone: "neutral" },
  no_show: { label: "No-show", tone: "danger" },
  disputed: { label: "In dispute", tone: "warning" },
};

/** Cash on arrival: where the driver's cash stands (docs/cash-payments.md). */
export const CASH_STATUS: Record<CashStatus, { label: string; tone: Tone }> = {
  due: { label: "Cash on arrival", tone: "neutral" },
  received: { label: "Paid in cash", tone: "success" },
  not_received: { label: "Cash not received", tone: "danger" },
  none: { label: "Nothing to pay", tone: "neutral" },
};

export const POLICIES: Record<CancellationPolicyKey, CancellationPolicy> = {
  flexible: { key: "flexible", title: "Flexible", summary: "Nothing is paid upfront, so cancelling is free. Please cancel at least 1 hour before arrival.", full_refund_hours: 1, late_refund_percent: 50 },
  moderate: { key: "moderate", title: "Moderate", summary: "Nothing is paid upfront, so cancelling is free. Please cancel at least 6 hours before arrival.", full_refund_hours: 6, late_refund_percent: 50 },
  strict: { key: "strict", title: "Strict", summary: "Nothing is paid upfront, so cancelling is free. Please cancel at least 24 hours before arrival.", full_refund_hours: 24, late_refund_percent: 0 },
};

/** Tabs on My bookings. */
export const BOOKING_TABS = {
  upcoming: ["pending_approval", "confirmed"],
  active: ["active"],
  completed: ["completed", "disputed"],
  cancelled: ["cancelled", "expired", "no_show"],
} as const satisfies Record<string, readonly BookingStatus[]>;
export type BookingTab = keyof typeof BOOKING_TABS;
