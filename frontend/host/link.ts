/**
 * Owner link, host side (mock mode only). Mock data lives in each browser, so
 * a host and a driver on different devices (or accounts) would never see each
 * other's bookings. The link fixes that through this app's /api/owner-link
 * routes (backend/lib/owner-link), on the same origin:
 *
 * - Publishes this host's spaces (everything but drafts) with their photos,
 *   prices, hours, blocked dates and rules, plus the bays the host's own
 *   sample bookings hold. Drivers see live, approved spaces in search.
 * - Pulls drivers' bookings on those spaces, with reviews, messages and
 *   issue reports, into the workspace (marked `linked`), and turns changes
 *   into notifications and ledger entries. On a request-to-book space the
 *   driver pays first, so a request arrives paid with an answer-by time.
 * - Sends the host's actions on those bookings back (approve, decline,
 *   check in with the driver's code, confirm departure, cancel).
 *
 * The driver side is frontend/driver/services/owner-link.ts. The server keeps
 * the link off in production builds unless OWNER_LINK=on; the routes then
 * answer 404 and the workspace works on its own. In shared mode nothing here
 * runs: both sides use Supabase. Wire format: docs/owner-link.md.
 */
import {
  displayPlate, formatTime, ledgerFor, money, refreshLedger, reserved,
  type Booking, type BookingAction, type LinkNote, type Listing, type Notice, type Photo, type Workspace,
} from "@shared/owner/domain";

type LinkedBooking = Booking & { linked: true };
interface OwnerView {
  epoch: string;
  version: number;
  bookings: LinkedBooking[];
  notes: LinkNote[];
  listings: { id: string; visibleToDrivers: boolean }[];
}

/** The link server answered 404: it is off on this server (see linkEnabled), so stop asking. */
let absent = false;
export const linkAbsent = () => absent;

/** Thrown when the link is switched off on this server. */
export class LinkOff extends Error {
  constructor() { super("The owner link is off on this server."); }
}

async function call<T>(path: string, init?: { method?: "GET" | "POST"; body?: unknown; signal?: AbortSignal }): Promise<T> {
  if (absent) throw new LinkOff();
  const response = await fetch("/api/owner-link" + path, {
    method: init?.method ?? (init?.body === undefined ? "GET" : "POST"),
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: init?.signal ?? AbortSignal.timeout(8000),
  });
  const data = await response.json().catch(() => null);
  // A switched-off link answers 404 with no body; a missing booking says so in `message`.
  if (response.status === 404 && !data) { absent = true; throw new LinkOff(); }
  if (!response.ok) throw new Error(data?.message ?? "The owner link could not complete this request.");
  return data as T;
}

/* ------------------------------- publishing ------------------------------- */

const fnv = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return text.length + ":" + (h >>> 0).toString(36);
};

/** What drivers need from the workspace. Photo URLs are filled in by `photoUrl` (data: or absolute URLs, so other browsers can show them). */
export function publishShape(state: Workspace) {
  const listings = state.listings.filter(listing => listing.status !== "draft" && listing.ownerId === state.owner.id);
  const own = state.bookings.filter(booking => !booking.linked && reserved(booking) && listings.some(listing => listing.id === booking.listingId));
  return {
    owner: { id: state.owner.id, name: state.owner.name, bio: state.owner.bio, verification: state.owner.verification },
    listings,
    reserved: own.map(booking => ({ bookingId: booking.id, listingId: booking.listingId, bay: booking.bay, startsAt: booking.startsAt, endsAt: booking.endsAt })),
  };
}

let published: { key: string; epoch: string | null } = { key: "", epoch: null };

/** Tests only. */
export function forgetPublished() { published = { key: "", epoch: null }; }

/**
 * One round trip: publish when the spaces changed since the last publish (or
 * the link restarted), otherwise just read. Returns the drivers' side.
 */
export async function exchange(state: Workspace, photoUrl: (photo: Photo) => Promise<string>): Promise<OwnerView> {
  const shape = publishShape(state);
  const key = fnv(JSON.stringify(shape));
  const epoch = state.link?.epoch ?? null;
  if (published.key === key && published.epoch && published.epoch === epoch) {
    const view = await call<OwnerView>("/owner?owner_id=" + encodeURIComponent(state.owner.id));
    if (view.epoch === published.epoch) return view;
  }
  const listings: Listing[] = await Promise.all(shape.listings.map(async listing => ({
    ...listing,
    photos: (await Promise.all(listing.photos.map(async photo => ({ id: photo.id, category: photo.category, url: await photoUrl(photo).catch(() => "") }))))
      .filter(photo => photo.url),
  })));
  const view = await call<OwnerView>("/owner", { body: { ...shape, listings } });
  published = { key, epoch: view.epoch };
  return view;
}

export async function linkVersion() {
  return call<{ epoch: string; version: number }>("/version", { signal: AbortSignal.timeout(4000) });
}

export async function linkAction(ownerId: string, bookingId: string, action: BookingAction, input: { credential?: unknown; reason?: string; details?: string }) {
  if (action === "approve_extension" || action === "reject_extension") throw new Error("Drivers extend from their booking and pay as they do, so there is nothing to approve.");
  return call<LinkedBooking>("/bookings/" + encodeURIComponent(bookingId) + "/actions", { body: { owner_id: ownerId, action, ...input } });
}

/* --------------------------------- merging -------------------------------- */

function notice(kind: Notice["kind"], title: string, description: string, at: string, href: string): Notice {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
  return { id, kind, title, description, at, read: false, href };
}

/** A notification for what changed on a driver's booking since the workspace last saw it. */
export function changeNotice(before: Booking | undefined, after: LinkedBooking, title: string, at: string, opts: { request?: boolean } = {}): Notice | null {
  const href = "/host/bookings/" + after.id;
  const who = after.customer.name;
  const when = formatTime(after.startsAt);
  const request = () => notice("approval", "New paid booking request",
    `${who} paid for ${title} from ${when}. Accept by ${formatTime(after.answerBy ?? after.startsAt)} or they're refunded in full · ${money(after.expectedPaise)} to you.`, at, href);
  if (!before) {
    if (after.status === "pending_approval") return request();
    // A request space: the driver is still paying, and the request arrives once they have.
    if (after.status === "payment_pending" && opts.request) return null;
    if (after.status === "payment_pending" || after.status === "confirmed") return notice("new_booking", "New booking", `${who} booked ${title} from ${when} · ${money(after.expectedPaise)} to you.`, at, href);
    if (after.status === "active") return notice("arrival", who + " has arrived", `${after.vehicle.model} · ${displayPlate(after.vehicle.plate_masked)} · Bay ${after.bay}`, at, href);
    return null;
  }
  if (before.status !== after.status) {
    if (before.status === "pending_approval") {
      switch (after.status) {
        case "confirmed": return notice("payment", "Request accepted", `${after.reference} is booked. ${money(after.expectedPaise)} comes to you after the stay.`, at, href);
        case "expired": return notice("cancellation", "Request " + after.reference + " expired", `It wasn't answered in time, so ${who} was refunded in full. The bay is free again.`, at, href);
        case "cancelled": return after.cancellation?.reason === "Owner declined the booking request"
          ? notice("cancellation", "Request declined", `${who} is being refunded in full. The bay is free again.`, at, href)
          : notice("cancellation", "Request withdrawn", `${who} withdrew ${after.reference} and was refunded in full.`, at, href);
        default: break;
      }
    }
    switch (after.status) {
      case "pending_approval": return request();
      case "confirmed": return before.status === "payment_pending" ? notice("payment", "Booking paid", `${who} paid for ${after.reference}. Bay ${after.bay} is held from ${when}.`, at, href) : null;
      case "payment_pending": return notice("approval", "Request accepted", `${after.reference} is waiting for ${who} to pay.`, at, href);
      case "active": return notice("arrival", who + " has arrived", `${after.vehicle.model} · ${displayPlate(after.vehicle.plate_masked)} · Bay ${after.bay}`, at, href);
      case "completed": return notice("ending", who + " has left", `${after.reference} is complete. ${money(after.expectedPaise)} is on its way to your balance.`, at, href);
      case "cancelled": return notice("cancellation", "Booking " + after.reference + " cancelled", `${who} · ${after.cancellation?.reason ?? "Cancelled"}`, at, href);
      case "no_show": return notice("cancellation", who + " didn't arrive", `${after.reference} was marked as a no-show. The bay is free again.`, at, href);
      case "expired": return notice("cancellation", "Booking " + after.reference + " expired", `${who} didn't finish booking in time. The bay is free again.`, at, href);
      default: return null;
    }
  }
  if (Date.parse(after.endsAt) > Date.parse(before.endsAt)) return notice("extension", who + " extended their stay", `${after.reference} now ends at ${formatTime(after.endsAt)}.`, at, href);
  if (after.review && !before.review) {
    const stars = "★".repeat(after.review.parkingRating) + "☆".repeat(5 - after.review.parkingRating);
    return notice("review", "New review for " + title, `${stars} from ${who}${after.review.comment ? ": “" + after.review.comment + "”" : ""}`, after.review.at, href);
  }
  return null;
}

/**
 * Lays the link's view over the workspace. With `only`, just those bookings
 * are replaced (after an action); otherwise all linked bookings are.
 */
export function mergeView(state: Workspace, view: Pick<OwnerView, "bookings"> & Partial<OwnerView>, opts: { only?: boolean; now?: string } = {}) {
  const at = opts.now ?? new Date().toISOString();
  const previous = new Map(state.bookings.filter(booking => booking.linked).map(booking => [booking.id, booking]));
  const titles = new Map(state.listings.map(listing => [listing.id, listing.title || "your space"]));
  const requests = new Set(state.listings.filter(listing => !listing.autoApprove).map(listing => listing.id));
  const incoming = new Map(view.bookings.map(booking => [booking.id, booking]));
  const fresh: Notice[] = [];
  for (const booking of view.bookings) {
    const change = changeNotice(previous.get(booking.id), booking, titles.get(booking.listingId) ?? "your space", at, { request: requests.has(booking.listingId) });
    if (change) fresh.push(change);
    // The ledger follows the booking: an entry once it's confirmed, less any refund.
    const entry = ledgerFor(state.entries, booking, Date.parse(at));
    if (entry && !state.entries.includes(entry)) state.entries.unshift(entry);
  }
  state.bookings = opts.only
    ? state.bookings.map(booking => incoming.get(booking.id) ?? booking)
    : [...state.bookings.filter(booking => !booking.linked), ...view.bookings];
  if (view.notes) {
    const seen = new Set((state.link?.notes ?? []).map(note => note.id));
    for (const note of view.notes) {
      if (seen.has(note.id)) continue;
      fresh.push(notice("message", note.kind === "issue" ? "Issue reported by " + note.from : "Message from " + note.from,
        `${note.reference} · ${note.text.length > 140 ? note.text.slice(0, 139) + "…" : note.text}`, note.at, "/host/bookings/" + note.bookingId));
    }
  }
  state.notifications.unshift(...fresh.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)));
  refreshLedger(state, Date.parse(at));
  if (!opts.only) {
    state.link = {
      state: "connected", checkedAt: at, epoch: view.epoch ?? null, version: view.version ?? null, notes: view.notes ?? state.link?.notes ?? [],
      visible: Object.fromEntries((view.listings ?? []).map(item => [item.id, item.visibleToDrivers])),
    };
  }
  return state;
}

export function markOffline(state: Workspace, at = new Date().toISOString()) {
  state.link = { state: "offline", checkedAt: at, epoch: state.link?.epoch ?? null, version: state.link?.version ?? null, notes: state.link?.notes ?? [], visible: state.link?.visible ?? {} };
  return state;
}
