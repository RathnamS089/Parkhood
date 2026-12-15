import "server-only";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFile } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setLinkedListings } from "@shared/mock/linked";
import type { Review } from "@shared/driver/types";
import { toMockListing } from "@shared/lib/owner-link/convert";
import { applyOwnerAction, canApply, OWNER_VEHICLE, ownerPaymentStatus, ownerPayout } from "@shared/lib/owner-link/transitions";
import type {
  DriverBookingPush, DriverNote, DriverPush, DriverView, OwnerAction, OwnerBookingView, OwnerEvent, OwnerListing,
  OwnerNoteView, OwnerProfile, OwnerPublish, OwnerReservation, OwnerView,
} from "@shared/lib/owner-link/types";

/**
 * The owner link's state: one copy per server process, like the rush line
 * (backend/lib/rush/server.ts). It is a mock-mode bridge for running the owner
 * app and the driver app side by side, not a database: on a serverless host
 * each instance would have its own copy. Saved to a JSON file in the temp
 * folder so a dev server restart doesn't lose the demo.
 */
interface StoredOwner { profile: OwnerProfile; reserved: OwnerReservation[]; since: string; hash: string }
interface StoredBooking extends DriverBookingPush { driver_id: string; bay: number; hash: string }
interface StoredNote { id: string; booking_id: string; driver_id: string; from: string; kind: "message" | "issue"; category: string | null; text: string; at: string }
interface LinkState {
  epoch: string;
  version: number;
  seq: number;
  owners: Record<string, StoredOwner>;
  listings: Record<string, OwnerListing>;
  bookings: Record<string, StoredBooking>;
  events: OwnerEvent[];
  notes: StoredNote[];
}

export class LinkError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const BLOCKING = new Set(["pending_approval", "payment_pending", "confirmed", "active"]);
const FILE = process.env.OWNER_LINK_FILE || join(tmpdir(), "parkfee-owner-link.json");
const g = globalThis as unknown as { __parkfeeOwnerLink?: LinkState; __parkfeeOwnerLinkSave?: ReturnType<typeof setTimeout> | null };

const fresh = (): LinkState => ({ epoch: randomUUID().slice(0, 8), version: 1, seq: 0, owners: {}, listings: {}, bookings: {}, events: [], notes: [] });

function state(): LinkState {
  if (g.__parkfeeOwnerLink) return g.__parkfeeOwnerLink;
  let s = fresh();
  if (process.env.OWNER_LINK_FILE !== "off") {
    try {
      const saved = JSON.parse(readFileSync(FILE, "utf8")) as LinkState;
      if (saved?.epoch && saved.listings && saved.bookings) s = { ...fresh(), ...saved };
    } catch {
      // No saved link yet.
    }
  }
  g.__parkfeeOwnerLink = s;
  refreshRegistry(s);
  return s;
}

function changed(s: LinkState) {
  s.version++;
  refreshRegistry(s);
  if (process.env.OWNER_LINK_FILE === "off") return;
  if (g.__parkfeeOwnerLinkSave) clearTimeout(g.__parkfeeOwnerLinkSave);
  g.__parkfeeOwnerLinkSave = setTimeout(() => {
    g.__parkfeeOwnerLinkSave = null;
    writeFile(FILE, JSON.stringify(s), () => {});
  }, 400);
}

/** Tests only: start from nothing. */
export function resetOwnerLink() {
  g.__parkfeeOwnerLink = fresh();
  refreshRegistry(g.__parkfeeOwnerLink);
}

export function linkVersion() {
  const s = state();
  return { epoch: s.epoch, version: s.version };
}

const hashOf = (v: unknown) => {
  const str = JSON.stringify(v);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${str.length}:${(h >>> 0).toString(36)}`;
};

/* ------------------------------ derived views ------------------------------ */

/** The driver's last copy, with owner actions it hasn't applied yet laid on top. */
function withEvents(s: LinkState, b: StoredBooking): StoredBooking {
  const after = b.link_epoch === s.epoch ? b.link_seq : 0;
  const pending = s.events.filter((e) => e.booking_id === b.id && e.seq > after);
  if (!pending.length) return b;
  const out = { ...b };
  for (const e of pending) applyOwnerAction(out, e.action, e.at);
  return out;
}

/** A paid request the owner didn't answer in time (the driver app expires and refunds it on its next sweep). */
const lapsed = (b: Pick<StoredBooking, "status" | "hold_expires_at" | "starts_at">, now: number) =>
  b.status === "pending_approval" && Math.min(b.hold_expires_at ? Date.parse(b.hold_expires_at) : Infinity, Date.parse(b.starts_at)) <= now;

/** What the booking is now: owner actions on top, and a lapsed request shown as expired and refunded. */
function effective(s: LinkState, b: StoredBooking, now = Date.now()): StoredBooking {
  const out = withEvents(s, b);
  if (!lapsed(out, now)) return out;
  const paid = out.payment_status === "captured";
  return { ...out, status: "expired", hold_expires_at: null, ...(paid ? { payment_status: "refunded" as const, refund_paise: out.total_paise } : {}) };
}

function busyFor(s: LinkState, listingId: string, exceptBookingId?: string) {
  const l = s.listings[listingId];
  const owner = l ? s.owners[l.ownerId] : undefined;
  const busy: { id: string; start: string; end: string; bay: number }[] = (owner?.reserved ?? [])
    .filter((r) => r.listingId === listingId)
    .map((r) => ({ id: r.bookingId, start: r.startsAt, end: r.endsAt, bay: r.bay }));
  for (const b of Object.values(s.bookings)) {
    if (b.listing_id !== listingId || b.id === exceptBookingId) continue;
    const e = effective(s, b);
    if (BLOCKING.has(e.status)) busy.push({ id: e.id, start: e.starts_at, end: e.ends_at, bay: e.bay });
  }
  return busy;
}

function reviewsFor(s: LinkState, listingId: string): Omit<Review, "id">[] {
  return Object.values(s.bookings)
    .filter((b) => b.listing_id === listingId && b.review)
    .map((b) => ({
      booking_id: b.id, author_name: b.driver_name.split(/\s+/)[0] || "Driver", parking_rating: b.review!.parking_rating,
      owner_rating: b.review!.owner_rating, comment: b.review!.comment, created_at: b.review!.created_at,
    }))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

function mockListings(s: LinkState) {
  return Object.values(s.listings).flatMap((l) => {
    const owner = s.owners[l.ownerId];
    if (!owner) return [];
    return [toMockListing({
      listing: l, owner: owner.profile, reviews: reviewsFor(s, l.id), ownerSince: owner.since,
      busy: busyFor(s, l.id).map(({ id, start, end }) => ({ id, start, end })),
    })];
  });
}

/** The rush line runs in this process and looks spaces up through the same registry. */
function refreshRegistry(s: LinkState) {
  setLinkedListings(mockListings(s), { keepMissing: false });
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((p) => p[0] ?? "").join("").toUpperCase() || "D";

function cancellationOf(s: LinkState, b: StoredBooking): OwnerBookingView["cancellation"] {
  if (b.status !== "cancelled") return undefined;
  const ev = s.events.filter((e) => e.booking_id === b.id && (e.action === "cancel" || e.action === "reject")).at(-1);
  if (!ev) return { reason: "Cancelled by the driver", details: "" };
  const [reason, ...rest] = (ev.reason ?? "").split("\n");
  return { reason: reason || "Cancelled by you", details: rest.join("\n") };
}

function toOwnerBooking(s: LinkState, stored: StoredBooking): OwnerBookingView {
  const b = effective(s, stored);
  const cancellation = cancellationOf(s, b);
  return {
    id: b.id, listingId: b.listing_id, reference: b.reference,
    customer: { name: b.driver_name, initials: initials(b.driver_name) },
    vehicle: { type: OWNER_VEHICLE[b.vehicle.type] ?? "Sedan", model: [b.vehicle.make, b.vehicle.model].filter(Boolean).join(" ") || "Vehicle", plate_masked: b.vehicle.plate_masked },
    startsAt: b.starts_at, endsAt: b.ends_at, status: b.status, paymentStatus: ownerPaymentStatus(b.payment_status),
    expectedPaise: ownerPayout(b.parking_fee_paise), bay: b.bay,
    answerBy: b.status === "pending_approval" ? (b.hold_expires_at ?? b.starts_at) : null,
    refundPaise: b.refund_paise,
    ...(cancellation ? { cancellation } : {}),
    linked: true, parkingFeePaise: b.parking_fee_paise, checkedInAt: b.checked_in_at, checkedOutAt: b.checked_out_at, createdAt: b.created_at,
    review: b.review ? { parkingRating: b.review.parking_rating, ownerRating: b.review.owner_rating, comment: b.review.comment, at: b.review.created_at } : null,
  };
}

/* --------------------------------- owner side -------------------------------- */

export function ownerView(ownerId: string): OwnerView {
  const s = state();
  const mine = new Set(Object.values(s.listings).filter((l) => l.ownerId === ownerId).map((l) => l.id));
  const bookings = Object.values(s.bookings).filter((b) => mine.has(b.listing_id));
  const refs = new Map(bookings.map((b) => [b.id, b]));
  const notes: OwnerNoteView[] = s.notes.flatMap((n) => {
    const b = refs.get(n.booking_id);
    return b ? [{ id: n.id, bookingId: n.booking_id, listingId: b.listing_id, reference: b.reference, from: n.from, kind: n.kind, category: n.category, text: n.text, at: n.at }] : [];
  });
  return {
    epoch: s.epoch, version: s.version,
    bookings: bookings.map((b) => toOwnerBooking(s, b)).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
    notes: notes.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    listings: [...mine].map((id) => ({ id, visibleToDrivers: s.listings[id].status === "live" && s.listings[id].verification === "approved" })),
  };
}

/** The host workspace sends its spaces (all but drafts) and the bays its own bookings hold. */
export function publishOwner(p: OwnerPublish): OwnerView {
  const s = state();
  const ownerId = p.owner.id;
  const now = new Date().toISOString();
  const listings = p.listings.filter((l) => l.ownerId === ownerId && l.status !== "draft").slice(0, 25);
  for (const l of listings) {
    const other = s.listings[l.id];
    if (other && other.ownerId !== ownerId) throw new LinkError(409, "Another owner already published a space with this id.");
  }
  const hash = hashOf([p.owner, listings, p.reserved]);
  if (s.owners[ownerId]?.hash === hash) return ownerView(ownerId);
  const keep = new Set(listings.map((l) => l.id));
  for (const [id, l] of Object.entries(s.listings)) {
    if (l.ownerId !== ownerId || keep.has(id)) continue;
    // Gone from the host workspace: drop it, unless a driver booked it (then keep it, archived, so the booking still opens).
    if (Object.values(s.bookings).some((b) => b.listing_id === id)) s.listings[id] = { ...l, status: "archived" };
    else delete s.listings[id];
  }
  for (const l of listings) s.listings[l.id] = l;
  s.owners[ownerId] = {
    profile: p.owner, since: s.owners[ownerId]?.since ?? now, hash,
    reserved: p.reserved.filter((r) => keep.has(r.listingId)).slice(0, 500),
  };
  changed(s);
  return ownerView(ownerId);
}

const CHECK_IN_OPENS_MS = 30 * 60_000, NO_SHOW_MS = 10 * 60_000;

export function ownerAction(
  bookingId: string,
  input: { owner_id: string; action: OwnerAction; credential?: { method: "otp"; otp: string } | { method: "qr"; qr_payload: string }; reason?: string; details?: string },
  now = Date.now(),
): OwnerBookingView {
  const s = state();
  const stored = s.bookings[bookingId];
  const listing = stored ? s.listings[stored.listing_id] : undefined;
  if (!stored || !listing || listing.ownerId !== input.owner_id) throw new LinkError(404, "This booking could not be found.");
  const answering = input.action === "approve" || input.action === "reject";
  if (answering && lapsed(withEvents(s, stored), now)) throw new LinkError(409, "This request ran out before you answered, so the driver got a full refund.");
  const b = effective(s, stored, now);
  if (!canApply(b, input.action)) throw new LinkError(409, "This action is unavailable for the current booking status.");
  if (input.action === "check_in") {
    const starts = Date.parse(b.starts_at);
    if (now < starts - CHECK_IN_OPENS_MS || now >= Math.min(Date.parse(b.ends_at), starts + NO_SHOW_MS)) throw new LinkError(409, "Check-in is closed for this booking.");
    const c = input.credential;
    const ok = c?.method === "otp" ? c.otp.trim() === b.otp : c?.method === "qr" ? c.qr_payload.trim() === b.qr_payload : false;
    if (!ok) throw new LinkError(422, "That code doesn't match this booking. Ask the driver to show the code on their booking.");
  }
  let reason: string | null = null;
  if (input.action === "cancel") {
    if (!input.reason?.trim()) throw new LinkError(422, "Choose a cancellation reason.");
    reason = [input.reason.trim(), input.details?.trim()].filter(Boolean).join("\n").slice(0, 600);
  }
  if (input.action === "reject") reason = "Owner declined the booking request";
  s.events.push({ seq: ++s.seq, booking_id: bookingId, action: input.action, reason, at: new Date(now).toISOString() });
  changed(s);
  return toOwnerBooking(s, stored);
}

/* -------------------------------- driver side -------------------------------- */

function firstFreeBay(s: LinkState, b: DriverBookingPush) {
  const capacity = Math.max(1, Math.round(s.listings[b.listing_id]?.capacity ?? 1));
  const start = Date.parse(b.starts_at), end = Date.parse(b.ends_at);
  const used = new Set(busyFor(s, b.listing_id, b.id).filter((x) => Date.parse(x.start) < end && Date.parse(x.end) > start).map((x) => x.bay));
  for (let bay = 1; bay <= capacity; bay++) if (!used.has(bay)) return bay;
  return 1;
}

/** The driver app sends its bookings on host spaces and gets the spaces and the owner's actions back. */
export function driverSync(p: DriverPush): DriverView {
  const s = state();
  let dirty = false;
  for (const raw of p.bookings.slice(0, 200)) {
    if (!s.listings[raw.listing_id]) continue;
    const prev = s.bookings[raw.id];
    if (prev && prev.driver_id !== p.driver.id) continue;
    // Never keep a full plate: the driver app masks it, and anything that still looks unmasked is dropped.
    const plate = raw.vehicle.plate_masked && /^(?:[A-Z]{2} )?•••• [A-Z0-9]{1,4}$/.test(raw.vehicle.plate_masked) ? raw.vehicle.plate_masked : null;
    const b = { ...raw, vehicle: { ...raw.vehicle, plate_masked: plate }, driver_name: raw.driver_name.slice(0, 80) || "Driver" };
    const hash = hashOf(b);
    if (prev?.hash === hash) continue;
    s.bookings[b.id] = { ...b, driver_id: p.driver.id, bay: prev?.bay ?? 0, hash };
    if (!prev || prev.starts_at !== b.starts_at || prev.ends_at !== b.ends_at) s.bookings[b.id].bay = firstFreeBay(s, b);
    dirty = true;
  }
  if (dirty) changed(s);
  const ids = new Set(p.bookings.map((b) => b.id));
  const events = s.events.filter((e) => {
    if (!ids.has(e.booking_id)) return false;
    const b = s.bookings[e.booking_id];
    return !b || b.link_epoch !== s.epoch || e.seq > b.link_seq;
  });
  return { epoch: s.epoch, version: s.version, listings: mockListings(s), events };
}

export function driverNote(n: DriverNote): { id: string } {
  const s = state();
  const b = s.bookings[n.booking_id];
  if (!b || b.driver_id !== n.driver.id) throw new LinkError(404, "Booking not found.");
  const text = n.text.trim().slice(0, 1000);
  if (!text) throw new LinkError(422, "Write a message first.");
  const id = randomUUID();
  s.notes.push({ id, booking_id: b.id, driver_id: n.driver.id, from: n.driver.name.slice(0, 80) || "Driver", kind: n.kind, category: n.category ?? null, text, at: new Date().toISOString() });
  if (s.notes.length > 500) s.notes.splice(0, s.notes.length - 500);
  changed(s);
  return { id };
}
