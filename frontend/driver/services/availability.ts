/**
 * availabilityService: day timelines, price quotes and extension checks.
 * The UI pre-validates selections; the backend validates again when the
 * booking or extension is created (and wins any race).
 */
import { APP_MODE, RULES } from "@shared/driver/config";
import { buildQuote } from "@/driver/lib/money";
import { syncServerClock } from "@shared/driver/lib/time";
import type { DayAvailability, Quote } from "@shared/driver/types";
import { ServiceError } from "./errors";
import { request } from "./http";
import { dayAvailability, findListing, intervalFree, isOpen } from "./mock/engine";
import { latency, load, slotMs, sweep } from "./mock/store";
import { linkReady } from "./owner-link";

export interface ExtensionCheck { ok: boolean; reason: string | null; quote: Quote | null; latest_possible_end: string | null }

export interface AvailabilityService {
  day(parkingId: string, date: string): Promise<DayAvailability>;
  quote(parkingId: string, startsAt: string, endsAt: string): Promise<Quote>;
  checkExtension(bookingId: string, newEndsAt: string): Promise<ExtensionCheck>;
}

export function validateWindow(l: { min_minutes: number; max_minutes: number }, startsAt: string, endsAt: string, now: number) {
  const s = Date.parse(startsAt), e = Date.parse(endsAt);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return "Departure must be after arrival.";
  if ((s / 60_000) % RULES.slotMinutes || (e / 60_000) % RULES.slotMinutes) return `Times must be on ${RULES.slotMinutes}-minute steps.`;
  if (e <= now) return "That time has already passed.";
  const min = (e - s) / 60_000;
  if (min < l.min_minutes) return `Minimum stay here is ${l.min_minutes / 60} h.`;
  if (min > l.max_minutes) return `Maximum stay here is ${l.max_minutes / 60} h.`;
  return null;
}

export const mockAvailability: AvailabilityService = {
  async day(parkingId, date) {
    await Promise.all([latency(260), linkReady()]);
    const l = findListing(parkingId);
    if (!l) throw new ServiceError("Parking not found.", "not_found", 404);
    const s = load();
    sweep(s);
    return dayAvailability(l, date, Date.now(), s);
  },
  async quote(parkingId, startsAt, endsAt) {
    await Promise.all([latency(200), linkReady()]);
    const l = findListing(parkingId);
    if (!l) throw new ServiceError("Parking not found.", "not_found", 404);
    const err = validateWindow(l, startsAt, endsAt, Date.now());
    if (err) throw new ServiceError(err, "validation", 422);
    return buildQuote({ parkingId, hourlyPaise: l.hourly_paise, startsAt, endsAt, source: "mock" });
  },
  async checkExtension(bookingId, newEndsAt) {
    await latency(350);
    const s = load();
    const b = s.bookings.find((x) => x.id === bookingId);
    if (!b) throw new ServiceError("Booking not found.", "not_found", 404);
    const l = findListing(b.listing_id)!;
    const now = Date.now();
    const from = Date.parse(b.ends_at), to = Date.parse(newEndsAt);
    // Latest end the space allows right now, for the "up to" hint.
    let latest = from;
    while (latest - Date.parse(b.starts_at) < l.max_minutes * 60_000 && isOpen(l, latest) && intervalFree(l, latest, latest + slotMs, now, s, b.id)) latest += slotMs;
    const latestIso = latest > from ? new Date(latest).toISOString() : null;
    if (to <= from) return { ok: false, reason: "Pick a time after your current departure.", quote: null, latest_possible_end: latestIso };
    if ((to - Date.parse(b.starts_at)) / 60_000 > l.max_minutes) return { ok: false, reason: `Maximum stay here is ${l.max_minutes / 60} h.`, quote: null, latest_possible_end: latestIso };
    if (!intervalFree(l, from, to, now, s, b.id)) return { ok: false, reason: "The space is booked or closed for part of that time.", quote: null, latest_possible_end: latestIso };
    return { ok: true, reason: null, quote: buildQuote({ parkingId: l.id, hourlyPaise: l.hourly_paise, startsAt: b.ends_at, endsAt: newEndsAt, source: "mock" }), latest_possible_end: latestIso };
  },
};

export const sharedAvailability: AvailabilityService = {
  async day(parkingId, date) {
    const d = await request<DayAvailability>(`/driver/parking/${parkingId}/availability`, { query: { date } });
    syncServerClock(d.server_now);
    return d;
  },
  quote: (parkingId, starts_at, ends_at) => request<Quote>("/driver/bookings/quote", { method: "POST", body: { parking_id: parkingId, starts_at, ends_at } }),
  checkExtension: (bookingId, new_ends_at) => request<ExtensionCheck>(`/driver/bookings/${bookingId}/extension/check`, { method: "POST", body: { new_ends_at } }),
};

export const availabilityService: AvailabilityService = APP_MODE === "shared" ? sharedAvailability : mockAvailability;
