/**
 * The demo spaces' own calendar in mock mode: opening hours and the fictional
 * other drivers' bookings. Pure and deterministic, so the browser's mock
 * adapters (frontend/driver/services/mock) and the server's rush line
 * (backend/lib/rush/server.ts) see the same day. Moved here unchanged from
 * the mock engine and store.
 */
import { RULES } from "@shared/driver/config";
import { fromIST, istParts } from "@shared/driver/lib/time";
import { MOCK_LISTINGS, type MockListing } from "./fixtures";

export const slotMs = RULES.slotMinutes * 60_000;
export const SLOTS_PER_DAY = 1440 / RULES.slotMinutes;

export const findListing = (id: string) => MOCK_LISTINGS.find((l) => l.id === id) ?? null;

function hm(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export function isOpen(l: MockListing, slotStart: number) {
  const { weekday, minutesOfDay } = istParts(slotStart);
  return l.hours.some((w) => w.weekday === weekday && minutesOfDay >= hm(w.start) && minutesOfDay + RULES.slotMinutes <= hm(w.end));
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
