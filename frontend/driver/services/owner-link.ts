/**
 * The driver app's side of the owner link (mock mode only; see
 * backend/lib/owner-link and shared/lib/owner-link and docs/owner-link.md).
 *
 * - Pulls the spaces owners list in the owner app, so they show in search,
 *   on their own page and in the booking flow like any other space.
 * - Pushes this browser's bookings on those spaces (plate masked) so the
 *   owner sees them, with reviews, messages and issue reports.
 * - Applies what the owner did (accept, decline, check in, mark departed,
 *   cancel) to the booking here, with the same rule the link uses.
 *
 * Screens refresh themselves when something changes: useAsync listens for
 * LINK_EVENT. In shared mode none of this runs; both apps use Supabase.
 */
import { isMockMode } from "@shared/driver/config";
import type { DriverBookingPush, DriverView, OwnerEvent } from "@shared/lib/owner-link/types";
import { applyOwnerAction } from "@shared/lib/owner-link/transitions";
import { maskPlate } from "@shared/lib/plates";
import { holdExpiry } from "./mock/bookings";
import { MOCK_LISTINGS } from "@shared/mock/fixtures";
import { linkedListing, setLinkedListings } from "@shared/mock/linked";
import { settleFullRefund } from "./mock/requests";
import { unlockCashback } from "./mock/rewards";
import { load, mutate, notify, setSaveHook, type MockBooking, type MockState } from "./mock/store";
import { flushDemoRefunds } from "./payment";

/** Fired on window when the link brought changes; data screens reload quietly. */
export const LINK_EVENT = "parkfee:owner-link";

const DEMO_IDS = new Set(MOCK_LISTINGS.map((l) => l.id));
const POLL_MS = 4000;

/** Set once the link answers 404: it is switched off on this server (see linkEnabled), so stop asking. */
let absent = false;

/** Off in unit tests, on the server, and once the server says the link is off. */
export const ownerLinkEnabled = () =>
  !absent && isMockMode && typeof window !== "undefined" && typeof fetch === "function" && !(typeof process !== "undefined" && (process.env.VITEST || process.env.NODE_ENV === "test"));

let inflight: Promise<boolean> | null = null;
let again = false;
let lastSync = 0;
let synced = false;
let seen = { epoch: "", version: -1 };

function toPush(s: MockState, b: MockBooking, driverName: string): DriverBookingPush {
  const r = s.reviews.find((x) => x.booking_id === b.id);
  return {
    id: b.id, reference: b.reference, listing_id: b.listing_id, driver_name: driverName,
    vehicle: { type: b.vehicle.type, make: b.vehicle.make, model: b.vehicle.model, plate_masked: b.vehicle.registration_number ? maskPlate(b.vehicle.registration_number) : null },
    starts_at: b.starts_at, ends_at: b.ends_at, status: b.status, payment_status: b.payment_status, hold_expires_at: b.hold_expires_at ?? null,
    parking_fee_paise: b.parking_fee_paise, total_paise: b.total_paise, refund_paise: b.refund_paise,
    checked_in_at: b.checked_in_at, checked_out_at: b.checked_out_at, otp: b.otp, qr_payload: b.qr_payload, created_at: b.created_at,
    review: r ? { parking_rating: r.parking_rating, owner_rating: r.owner_rating, comment: r.comment, created_at: r.created_at } : null,
    link_epoch: b.link_epoch ?? null, link_seq: b.link_seq ?? 0,
  };
}

function who(s: MockState) {
  const uid = s.sessionUserId;
  const name = s.accounts.find((a) => a.user.id === uid)?.user.full_name?.trim() || "Driver";
  return { uid, name };
}

const rupees = (paise: number) => `₹${(paise / 100).toFixed(paise % 100 ? 2 : 0)}`;
const refundHow = (b: MockBooking) => (b.payment?.provider === "razorpay" ? "Razorpay test refund, no real money" : "mock, no money moved");

/** The driver-side effects of an owner action, after the shared rule changed the status. */
function afterOwnerAction(s: MockState, b: MockBooking, e: OwnerEvent, now: number) {
  const owner = linkedListing(b.listing_id)?.owner.first_name ?? "The owner";
  const title = linkedListing(b.listing_id)?.title ?? "your space";
  switch (e.action) {
    case "approve":
      if (b.status === "confirmed") {
        // Pay first: the request was paid, so it's booked now.
        notify(s, b.driver_id, { kind: "booking", title: `${owner} accepted. You're booked`, body: `Your parking at ${title} is confirmed. Show your code at the entrance.`, href: `/bookings/${b.id}` });
      } else {
        // A request from before pay-first: pay now to confirm.
        b.hold_expires_at = holdExpiry(now);
        notify(s, b.driver_id, { kind: "booking", title: "Request accepted", body: `${owner} accepted. Pay within 10 minutes to confirm your parking at ${title}.`, href: `/checkout?booking=${b.id}` });
      }
      break;
    case "reject": {
      b.cancelled_by = "owner";
      const back = b.refund_paise ? settleFullRefund(s, b, now) : 0;
      const cash = b.cashback_returned_paise ? ` ${rupees(b.cashback_returned_paise)} went back to your ParkFee cash.` : "";
      notify(s, b.driver_id, {
        kind: "booking", title: `${owner} declined your request`,
        body: b.refund_paise ? `${owner} can't host you at that time. Full refund of ${rupees(back)} (${refundHow(b)}).${cash}` : `${owner} can't host you at that time. Nothing was charged.`,
        href: `/bookings/${b.id}`,
      });
      break;
    }
    case "check_in":
      notify(s, b.driver_id, { kind: "booking", title: `${owner} checked you in`, body: `Parking at ${title} until your departure time.`, href: `/bookings/${b.id}/active` });
      break;
    case "depart":
      unlockCashback(s, b.id, now);
      notify(s, b.driver_id, { kind: "booking", title: "Checked out", body: `${owner} marked you as left. Rate your stay?`, href: `/bookings/${b.id}/check-out` });
      break;
    case "cancel": {
      b.hold_expires_at = null;
      b.cancelled_by = "owner";
      const back = settleFullRefund(s, b, now);
      const reason = e.reason?.split("\n")[0] ?? "not given";
      const refund = b.refund_paise ? ` Full refund of ${rupees(back)} (${refundHow(b)}).` : "";
      notify(s, b.driver_id, { kind: "booking", title: `${owner} cancelled your booking`, body: `Reason: ${reason}.${refund}`, href: `/bookings/${b.id}` });
      break;
    }
  }
}

/** Applies owner actions in order. Returns true when any booking moved on (it then needs sending back). */
function applyEvents(epoch: string, events: OwnerEvent[]) {
  if (!events.length) return false;
  return mutate((s) => {
    let moved = false;
    const now = Date.now();
    for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
      const b = s.bookings.find((x) => x.id === e.booking_id);
      if (!b) continue;
      if (b.link_epoch !== epoch) {
        b.link_epoch = epoch;
        b.link_seq = 0;
      }
      if (e.seq <= (b.link_seq ?? 0)) continue;
      b.link_seq = e.seq;
      moved = true;
      if (applyOwnerAction(b, e.action, e.at)) afterOwnerAction(s, b, e, now);
    }
    return moved;
  });
}

async function run(): Promise<boolean> {
  const s = load();
  const { uid, name } = who(s);
  const bookings = uid ? s.bookings.filter((b) => b.driver_id === uid && !DEMO_IDS.has(b.listing_id)).map((b) => toPush(s, b, name)) : [];
  let view: DriverView;
  try {
    const res = await fetch("/api/owner-link/driver", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ driver: { id: uid ?? "signed-out", name }, bookings }),
      cache: "no-store",
    });
    if (res.status === 404) absent = true;
    if (!res.ok) return false;
    view = (await res.json()) as DriverView;
  } catch {
    return false;
  }
  synced = true;
  let changed = false;
  if (view.epoch !== seen.epoch || view.version !== seen.version) {
    setLinkedListings(view.listings, { persist: true });
    seen = { epoch: view.epoch, version: view.version };
    changed = true;
  }
  if (applyEvents(view.epoch, view.events)) {
    again = true;
    changed = true;
    // A decline or cancellation may have queued a Razorpay test refund.
    void flushDemoRefunds();
  }
  if (changed) window.dispatchEvent(new Event(LINK_EVENT));
  return changed;
}

/** One round trip to the link. Throttled; `force` skips the throttle (after a local change). */
export function syncOwnerLink(opts: { force?: boolean } = {}): Promise<boolean> {
  if (!ownerLinkEnabled()) return Promise.resolve(false);
  if (inflight) {
    if (opts.force) again = true;
    return inflight;
  }
  if (!opts.force && Date.now() - lastSync < 1500) return Promise.resolve(false);
  inflight = run().finally(() => {
    inflight = null;
    lastSync = Date.now();
    if (again) {
      again = false;
      void syncOwnerLink({ force: true });
    }
  });
  return inflight;
}

/**
 * Before a mock service reads listings: the first time, wait (at most 1.5 s)
 * so owner-app spaces are there for the first search; after that the poll
 * keeps them fresh and nothing waits.
 */
export async function linkReady() {
  if (!ownerLinkEnabled() || synced) return;
  await Promise.race([syncOwnerLink({ force: true }), new Promise((r) => setTimeout(r, 1500))]);
}

/** A message or issue report to the owner of an owner-app space. */
export async function sendOwnerNote(bookingId: string, kind: "message" | "issue", text: string, category?: string | null) {
  if (!ownerLinkEnabled()) return false;
  await syncOwnerLink({ force: true });
  const s = load();
  const { uid, name } = who(s);
  if (!uid) return false;
  const res = await fetch("/api/owner-link/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ driver: { id: uid, name }, booking_id: bookingId, kind, text, category: category ?? null }),
  }).catch(() => null);
  return Boolean(res?.ok);
}

let timer: ReturnType<typeof setTimeout> | null = null;
setSaveHook((s) => {
  if (!ownerLinkEnabled() || !s.bookings.some((b) => !DEMO_IDS.has(b.listing_id))) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncOwnerLink({ force: true });
  }, 150);
});

/** Keeps the link fresh while the app is open. Returns a stop function. */
export function startOwnerLink() {
  if (!ownerLinkEnabled()) return () => {};
  void syncOwnerLink({ force: true });
  const id = setInterval(() => { if (document.visibilityState === "visible") void syncOwnerLink(); }, POLL_MS);
  const onVisible = () => { if (document.visibilityState === "visible") void syncOwnerLink({ force: true }); };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearInterval(id);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
