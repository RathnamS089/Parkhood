/**
 * The demo spaces' own calendar in mock mode: opening hours and the fictional
 * other drivers' bookings. Pure and deterministic, so the browser's mock
 * adapters (frontend/driver/services/mock) and the server's rush line
 * (backend/lib/rush/server.ts) see the same day. Moved here from the mock
 * engine and store; spaces listed in the owner app come from ./linked.
 */
import { RULES } from "@shared/driver/config";
import { fromIST, istParts } from "@shared/driver/lib/time";
import { MOCK_LISTINGS, type MockListing } from "./fixtures";
import { linkedListing, linkedListings } from "./linked";

export const slotMs = RULES.slotMinutes * 60_000;
export const SLOTS_PER_DAY = 1440 / RULES.slotMinutes;

/** Booking statuses that hold a slot. */
export const BLOCKING = new Set(["pending_approval", "payment_pending", "confirmed", "active"]);

/** A demo listing, or a space listed in the owner app (see ./linked). */
export const findListing = (id: string) => MOCK_LISTINGS.find((l) => l.id === id) ?? linkedListing(id);

/** Everything drivers can search: the demo listings plus owner-app spaces that are live and approved. */
export const searchableListings = () => [...MOCK_LISTINGS, ...linkedListings().filter((l) => l.linked?.bookable)];

function hm(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export function isOpen(l: MockListing, slotStart: number) {
  const { weekday, minutesOfDay } = istParts(slotStart);
  const open = l.hours.some((w) => w.weekday === weekday && minutesOfDay >= hm(w.start) && minutesOfDay + RULES.slotMinutes <= hm(w.end));
  if (!open || !l.linked) return open;
  // Owner-app spaces: the owner's blocked dates close the slot too.
  return !l.linked.blocks.some((b) => Date.parse(b.start) < slotStart + slotMs && Date.parse(b.end) > slotStart);
}

interface SlotBooking { id: string; listing_id: string; status: string; starts_at: string; ends_at: string }

/**
 * Owner-app spaces can have several bays: a slot is booked once every bay is
 * taken, counting this browser's bookings and everyone else's (busy, from the link).
 */
export function linkedTaken(l: MockListing, slotStart: number, bookings: readonly SlotBooking[] | null, ignoreBookingId?: string) {
  const x = l.linked!;
  const slotEnd = slotStart + slotMs, buffer = l.buffer_minutes * 60_000;
  const overlaps = (start: string, end: string) => Date.parse(start) < slotEnd && Date.parse(end) + buffer > slotStart;
  const mine = new Set<string>();
  let taken = 0;
  for (const b of bookings ?? []) {
    if (b.listing_id !== l.id) continue;
    mine.add(b.id);
    if (b.id !== ignoreBookingId && BLOCKING.has(b.status) && overlaps(b.starts_at, b.ends_at)) taken++;
  }
  for (const b of x.busy) if (!mine.has(b.id) && b.id !== ignoreBookingId && overlaps(b.start, b.end)) taken++;
  return taken >= Math.max(1, x.capacity);
}

const otherCache = new Map<string, Set<number>>();
export function othersFor(l: MockListing, date: string) {
  const key = `${l.id}:${date}`;
  let set = otherCache.get(key);
  if (!set) {
    const dayStart = fromIST(date).getTime();
    const open: number[] = [];
    for (let i = 0; i < SLOTS_PER_DAY; i++) if (isOpen(l, dayStart + i * slotMs)) open.push(i);
    set = otherBookedSlots(l.id, date, open, l.busyness);
    otherCache.set(key, set);
  }
  return set;
}

/**
 * The space's own view of a slot, ignoring time and this browser's bookings:
 * closed hours and the fictional other drivers' bookings. The rush server
 * uses it so its simulated drivers and holds see the same day as the app.
 */
export function baseSlotState(l: MockListing, slotStart: number): "closed" | "booked" | "free" {
  if (!isOpen(l, slotStart)) return "closed";
  if (l.linked) return linkedTaken(l, slotStart, null) ? "booked" : "free";
  const { date } = istParts(slotStart);
  const idx = Math.round((slotStart - fromIST(date).getTime()) / slotMs);
  return othersFor(l, date).has(idx) ? "booked" : "free";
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
