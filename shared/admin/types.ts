/**
 * Admin space: the shapes both adapters return (mock in the browser, shared
 * from /api/admin/*). Money is integer paise; times are ISO strings shown in
 * Asia/Kolkata.
 */
export type AppRole = "driver" | "host" | "admin";

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  target: string;
  detail: string | null;
}

/* Listing approval --------------------------------------------------------- */
export type SubmissionStatus = "pending" | "approved" | "rejected";

export interface ListingSubmission {
  id: string;
  title: string;
  area: string;
  /** Full address: admins check it against the documents. */
  address: string | null;
  lat: number | null;
  lng: number | null;
  host: { id: string; name: string; joined_at: string | null; live_listings: number };
  submitted_at: string;
  status: SubmissionStatus;
  hourly_paise: number | null;
  bays: number | null;
  vehicle_types: string[];
  photos: { url: string; alt: string }[];
  documents: { name: string; kind: string }[];
  /** Quick checks before a person looks: pin in the service area, enough photos, documents, price range. */
  checks: { label: string; ok: boolean }[];
  notes: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  is_demo: boolean;
  /** Shared mode: the full review page with photos and documents. */
  review_href?: string;
}

/* Bookings, disputes and refunds ------------------------------------------- */
export interface AdminBooking {
  id: string;
  reference: string;
  listing_id: string;
  listing_title: string;
  host_id: string;
  host_name: string;
  driver_id: string;
  driver_name: string;
  starts_at: string;
  ends_at: string;
  status: string;
  parking_fee_paise: number;
  platform_fee_paise: number;
  tax_paise: number;
  total_paise: number;
  refunded_paise: number;
  /** Still refundable to the driver: total paid minus refunds so far. */
  refundable_paise: number;
  payment: { provider: "razorpay" | "mock"; payment_id: string | null; test_mode: boolean; status: string } | null;
  hold_expires_at: string | null;
  created_at: string;
  /** Mock mode: made in this browser ("app") or seeded platform history ("seed"). */
  source?: "app" | "seed";
}

export type DisputeStatus = "open" | "investigating" | "resolved" | "rejected";

export interface AdminDispute {
  id: string;
  booking: AdminBooking;
  category: string;
  message: string;
  raised_by: string;
  raised_at: string;
  status: DisputeStatus;
  resolution: string | null;
  refund_paise: number | null;
  resolved_at: string | null;
}

export type DisputeAction =
  | { action: "investigate"; note?: string }
  | { action: "refund"; amount_paise: number; note: string }
  | { action: "reject"; note: string };

export interface RefundResult {
  booking: AdminBooking;
  refund_paise: number;
  /** "mock": no money moved; "razorpay_test" / "razorpay": sent to Razorpay; "queued": will be retried. */
  sent_via: "mock" | "razorpay_test" | "razorpay" | "queued";
}

/* Money ---------------------------------------------------------------------- */
export interface PaymentsStatus {
  provider: "razorpay" | "mock";
  mode: "test" | "live" | null;
  /** "rzp_test_…AB12": never the secret. */
  key_hint: string | null;
  flow: "backend" | "demo" | null;
  webhook_secret_set: boolean;
  cron_secret_set: boolean;
  /** Razorpay Route (automatic host payouts) needs a separate approval; until then payouts are manual. */
  payouts: "manual";
  /** Why Razorpay is off even though keys are set (e.g. live keys in mock mode). */
  problem: string | null;
}

export interface MoneyTotals {
  bookings: number;
  /** Parking fees drivers paid (before refunds). */
  gross_paise: number;
  /** Driver-side platform fee kept after refunds. */
  platform_fee_paise: number;
  /** Host-side commission on parking fees kept. */
  commission_paise: number;
  gst_paise: number;
  refunds_paise: number;
  host_net_paise: number;
  paid_out_paise: number;
  payout_due_paise: number;
}

export interface HostPayoutRow {
  host_id: string;
  host_name: string;
  bookings: number;
  gross_paise: number;
  commission_paise: number;
  refunds_paise: number;
  net_paise: number;
  paid_paise: number;
  due_paise: number;
  status: "due" | "paid_up" | "on_hold";
  last_payout_at: string | null;
  suspended: boolean;
}

export interface PaymentRow {
  booking_id: string;
  reference: string;
  driver_name: string;
  listing_title: string;
  amount_paise: number;
  refunded_paise: number;
  provider: "razorpay" | "mock";
  payment_id: string | null;
  status: string;
  test_mode: boolean;
  at: string;
}

export interface MoneyOverview {
  period_days: number;
  commission_bps: number;
  totals: MoneyTotals;
  hosts: HostPayoutRow[];
  payments: PaymentRow[];
  razorpay: PaymentsStatus;
}

/* Users ---------------------------------------------------------------------- */
export interface AdminUser {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  roles: AppRole[];
  joined_at: string | null;
  bookings: number;
  listings: number;
  status: "active" | "suspended";
  suspended_reason: string | null;
  suspended_at: string | null;
  /** Mock mode: a sign-in account in this browser, or an invented host or driver from the demo data. */
  kind?: "account" | "demo";
}

/* Live (read-only) --------------------------------------------------------- */
export interface LiveLine {
  parking_id: string;
  listing_title: string;
  date: string;
  capacity: number;
  turn_seconds: number;
  hold_seconds: number;
  waiting: number;
  choosing: number;
  holding: number;
  booked_today: number;
  arrivals: number;
  peak_waiting: number;
  avg_wait_seconds: number | null;
  holds: { id: string; label: string; starts_at: string; ends_at: string; expires_at: string }[];
  events: { at: string; kind: string; text: string }[];
}

export interface LiveView {
  server_now: string;
  lines: LiveLine[];
  /** Bookings waiting for payment (a hold is blocking the time). */
  holds: AdminBooking[];
  parked: AdminBooking[];
  upcoming: AdminBooking[];
}

/* Overview ------------------------------------------------------------------ */
export interface AdminOverview {
  pending_listings: number;
  open_disputes: number;
  suspended_users: number;
  users: number;
  live: { holds: number; waiting: number; parked: number; upcoming: number };
  money: MoneyTotals;
  razorpay: PaymentsStatus;
  recent: AuditEntry[];
}
