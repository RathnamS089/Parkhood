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

/* Bookings and disputes ----------------------------------------------------- */
export type AdminCashStatus = "due" | "received" | "not_received" | "none";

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
  total_paise: number;
  /** Cash on arrival: what the driver owes the host, and whether the host marked it received. */
  cash: { amount_paise: number; status: AdminCashStatus; received_at: string | null; reported_at: string | null };
  /** A request's answer-by time. */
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
  resolved_at: string | null;
}

/** No refunds: nothing is paid through ParkFee. An admin follows up and records the outcome. */
export type DisputeAction =
  | { action: "investigate"; note?: string }
  | { action: "resolve"; note: string }
  | { action: "reject"; note: string };

/* Cash ----------------------------------------------------------------------- */
export interface CashTotals {
  /** Bookings where cash was owed (the driver arrived). */
  bookings: number;
  received_paise: number;
  /** Drivers have arrived; the host hasn't marked the cash yet. */
  due_paise: number;
  /** Hosts reported the cash as not received (each one opens a dispute). */
  not_received_paise: number;
  /** Booked but not arrived yet: cash to come. */
  upcoming_paise: number;
}

export interface HostCashRow {
  host_id: string;
  host_name: string;
  bookings: number;
  received_paise: number;
  due_paise: number;
  not_received_paise: number;
  suspended: boolean;
}

export interface CashRow {
  booking_id: string;
  reference: string;
  driver_name: string;
  host_name: string;
  listing_title: string;
  amount_paise: number;
  status: AdminCashStatus;
  at: string;
}

export interface MoneyOverview {
  period_days: number;
  totals: CashTotals;
  hosts: HostCashRow[];
  cash: CashRow[];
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
  /** Requests waiting for the host to answer. */
  requests: AdminBooking[];
  parked: AdminBooking[];
  upcoming: AdminBooking[];
}

/* Overview ------------------------------------------------------------------ */
export interface AdminOverview {
  pending_listings: number;
  open_disputes: number;
  suspended_users: number;
  users: number;
  live: { requests: number; waiting: number; parked: number; upcoming: number };
  money: CashTotals;
  recent: AuditEntry[];
}
