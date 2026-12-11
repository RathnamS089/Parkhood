/**
 * Shared-mode driver parking: turns real Supabase listings (search_parking()
 * rows and listing tables) into the driver app's ParkingSummary and
 * ParkingDetails shapes (shared/driver/types.ts, docs/driver-api-contract.md).
 *
 * Pure functions only, so they run in route handlers and in unit tests.
 * Availability comes from Parkhood's own bookings: there is no public live
 * occupancy feed for Bengaluru, so a space is "free" when no booking or hold
 * overlaps the requested window (search_parking() decides that in the database).
 */
import { POLICIES } from "@shared/driver/lib/labels";
import type {
  AccessMethod, CancellationPolicyKey, CheckInMethod, Facility, ParkingDetails, ParkingSummary, Photo, Review, SiteInfo, VehicleType, WeeklyWindow,
} from "@shared/driver/types";
import { quotePrice, type PricingRow } from "@shared/lib/pricing";
import type { VehicleClass } from "@shared/types/db";

/** The database calls the driver app's "other" vehicle type "muv". */
export function vehicleTypeToClass(t: VehicleType | null | undefined): VehicleClass | null {
  if (!t) return null;
  return t === "other" ? "muv" : t;
}

export function classToVehicleType(c: string): VehicleType | null {
  if (c === "muv") return "other";
  return c === "two_wheeler" || c === "hatchback" || c === "sedan" || c === "suv" ? c : null;
}

/** One row of public.search_parking(). */
export interface SearchRow extends PricingRow {
  property_id: string;
  title: string;
  locality: string | null;
  property_type: string;
  approx_lat: number;
  approx_lng: number;
  distance_m: number;
  min_duration_minutes: number;
  max_duration_minutes: number;
  covered: boolean;
  ev_charging: boolean;
  cctv: boolean;
  security_guard: boolean;
  lighting: boolean;
  gated: boolean;
  instant_book: boolean;
  is_demo: boolean;
  cover_path: string | null;
  fitting_spaces: number;
  free_spaces: number;
}

/** Per-listing data search_parking() doesn't return: vehicle types and review stats. */
export interface SummaryExtras {
  vehicle_types: VehicleType[];
  rating: number | null;
  review_count: number;
}

/** Walking minutes at ~80 m a minute, rounded up, at least 1. */
export const walkMinutesFor = (m: number) => Math.max(1, Math.ceil(m / 80));

/** How soon a window has to start for its results to count as "available now". */
export const AVAILABLE_NOW_MINUTES = 30;

/**
 * Results from a timed search are all free for the window (search_parking()
 * filters the rest out). "limited" means only one bay is left on a multi-bay site.
 */
export function availabilityOf(free: number, fitting: number): ParkingSummary["availability"] {
  if (free <= 0) return "unavailable";
  return free === 1 && fitting > 1 ? "limited" : "available";
}

export function coverPhoto(row: { property_id: string; title: string; locality: string | null }, url: string | null): Photo {
  return {
    id: `${row.property_id}-cover`,
    url: url ?? "",
    alt: url ? `Parking space: ${row.title}` : `No photo yet for ${row.title}`,
    kind: "space",
  };
}

export function toParkingSummary(
  row: SearchRow,
  opts: { extras?: Partial<SummaryExtras>; coverUrl: string | null; startsAt?: string | null; endsAt?: string | null; now?: number },
): ParkingSummary {
  const now = opts.now ?? Date.now();
  const timed = Boolean(opts.startsAt && opts.endsAt);
  const availability = timed ? availabilityOf(row.free_spaces, row.fitting_spaces) : row.fitting_spaces > 0 ? "available" : "unavailable";
  const startsSoon = timed ? Date.parse(opts.startsAt!) <= now + AVAILABLE_NOW_MINUTES * 60_000 : false;
  return {
    id: row.property_id,
    title: row.title,
    approx_area: row.locality || "Bengaluru",
    approx_location: { lat: row.approx_lat, lng: row.approx_lng },
    cover_photo: coverPhoto(row, opts.coverUrl),
    hourly_paise: row.hourly_paise,
    rating: opts.extras?.rating ?? null,
    review_count: opts.extras?.review_count ?? 0,
    vehicle_types: opts.extras?.vehicle_types ?? [],
    covered: row.covered,
    cctv: row.cctv,
    // Listings are only published after an admin verified them.
    verified: true,
    ev_charging: row.ev_charging,
    instant_book: row.instant_book,
    distance_m: row.distance_m,
    walk_minutes: walkMinutesFor(row.distance_m),
    availability,
    available_now: availability !== "unavailable" && startsSoon,
    estimate_paise: timed ? quotePrice(row, opts.startsAt!, opts.endsAt!).feePaise : null,
    spaces_count: row.fitting_spaces,
    is_mock: row.is_demo,
  };
}

/** Vehicle types any active bay supports, in the app's order. */
export function vehicleTypesOf(spaces: { supported_classes?: string[] | null }[]): VehicleType[] {
  const set = new Set<VehicleType>();
  for (const s of spaces) for (const c of s.supported_classes ?? []) {
    const t = classToVehicleType(c);
    if (t) set.add(t);
  }
  const order: VehicleType[] = ["two_wheeler", "hatchback", "sedan", "suv", "other"];
  return order.filter((t) => set.has(t));
}

/** Average of published driver reviews, to one decimal. */
export function ratingOf(overalls: number[]): { rating: number | null; review_count: number } {
  if (!overalls.length) return { rating: null, review_count: 0 };
  const avg = overalls.reduce((a, b) => a + b, 0) / overalls.length;
  return { rating: Math.round(avg * 10) / 10, review_count: overalls.length };
}

const CHECK_IN: Record<AccessMethod, CheckInMethod> = { open_access: "self", host_assisted: "otp", security_assisted: "qr" };

const FACILITY_KEYS: [string, Facility][] = [
  ["cctv", "cctv"], ["security_guard", "security_guard"], ["lighting", "lighting"], ["ev_charging", "ev_charging"],
  ["weather_protection", "covered"], ["gated", "gated"], ["independent_access", "independent_access"],
];

// Rows come straight from PostgREST; columns are documented in the migrations.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export interface DetailsInput {
  property: Row;
  spaces: Row[];
  images: Row[];
  facilities: Row | null;
  pricing: Row;
  schedule: { weekday: number; start_time: string; end_time: string }[];
  reviews: Row[];
  hostFirstName: string;
  hostJoinedAt: string | null;
  photoUrl: (path: string) => string;
  now?: number;
}

const splitLines = (t: string | null | undefined) => (t ?? "").split(/\r?\n/).map((s) => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);

/** Short stable fingerprint of the terms, so a booking can record which version the driver accepted. */
export function termsVersion(terms: string[]) {
  let h = 2166136261;
  for (const ch of terms.join("\n")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return `t-${(h >>> 0).toString(36)}`;
}

export function toParkingDetails(d: DetailsInput): ParkingDetails {
  const p = d.property;
  const active = d.spaces.filter((s) => s.is_active !== false);
  const first = active[0] ?? {};
  const facilities = FACILITY_KEYS.filter(([k]) => d.facilities?.[k]).map(([, f]) => f);
  const anyCovered = active.some((s) => s.covered);
  if (anyCovered && !facilities.includes("covered")) facilities.push("covered");
  const { rating, review_count } = ratingOf(d.reviews.map((r) => Number(r.overall)));
  const approx = { lat: Number(p.approx_lat ?? 0), lng: Number(p.approx_lng ?? 0) };
  const policyKey: CancellationPolicyKey = (["flexible", "moderate", "strict"] as const).includes(p.cancellation_policy) ? p.cancellation_policy : "moderate";
  const accessMethod: AccessMethod = (p.access_method as AccessMethod) ?? "host_assisted";
  const houseRules = splitLines(p.house_rules);
  const terms = [...houseRules, ...splitLines(p.restrictions)];
  const photos: Photo[] = d.images.map((i) => ({
    id: String(i.id), url: d.photoUrl(String(i.storage_path)), alt: i.caption || `Photo of ${p.title}`,
    kind: (["space", "entrance", "access_route", "other"] as const).includes(i.kind) ? i.kind : "other",
  }));
  const cover = photos.find((x) => x.kind === "space") ?? photos[0] ?? null;
  const vehicleTypes = vehicleTypesOf(active);
  const hours: WeeklyWindow[] = d.schedule.map((w) => ({ weekday: w.weekday, start: w.start_time.slice(0, 5), end: w.end_time.slice(0, 5) === "00:00" ? "24:00" : w.end_time.slice(0, 5) }));
  const site: SiteInfo = {
    spaces: active.map((s) => ({
      id: String(s.id), label: String(s.label), length_cm: Number(s.length_cm), width_cm: Number(s.width_cm),
      height_cm: s.max_height_cm == null ? null : Number(s.max_height_cm), covered: Boolean(s.covered),
      vehicle_types: vehicleTypesOf([s]),
    })),
    layout: active.length > 1 ? `${active.length} bays on this site` : "Single bay",
    terms,
    terms_version: termsVersion(terms),
  };
  const reviews: Review[] = d.reviews.slice(0, 10).map((r) => ({
    id: String(r.id), booking_id: r.booking_id ?? null, author_name: r.author_name ?? "Driver",
    parking_rating: Number(r.overall), owner_rating: r.ratings?.communication ? Number(r.ratings.communication) : null,
    comment: r.comment ?? null, created_at: String(r.created_at),
  }));
  return {
    id: String(p.id),
    title: String(p.title),
    approx_area: p.locality || p.city || "Bengaluru",
    approx_location: approx,
    cover_photo: cover ?? coverPhoto({ property_id: String(p.id), title: String(p.title), locality: p.locality ?? null }, null),
    hourly_paise: Number(d.pricing.hourly_paise),
    rating, review_count,
    vehicle_types: vehicleTypes,
    covered: facilities.includes("covered"),
    cctv: facilities.includes("cctv"),
    verified: Boolean(p.verified_at) || p.status === "published",
    ev_charging: facilities.includes("ev_charging"),
    instant_book: Boolean(p.instant_book),
    distance_m: null,
    walk_minutes: null,
    availability: active.length ? "available" : "unavailable",
    available_now: false,
    estimate_paise: null,
    spaces_count: active.length,
    is_mock: Boolean(p.is_demo),
    description: p.description ?? "",
    photos,
    owner: {
      id: String(p.host_id), first_name: d.hostFirstName, avatar_url: null,
      joined_at: d.hostJoinedAt ?? String(p.created_at), verified: true, response_time_minutes: null, rating,
    },
    dimensions: { length_cm: Number(first.length_cm ?? 0), width_cm: Number(first.width_cm ?? 0), height_cm: first.max_height_cm == null ? null : Number(first.max_height_cm) },
    entrance: { width_cm: Number(first.entrance_width_cm ?? first.width_cm ?? 0), height_cm: first.max_height_cm == null ? null : Number(first.max_height_cm) },
    facilities,
    house_rules: houseRules,
    cancellation_policy: POLICIES[policyKey],
    access_method: accessMethod,
    check_in_method: CHECK_IN[accessMethod] ?? "otp",
    min_minutes: Number(d.pricing.min_duration_minutes ?? 60),
    max_minutes: Number(d.pricing.max_duration_minutes ?? 1440),
    buffer_minutes: Number(p.buffer_minutes ?? 0),
    hours,
    reviews,
    site,
  };
}

/** First word of a display name, never the surname or email. */
export function firstNameOf(fullName: string | null | undefined) {
  const w = (fullName ?? "").trim().split(/\s+/)[0];
  return w ? w.slice(0, 40) : "Host";
}
