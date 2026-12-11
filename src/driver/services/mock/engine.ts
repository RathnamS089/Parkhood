/** MOCK availability + listing projection, mirroring the shared backend's rules. */
import { RULES } from "@/driver/config";
import { POLICIES } from "@/driver/lib/labels";
import { fromIST, istParts } from "@/driver/lib/time";
import { parkingFee } from "@/driver/lib/money";
import type { Availability, DayAvailability, ParkingDetails, ParkingSummary, Review, Slot, SlotState } from "@/driver/types";
import { haversine, walkMinutes } from "@/content/places";
import { MOCK_LISTINGS, photosFor, siteFor, type MockListing } from "./fixtures";
import { load, otherBookedSlots, slotMs, type MockState } from "./store";

const SLOTS_PER_DAY = 1440 / RULES.slotMinutes;
const BLOCKING = new Set(["pending_approval", "payment_pending", "confirmed", "active"]);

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
function othersFor(l: MockListing, date: string) {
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

/** State of one slot. `ignoreBookingId` lets an extension look past its own booking. */
export function slotState(l: MockListing, slotStart: number, now: number, s: MockState = load(), ignoreBookingId?: string): SlotState {
  // A slot that started longer ago than the no-show grace can't be booked: the booking would be a no-show at once.
  if (slotStart + Math.min(slotMs, RULES.noShowGraceMinutes * 60_000) <= now) return "unavailable";
  if (slotStart > now + RULES.maxAdvanceDays * 86_400_000) return "unavailable";
  if (!isOpen(l, slotStart)) return "unavailable";
  const slotEnd = slotStart + slotMs;
  for (const b of s.bookings) {
    if (b.listing_id !== l.id || b.id === ignoreBookingId || !BLOCKING.has(b.status)) continue;
    const bs = Date.parse(b.starts_at), be = Date.parse(b.ends_at) + l.buffer_minutes * 60_000;
    if (bs < slotEnd && be > slotStart) return "booked";
  }
  const { date } = istParts(slotStart);
  const idx = Math.round((slotStart - fromIST(date).getTime()) / slotMs);
  if (othersFor(l, date).has(idx) && !s.released.includes(`${l.id}:${slotStart}`)) return "booked";
  return "available";
}

export function dayAvailability(l: MockListing, date: string, now: number, s?: MockState): DayAvailability {
  const dayStart = fromIST(date).getTime();
  const slots: Slot[] = [];
  for (let i = 0; i < SLOTS_PER_DAY; i++) {
    const t = dayStart + i * slotMs;
    slots.push({ starts_at: new Date(t).toISOString(), ends_at: new Date(t + slotMs).toISOString(), state: slotState(l, t, now, s) });
  }
  return { parking_id: l.id, date, slot_minutes: RULES.slotMinutes, slots, server_now: new Date(now).toISOString() };
}

/** True when every slot of [start, end) is free. */
export function intervalFree(l: MockListing, start: number, end: number, now: number, s?: MockState, ignoreBookingId?: string) {
  for (let t = start; t < end; t += slotMs) if (slotState(l, t, now, s, ignoreBookingId) !== "available") return false;
  return true;
}

export function availabilityFor(l: MockListing, start: number | null, end: number | null, now: number, s?: MockState): Availability {
  const st = start ?? Math.floor(now / slotMs) * slotMs;
  const en = end ?? st + 2 * slotMs;
  if (!intervalFree(l, st, en, now, s)) return "unavailable";
  // "limited": free, but the next hour after departure is already taken or closed.
  const after = intervalFree(l, en, en + 2 * slotMs, now, s);
  return after ? "available" : "limited";
}

function reviewsOf(l: MockListing, s: MockState): Review[] {
  const own = s.reviews.filter((r) => r.listing_id === l.id).map(({ listing_id: _l, ...r }) => r);
  return [...own, ...l.reviews.map((r, i) => ({ ...r, id: `${l.id}-r${i}` }))];
}

function rating(reviews: Review[]) {
  if (!reviews.length) return { rating: null, review_count: 0 };
  return { rating: Math.round((reviews.reduce((a, r) => a + r.parking_rating, 0) / reviews.length) * 10) / 10, review_count: reviews.length };
}

export function toSummary(l: MockListing, opts: { dest?: { lat: number; lng: number }; start?: number; end?: number; now: number; s?: MockState }): ParkingSummary {
  const s = opts.s ?? load();
  const dist = opts.dest ? Math.round(haversine(opts.dest, l.approx)) : null;
  const curr = Math.floor(opts.now / slotMs) * slotMs;
  const photos = photosFor(l);
  return {
    id: l.id, title: l.title, approx_area: l.approx_area, approx_location: l.approx, cover_photo: photos[0],
    hourly_paise: l.hourly_paise, ...rating(reviewsOf(l, s)), vehicle_types: l.vehicle_types,
    covered: l.facilities.includes("covered"), cctv: l.facilities.includes("cctv"), verified: l.verified,
    ev_charging: l.facilities.includes("ev_charging"), instant_book: l.instant_book,
    distance_m: dist, walk_minutes: dist == null ? null : walkMinutes(dist),
    availability: availabilityFor(l, opts.start ?? null, opts.end ?? null, opts.now, s),
    available_now: intervalFree(l, curr, curr + slotMs, opts.now, s),
    estimate_paise: opts.start != null && opts.end != null ? parkingFee(l.hourly_paise, (opts.end - opts.start) / 60_000) : null,
    spaces_count: siteFor(l).spaces.length,
    is_mock: true,
  };
}

export function toDetails(l: MockListing, now: number, s: MockState = load()): ParkingDetails {
  const reviews = reviewsOf(l, s);
  return {
    ...toSummary(l, { now, s }),
    description: l.description, photos: photosFor(l), owner: l.owner, dimensions: l.dimensions, entrance: l.entrance,
    facilities: l.facilities, house_rules: l.house_rules, cancellation_policy: POLICIES[l.policy], access_method: l.access_method,
    check_in_method: l.check_in_method, min_minutes: l.min_minutes, max_minutes: l.max_minutes, buffer_minutes: l.buffer_minutes,
    hours: l.hours, reviews, site: siteFor(l),
  };
}
