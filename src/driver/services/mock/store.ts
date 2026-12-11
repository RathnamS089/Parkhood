/**
 * In-browser MOCK backend state (NEXT_PUBLIC_APP_MODE=mock). Persists to
 * localStorage so refreshes keep bookings, and applies the same rules the
 * shared backend will enforce (overlaps, check-in window, holds), so the UI
 * can be built and tested end to end without a server. Not a database.
 */
import { RULES } from "@/driver/config";
import { addDays, fromIST, istParts } from "@/driver/lib/time";
import type { BookingPayment, BookingStatus, DriverDetails, DriverDetailsPublic, IssueReport, Notification, NotificationPrefs, PaymentStatus, PriceLine, Review, User, Vehicle, WaitlistStatus } from "@/driver/types";
import { cashbackFor, expiryFrom, REWARDS } from "@/driver/lib/rewards";
import { readJSON, writeJSON } from "../storage";
import type { AuditEntry, AdminBooking, DisputeStatus, ListingSubmission } from "@/admin/types";
import { MOCK_ADMIN, MOCK_LISTINGS, MOCK_USER } from "./fixtures";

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
  payment_status: PaymentStatus;
  hold_expires_at: string | null;
  parking_fee_paise: number;
  platform_fee_paise: number;
  tax_paise: number;
  total_paise: number;
  additional_charges: PriceLine[];
  refund_paise: number;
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
  /** How it was paid (mock sheet or Razorpay test mode). */
  payment?: BookingPayment | null;
  /** ParkFee cash used, and the part of a refund that went back as ParkFee cash. */
  cashback_used_paise?: number;
  cashback_returned_paise?: number;
  /** The rush server's hold behind this booking's payment hold (instant-book spaces). */
  rush_hold_id?: string | null;
  /** Owner-app spaces: the last owner action applied from the owner link, and the link run it came from. */
  link_epoch?: string | null;
  link_seq?: number;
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

/** A cashback entry: a booking's scratch card, the welcome gift, or cash given back after a cancellation. */
export interface MockCashback {
  id: string;
  user_id: string;
  source: "booking" | "welcome" | "return";
  booking_id: string | null;
  amount_paise: number;
  /** Spent or held at checkout. */
  used_paise: number;
  scratched_at: string | null;
  status: "pending" | "available" | "expired" | "void";
  created_at: string;
  unlocked_at: string | null;
  expires_at: string | null;
}

/** ParkFee cash taken at checkout: held while the driver pays, used once it's paid, released if not. */
export interface MockCashSpend {
  id: string;
  user_id: string;
  booking_id: string;
  amount_paise: number;
  state: "held" | "used" | "released";
  allocations: { cashback_id: string; paise: number }[];
  created_at: string;
  used_at: string | null;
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
  issues: (IssueReport & { id: string; created_at: string })[];
  orders: { id: string; booking_id: string; amount_paise: number; purpose: "booking" | "extension"; extension_ends_at?: string; status: "created" | "paid" | "failed"; provider?: "mock" | "razorpay"; cashback_paise?: number }[];
  /** Driver licence + ID (last 4 only), per user. */
  driverDetails: Record<string, DriverDetails>;
  waitlist: MockWaitlist[];
  /** Fictional other drivers' slots that were released ("listingId:slotStartMs"). */
  released: string[];
  cashback: MockCashback[];
  cashSpends: MockCashSpend[];
  /** Admin space (mock): seeded on the first admin visit. */
  admin?: MockAdminState;
}

/**
 * MOCK admin data. Submissions, other drivers' bookings (ledger) and payouts
 * are invented platform history; disputes are the driver's own issue reports
 * plus a few invented ones; decisions and suspensions are what the admin did.
 */
export interface MockAdminState {
  seeded_at: string;
  submissions: ListingSubmission[];
  /** Invented bookings by other drivers, so the money pages have history. */
  ledger: AdminBooking[];
  /** Admin decisions on issue reports (by issue id). */
  disputes: Record<string, { status: DisputeStatus; resolution: string | null; refund_paise: number | null; resolved_at: string | null }>;
  /** Issue reports on ledger bookings (invented drivers). */
  issues: (IssueReport & { id: string; created_at: string; raised_by: string })[];
  suspensions: Record<string, { reason: string; at: string; by: string }>;
  payouts: { id: string; host_id: string; amount_paise: number; at: string }[];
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
    starts_at: pastStart, ends_at: pastEnd, status: "completed", payment_status: "captured", hold_expires_at: null,
    parking_fee_paise: 12000, platform_fee_paise: 1200, tax_paise: 216, total_paise: 13416, additional_charges: [], refund_paise: 0,
    checked_in_at: pastStart, checked_out_at: new Date(Date.parse(pastEnd) - 20 * 60_000).toISOString(), extensions: [],
    otp: "482913", qr_payload: "parkfee:demo:PF-DEMO11", reviewed: false, created_at: new Date(Date.parse(pastStart) - 86_400_000).toISOString(),
  };
  const cancelledDate = addDays(istParts(now).date, -6);
  const cancelled: MockBooking = {
    ...completed, id: "9a3e7f10-5b2c-4d8e-8f1a-000000000002", reference: "PF-DEMO22", listing_id: MOCK_LISTINGS[2].id,
    starts_at: fromIST(cancelledDate, "18:00").toISOString(), ends_at: fromIST(cancelledDate, "20:00").toISOString(),
    status: "cancelled", payment_status: "refunded", refund_paise: 15576, parking_fee_paise: 12000, platform_fee_paise: 1200, tax_paise: 216, total_paise: 13416,
    checked_in_at: null, checked_out_at: null, qr_payload: "parkfee:demo:PF-DEMO22",
  };
  cancelled.refund_paise = cancelled.total_paise;
  const state: MockState = {
    version: 1,
    accounts: [{ user: { ...MOCK_USER, avatar_url: null, onboarded_at: created, created_at: created, roles: ["driver"] }, password: "ParkFee2026" }, adminAccount(created)],
    sessionUserId: null,
    vehicles: [demoVehicle],
    bookings: [completed, cancelled],
    saved: [{ user_id: MOCK_USER.id, listing_id: MOCK_LISTINGS[1].id }],
    notifications: [
      { id: uuid(), user_id: MOCK_USER.id, kind: "system", title: "Welcome to ParkFee", body: "This is mock mode: bookings and payments here are simulated.", href: null, read_at: null, created_at: created },
      { id: uuid(), user_id: MOCK_USER.id, kind: "booking", title: "How was your parking?", body: "Rate your stay at Gated driveway near JP Nagar Metro.", href: `/bookings/${completed.id}/check-out`, read_at: null, created_at: pastEnd },
    ],
    prefs: {},
    reviews: [],
    issues: [],
    orders: [],
    driverDetails: {
      [MOCK_USER.id]: { licence_number: "KA0520180012345", id_type: "aadhaar", id_last4: "0123", updated_at: created },
    },
    waitlist: [],
    released: [],
    cashback: [],
    cashSpends: [],
  };
  state.cashback = seedCashback(state, now);
  return state;
}

/**
 * Demo rewards: the completed demo booking's cashback (already scratched and
 * usable) and a welcome scratch card waiting to be opened.
 */
function seedCashback(s: MockState, now: number): MockCashback[] {
  const out: MockCashback[] = [];
  const done = s.bookings.find((b) => b.reference === "PF-DEMO11" && b.status === "completed");
  if (!done) return out;
  const uid = done.driver_id;
  const unlocked = Date.parse(done.checked_out_at ?? done.ends_at);
  out.push({
    id: "c45b1d2e-0f3a-4b6c-8d7e-000000000001", user_id: uid, source: "booking", booking_id: done.id,
    amount_paise: cashbackFor(done.id, done.parking_fee_paise), used_paise: 0, scratched_at: new Date(Date.parse(done.created_at) + 60_000).toISOString(),
    status: "available", created_at: done.created_at, unlocked_at: new Date(unlocked).toISOString(), expires_at: expiryFrom(unlocked),
  });
  const created = s.accounts.find((a) => a.user.id === uid)?.user.created_at ?? new Date(now).toISOString();
  out.push({
    id: "c45b1d2e-0f3a-4b6c-8d7e-000000000002", user_id: uid, source: "welcome", booking_id: null,
    amount_paise: REWARDS.welcomePaise, used_paise: 0, scratched_at: null,
    status: "available", created_at: created, unlocked_at: created, expires_at: expiryFrom(now),
  });
  return out;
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
  // Older stores (before rewards) get the demo cashback too.
  cache.cashSpends ??= [];
  cache.cashback ??= seedCashback(cache, Date.now());
  // Older stores (before the admin space) get the ops account.
  if (!cache.accounts.some((a) => a.user.id === MOCK_ADMIN.id)) cache.accounts.push(adminAccount(new Date(Date.now() - 30 * 86_400_000).toISOString()));
  return cache;
}

export function save(s: MockState) {
  cache = s;
  writeJSON(STORE_KEY, s);
  saveHook?.(s);
}

/** Set by ../owner-link.ts: bookings on owner-app spaces are sent to the owner after every change. */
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

export function notify(s: MockState, userId: string, n: { kind: "booking" | "payment" | "reminder" | "system"; title: string; body: string; href: string | null }) {
  s.notifications.unshift({ id: uuid(), user_id: userId, read_at: null, created_at: new Date().toISOString(), ...n });
}

/**
 * Time moves on between visits: expire stale holds, mark no-shows and hand
 * released time to the waiting queue, like the backend's sweeps.
 */
export function sweep(s: MockState, now = Date.now()) {
  for (const b of s.bookings) {
    if (b.status === "payment_pending" && b.hold_expires_at && Date.parse(b.hold_expires_at) < now) {
      b.status = "expired";
      b.payment_status = b.payment_status === "pending" ? "failed" : b.payment_status;
    }
    if (b.status === "pending_approval" && Date.parse(b.starts_at) < now) b.status = "expired";
    // No-show: not checked in 10 minutes after the start. The slot is released.
    if (b.status === "confirmed" && now >= Date.parse(b.starts_at) + RULES.noShowGraceMinutes * 60_000) {
      b.status = "no_show";
      const refund = Math.round((b.parking_fee_paise * RULES.noShowRefundPercent) / 100);
      b.refund_paise = refund;
      if (refund > 0) b.payment_status = "partially_refunded";
      notify(s, b.driver_id, {
        kind: "booking", title: "Booking cancelled: no-show",
        body: `You didn't check in within ${RULES.noShowGraceMinutes} minutes of your start time, so the slot went to the next driver.${refund ? "" : " No refund for no-shows."}`,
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
  if (queueHook) queueHook(s, now);
  if (rewardsHook) rewardsHook(s, now);
}

/** Set by mock/rewards.ts: voids, unlocks and expires cashback as bookings move on. */
let rewardsHook: ((s: MockState, now: number) => void) | null = null;
export function setRewardsHook(fn: (s: MockState, now: number) => void) {
  rewardsHook = fn;
}

/** Set by mock/queue.ts (avoids an import cycle with the availability engine). */
let queueHook: ((s: MockState, now: number) => void) | null = null;
export function setQueueHook(fn: (s: MockState, now: number) => void) {
  queueHook = fn;
}

/** Deterministic pseudo-random [0,1) from a string. */
export function hashUnit(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

/**
 * Fictional other drivers' bookings for a listing on a date, as slot indices.
 * Stable per listing+date so the timeline doesn't jump between visits.
 */
export function otherBookedSlots(listingId: string, date: string, openSlots: number[], busyness: number) {
  const taken = new Set<number>();
  if (!openSlots.length) return taken;
  let i = 0;
  while (i < openSlots.length) {
    const r = hashUnit(`${listingId}:${date}:${i}`);
    if (r < busyness / 3) {
      const len = 2 + Math.floor(hashUnit(`${listingId}:${date}:${i}:len`) * 5); // 1 – 3 h
      for (let k = 0; k < len && i + k < openSlots.length; k++) taken.add(openSlots[i + k]);
      i += len + 2;
    } else i++;
  }
  return taken;
}

export const slotMs = RULES.slotMinutes * 60_000;
