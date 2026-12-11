/**
 * Booking rules the server checks before it asks the database for a booking.
 * The database checks the window again (driver_booking_create) and decides
 * any race; these give the driver a precise message first.
 */
import { RULES } from "@shared/driver/config";
import { fitIssues, type FitSpace, type FitVehicle } from "@shared/lib/fit";

/** A booking is at most one day: the timeline and the rush hold both work per day. */
export const MAX_BOOKING_MINUTES = 24 * 60;

export interface WindowLimits {
  min_minutes: number;
  max_minutes: number;
  min_notice_minutes: number;
  advance_booking_days: number;
}

const hours = (min: number) => `${Number.isInteger(min / 60) ? min / 60 : (min / 60).toFixed(1)} h`;
const notice = (min: number) => (min >= 60 && min % 60 === 0 ? `${min / 60} hour${min === 60 ? "" : "s"}` : `${min} minutes`);

/** Plain-words reason a window can't be booked, or null. Same rules as search_parking(). */
export function windowProblem(l: WindowLimits, startsAt: string, endsAt: string, now: number): string | null {
  const s = Date.parse(startsAt), e = Date.parse(endsAt);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return "Departure must be after arrival.";
  const step = RULES.slotMinutes * 60_000;
  if (s % step || e % step) return `Times must be on ${RULES.slotMinutes}-minute steps.`;
  if (e <= now) return "That time has already passed.";
  if (s < now + l.min_notice_minutes * 60_000 - 60_000) {
    return l.min_notice_minutes > 0 ? `This owner needs ${notice(l.min_notice_minutes)} notice. Pick a later start.` : "That start time has passed. Pick a later one.";
  }
  if (s > now + l.advance_booking_days * 86_400_000) return `You can book up to ${l.advance_booking_days} days ahead here.`;
  const minutes = (e - s) / 60_000;
  if (minutes < l.min_minutes) return `Minimum stay here is ${hours(l.min_minutes)}.`;
  if (minutes > l.max_minutes) return `Maximum stay here is ${hours(l.max_minutes)}.`;
  if (minutes > MAX_BOOKING_MINUTES) return "A booking can be up to 24 hours long.";
  return null;
}

/**
 * The owner's terms as the driver app shows them (house rules, then
 * restrictions, one per line) and their version: a short fingerprint, so a
 * booking records exactly which wording the driver accepted. Must match how
 * GET /driver/parking/:id builds `site.terms` and `site.terms_version`.
 */
export function splitTermLines(text: string | null | undefined) {
  return (text ?? "").split(/\r?\n/).map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
}

export function termsVersion(terms: string[]) {
  let h = 2166136261;
  for (const ch of terms.join("\n")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return `t-${(h >>> 0).toString(36)}`;
}

export function listingTermsVersion(l: { house_rules: string | null; restrictions: string | null }) {
  return termsVersion([...splitTermLines(l.house_rules), ...splitTermLines(l.restrictions)]);
}

/**
 * Does the vehicle fit at least one space? Returns null when it does, else
 * the reason to show. Uses the same rule as search (shared/lib/fit.ts), gate
 * margin included.
 */
export function fitProblem(spaces: FitSpace[], v: FitVehicle): string | null {
  const takesType = spaces.filter((s) => s.supported_classes.includes(v.vehicle_class));
  if (!takesType.length) return "This space doesn't take that vehicle type.";
  const issues = takesType.map((s) => fitIssues(s, v));
  if (issues.some((i) => i.length === 0)) return null;
  return `Your vehicle doesn't fit this space: ${(issues[0][0] ?? "size").replace(/^./, (c) => c.toLowerCase())}.`;
}

