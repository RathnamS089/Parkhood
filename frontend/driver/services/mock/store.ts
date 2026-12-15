/**
 * In-browser MOCK backend state (NEXT_PUBLIC_APP_MODE=mock). Persists to
 * localStorage so refreshes keep bookings, and applies the same rules the
 * shared backend will enforce (overlaps, check-in window, holds), so the UI
 * can be built and tested end to end without a server. Not a database.
 */
import { RULES } from "@shared/driver/config";
import { addDays, fromIST, istParts } from "@shared/driver/lib/time";
import type { BookingStatus, CashStatus, DriverDetails, DriverDetailsPublic, IssueReport, Notification, NotificationPrefs, PriceLine, Review, User, Vehicle, WaitlistStatus } from "@shared/driver/types";
import { readJSON, writeJSON } from "../storage";
import type { AuditEntry, AdminBooking, DisputeStatus, ListingSubmission } from "@shared/admin/types";
import { MOCK_ADMIN, MOCK_LISTINGS, MOCK_USER } from "@shared/mock/fixtures";

export const STORE_KEY = "parkfee.mock.v1";

export interface MockBooking {
  id: string;
  reference: string;
  listing_id: string;
  driver_id: string;
  vehicle: Pick<Vehicle, "id" | "type" | "registration_number" | "make" | "model" | "colour">;
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  /** pending_approval: when the owner has to answer by. */
  hold_expires_at: string | null;
  parking_fee_paise: number;
  /** Same as parking_fee_paise: no fees on cash bookings. */
  total_paise: number;
  additional_charges: PriceLine[];
  /** Cash on arrival: "due" until the owner marks it received or not received. */
  cash_status?: CashStatus;
  cash_received_at?: string | null;
  cash_reported_at?: string | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  extensions: { id: string; previous_ends_at: string; new_ends_at: string; amount_paise: number; created_at: string }[];
  otp: string;
  qr_payload: string;
  reviewed: boolean;
  created_at: string;
  idempotency_key?: string;
  terms_version?: string | null;
  driver_details?: DriverDetailsPublic | null;
  /** The rush server's hold this booking was claimed with (instant-book spaces). */
  rush_hold_id?: string | null;
  /** Host spaces: the last owner action applied from the owner link, and the link run it came from. */
  link_epoch?: string | null;
  link_seq?: number;
  /** Request-to-book: the owner answers first (see mock/requests.ts). */
  needs_approval?: boolean;
  cancelled_by?: "driver" | "owner" | "admin" | "system" | null;
}

export interface MockWaitlist {
  id: string;
  user_id: string;
  listing_id: string;
  vehicle_id: string;
  starts_at: string;
  ends_at: string;
  terms_version: string;
  status: WaitlistStatus;
  offer_expires_at: string | null;
  booking_id: string | null;
  created_at: string;
}

export interface MockState {
  version: 1;
  accounts: { user: User; password: string }[];
  sessionUserId: string | null;
  vehicles: (Vehicle & { owner_id: string })[];
  bookings: MockBooking[];
  saved: { user_id: string; listing_id: string }[];
  notifications: (Notification & { user_id: string })[];
  prefs: Record<string, NotificationPrefs>;
  reviews: (Review & { listing_id: string })[];
  issues: MockIssue[];
  /** Driver licence + ID (last 4 only), per user. */
  driverDetails: Record<string, DriverDetails>;
  waitlist: MockWaitlist[];
  /** Fictional other drivers' slots that were released ("listingId:slotStartMs"). */
  released: string[];
  /** Admin space (mock): seeded on the first admin visit. */
  admin?: MockAdminState;
}

/**
 * An issue report: the driver's own, or an owner's "cash not received" report
 * (raised_by names the owner), which the admin space shows as a dispute.
 */
export type MockIssue = Omit<IssueReport, "category"> & {
  category: IssueReport["category"] | "cash_not_received";
  id: string;
  created_at: string;
  raised_by?: string;
};

/**
 * MOCK admin data. Submissions and other drivers' bookings (ledger) are
 * invented platform history; disputes are the driver's own issue reports,
 * owners' "cash not received" reports and a few invented ones; decisions and
 * suspensions are what the admin did.
 */
export interface MockAdminState {
  seeded_at: string;
  submissions: ListingSubmission[];
  /** Invented bookings by other drivers, so the money pages have history. */
  ledger: AdminBooking[];
  /** Admin decisions on issue reports (by issue id). */
  disputes: Record<string, { status: DisputeStatus; resolution: string | null; resolved_at: string | null }>;
  /** Issue reports on ledger bookings (invented drivers). */
  issues: (MockIssue & { raised_by: string })[];
  suspensions: Record<string, { reason: string; at: string; by: string }>;
  audit: AuditEntry[];
}
export const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });

export const reference = () => `PF-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;
export const otp = () => String(Math.floor(100000 + Math.random() * 900000));

function seed(): MockState {
  const now = Date.now();
  const created = new Date(now - 30 * 86_400_000).toISOString();
  const demoVehicle: MockState["vehicles"][number] = {
    id: "7d0c4a1e-4f5b-4a8e-9c3d-000000000001", owner_id: MOCK_USER.id, type: "hatchback", registration_number: "KA05MN4821",
    make: "Maruti Suzuki", model: "Swift", colour: "Red", fuel: "petrol", is_default: true, created_at: created,
  };
  const l = MOCK_LISTINGS[0];
  const pastDate = addDays(istParts(now).date, -3);
  const pastStart = fromIST(pastDate, "10:00").toISOString(), pastEnd = fromIST(pastDate, "13:00").toISOString();
  const completed: MockBooking = {
    id: "9a3e7f10-5b2c-4d8e-8f1a-000000000001", reference: "PF-DEMO11", listing_id: l.id, driver_id: MOCK_USER.id,
    vehicle: { id: demoVehicle.id, type: demoVehicle.type, registration_number: demoVehicle.registration_number, make: demoVehicle.make, model: demoVehicle.model, colour: demoVehicle.colour },
    starts_at: pastStart, ends_at: pastEnd, status: "completed", hold_expires_at: null,
    parking_fee_paise: 12000, total_paise: 12000, additional_charges: [],
    cash_status: "received", cash_received_at: new Date(Date.parse(pastStart) + 5 * 60_000).toISOString(), cash_reported_at: null,
    checked_in_at: pastStart, checked_out_at: new Date(Date.parse(pastEnd) - 20 * 60_000).toISOString(), extensions: [],
    otp: "482913", qr_payload: "parkfee:demo:PF-DEMO11", reviewed: false, created_at: new Date(Date.parse(pastStart) - 86_400_000).toISOString(),
  };
  const cancelledDate = addDays(istParts(now).date, -6);
  const cancelled: MockBooking = {
    ...completed, id: "9a3e7f10-5b2c-4d8e-8f1a-000000000002", reference: "PF-DEMO22", listing_id: MOCK_LISTINGS[2].id,
    starts_at: fromIST(cancelledDate, "18:00").toISOString(), ends_at: fromIST(cancelledDate, "20:00").toISOString(),
    status: "cancelled", cancelled_by: "driver", parking_fee_paise: 12000, total_paise: 12000,
    cash_status: "due", cash_received_at: null, cash_reported_at: null,
    checked_in_at: null, checked_out_at: null, qr_payload: "parkfee:demo:PF-DEMO22",
  };
  const state: MockState = {
    version: 1,
    accounts: [{ user: { ...MOCK_USER, avatar_url: null, onboarded_at: created, created_at: created, roles: ["driver"] }, password: "ParkFee2026" }, adminAccount(created)],
    sessionUserId: null,
    vehicles: [demoVehicle],
    bookings: [completed, cancelled],
    saved: [{ user_id: MOCK_USER.id, listing_id: MOCK_LISTINGS[1].id }],
    notifications: [
      { id: uuid(), user_id: MOCK_USER.id, kind: "system", title: "Welcome to ParkFee", body: "This is mock mode: bookings here are simulated. You pay owners in cash when you arrive.", href: null, read_at: null, created_at: created },
      { id: uuid(), user_id: MOCK_USER.id, kind: "booking", title: "How was your parking?", body: "Rate your stay at Gated driveway near JP Nagar Metro.", href: `/bookings/${completed.id}/check-out`, read_at: null, created_at: pastEnd },
    ],
    prefs: {},
    reviews: [],
    issues: [],
    driverDetails: {
      [MOCK_USER.id]: { licence_number: "KA0520180012345", id_type: "aadhaar", id_last4: "0123", updated_at: created },
    },
    waitlist: [],
    released: [],
  };
  return state;
}

function adminAccount(created: string): MockState["accounts"][number] {
  return { user: { ...MOCK_ADMIN, avatar_url: null, onboarded_at: created, created_at: created, roles: ["admin"] }, password: "ParkFee2026" };
}

/** A suspended account can't sign in (mock: set from the admin space). */
export function suspensionOf(s: MockState, userId: string) {
  return s.admin?.suspensions[userId] ?? null;
}

let cache: MockState | null = null;

export function load(): MockState {
  if (cache) return cache;
  const s = readJSON<MockState | null>(STORE_KEY, null);
  cache = s && s.version === 1 ? s : seed();
  // Older mock stores (before identity and the waiting queue) get the new fields.
  cache.driverDetails ??= {};
  cache.waitlist ??= [];
  cache.released ??= [];
  // Older stores (before cash on arrival) drop the payment records, and holds that were waiting for payment lapse.
  migrateToCash(cache);
  // Older stores (before the admin space) get the ops account.
  if (!cache.accounts.some((a) => a.user.id === MOCK_ADMIN.id)) cache.accounts.push(adminAccount(new Date(Date.now() - 30 * 86_400_000).toISOString()));
  return cache;
}

/** Stores from before cash on arrival: payment fields go, unpaid holds expire, fees come off. */
function migrateToCash(s: MockState) {
  const old = s as MockState & Record<string, unknown>;
  for (const key of ["orders", "cashback", "cashSpends", "demoRefunds"]) delete old[key];
  // The admin space's invented history was priced with fees and paid online: seed it again.
  if (s.admin && (!s.admin.ledger[0] || !("cash" in s.admin.ledger[0]))) delete s.admin;
  for (const b of s.bookings as (MockBooking & Record<string, unknown>)[]) {
    if ((b.status as string) === "payment_pending") { b.status = "expired"; b.hold_expires_at = null; }
    if ("payment_status" in b || "platform_fee_paise" in b) {
      const paid = b.payment_status === "captured" || b.payment_status === "partially_refunded";
      for (const key of ["payment_status", "payment", "platform_fee_paise", "tax_paise", "refund_paise", "cashback_used_paise", "cashback_returned_paise"]) delete b[key];
      b.total_paise = b.parking_fee_paise;
      b.cash_status ??= paid && b.status === "completed" ? "received" : "due";
    }
  }
}

export function save(s: MockState) {
  cache = s;
  writeJSON(STORE_KEY, s);
  saveHook?.(s);
}

/** Set by ../owner-link.ts: bookings on host spaces are sent to the owner after every change. */
let saveHook: ((s: MockState) => void) | null = null;
export function setSaveHook(fn: (s: MockState) => void) {
  saveHook = fn;
}

export function mutate<T>(fn: (s: MockState) => T): T {
  const s = load();
  const out = fn(s);
  save(s);
  return out;
}

export function resetMockStore() {
  cache = null;
  save(seed());
}

/** Simulated network latency so loading states are visible. Zero in tests. */
export async function latency(ms = 280) {
  if (typeof process !== "undefined" && (process.env.VITEST || process.env.NODE_ENV === "test")) return;
  await new Promise((r) => setTimeout(r, ms + Math.random() * 120));
}

export function currentUserId(s = load()) {
  return s.sessionUserId;
}

export function notify(s: MockState, userId: string, n: { kind: Notification["kind"]; title: string; body: string; href: string | null }) {
  s.notifications.unshift({ id: uuid(), user_id: userId, read_at: null, created_at: new Date().toISOString(), ...n });
}

/**
 * Time moves on between visits: mark no-shows and hand released time to the
 * waiting queue, like the backend's sweeps.
 */
export function sweep(s: MockState, now = Date.now()) {
  for (const b of s.bookings) {
    // No-show: not checked in 10 minutes after the start. The slot is released; nothing is owed.
    if (b.status === "confirmed" && now >= Date.parse(b.starts_at) + RULES.noShowGraceMinutes * 60_000) {
      b.status = "no_show";
      notify(s, b.driver_id, {
        kind: "booking", title: "Booking cancelled: no-show",
        body: `You didn't check in within ${RULES.noShowGraceMinutes} minutes of your start time, so the slot went to the next driver.`,
        href: `/bookings/${b.id}`,
      });
    }
  }
  // Waiting queue: lapsed offers pass on; free time is offered to the next driver in line.
  for (const w of s.waitlist) {
    if (w.status === "offered" && w.offer_expires_at && Date.parse(w.offer_expires_at) < now) {
      w.status = "expired";
      notify(s, w.user_id, { kind: "booking", title: "Queue offer expired", body: "You didn't accept in time, so the slot went to the next driver.", href: "/bookings?tab=upcoming" });
    }
    if (w.status === "waiting" && Date.parse(w.starts_at) + RULES.noShowGraceMinutes * 60_000 < now && Date.parse(w.ends_at) < now) w.status = "expired";
  }
  // Requests the owner didn't answer in time expire.
  if (requestsHook) requestsHook(s, now);
  if (queueHook) queueHook(s, now);
}

/** Set by mock/requests.ts (avoids an import cycle with the listing engine). */
let requestsHook: ((s: MockState, now: number) => void) | null = null;
export function setRequestsHook(fn: (s: MockState, now: number) => void) {
  requestsHook = fn;
}

/** Set by mock/queue.ts (avoids an import cycle with the availability engine). */
let queueHook: ((s: MockState, now: number) => void) | null = null;
export function setQueueHook(fn: (s: MockState, now: number) => void) {
  queueHook = fn;
}

export { hashUnit, otherBookedSlots, slotMs } from "@shared/mock/slots";
