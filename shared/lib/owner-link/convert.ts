/**
 * Host workspace listing -> driver app listing. Pure, so it runs in the link
 * store and in unit tests. Where the host workspace has no field the driver app
 * needs, the choice is written next to it.
 */
import type { MockListing } from "@shared/mock/fixtures";
import type { Facility, Photo, Review, SiteInfo, VehicleType, WeeklyWindow } from "@shared/driver/types";
import type { OwnerListing, OwnerProfile } from "./types";

const VEHICLES: Record<string, VehicleType[]> = {
  Hatchback: ["hatchback"],
  Sedan: ["sedan"],
  SUV: ["suv", "other"],
  Motorcycle: ["two_wheeler"],
  EV: [],
};
const ORDER: VehicleType[] = ["two_wheeler", "hatchback", "sedan", "suv", "other"];

export function vehicleTypesFrom(vehicles: string[]): VehicleType[] {
  const set = new Set(vehicles.flatMap((v) => VEHICLES[v] ?? []));
  // "EV" alone says nothing about size: take the usual car sizes.
  if (!set.size && vehicles.includes("EV")) ["hatchback", "sedan", "suv"].forEach((t) => set.add(t as VehicleType));
  return ORDER.filter((t) => set.has(t));
}

const FACILITIES: Record<string, Facility> = {
  "Covered parking": "covered",
  CCTV: "cctv",
  Lighting: "lighting",
  Security: "security_guard",
  Gate: "gated",
  "EV charging": "ev_charging",
  "Independent access": "independent_access",
};

export function facilitiesFrom(facilities: string[]): Facility[] {
  return [...new Set(facilities.flatMap((f) => (FACILITIES[f] ? [FACILITIES[f]] : [])))];
}

const DAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as const;

/** Owner weekly hours (overnight closes the next day) -> the driver app's per-day windows. */
export function hoursFrom(week: OwnerListing["availability"]["week"], vacation: boolean): WeeklyWindow[] {
  if (vacation) return [];
  const out: WeeklyWindow[] = [];
  for (const d of week) {
    if (!d.enabled) continue;
    const weekday = DAY_INDEX[d.day];
    if (!d.overnight) {
      if (d.opens < d.closes) out.push({ weekday, start: d.opens, end: d.closes });
      continue;
    }
    out.push({ weekday, start: d.opens, end: "24:00" });
    if (d.closes !== "00:00") out.push({ weekday: (weekday + 1) % 7, start: "00:00", end: d.closes });
  }
  return out;
}

/** About 150 m: search cards never show the exact spot, only the neighbourhood. */
const GRID = 0.0015;
export const snap = (v: number) => Math.round(Math.round(v / GRID) * GRID * 1e6) / 1e6;

export function areaName(l: Pick<OwnerListing, "area" | "address">) {
  const strip = (s: string) => s.replace(/,?\s*(Bengaluru|Bangalore)(\s*\d{6})?\s*$/i, "").trim();
  const area = strip(l.area ?? "");
  if (area) return area;
  const parts = strip(l.address ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  return parts.at(-1) || "Bengaluru";
}

/** Lines of the owner's restrictions box, as house rules. */
export function rulesFrom(restrictions: string) {
  return restrictions.split(/\n|;|(?<=\.)\s+/).map((r) => r.trim().replace(/\.$/, "")).filter((r) => r.length > 1);
}

/** FNV-1a, so the terms version changes whenever the terms text does. */
export function fingerprint(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

const cmFrom = (m: number, fallback: number) => (Number.isFinite(m) && m > 0 ? Math.round(m * 100) : fallback);
const PHOTO_KIND = { "Parking space": "space", Entrance: "entrance", "Access route": "access_route", Additional: "other" } as const;

export function photosFrom(l: OwnerListing): { photos: Photo[]; entrance: Photo | null } {
  const all: Photo[] = l.photos
    .filter((p) => p.url)
    .map((p) => ({ id: `${l.id}-${p.id}`, url: p.url, kind: PHOTO_KIND[p.category] ?? "other", alt: `${l.title || "Parking space"}: ${p.category.toLowerCase()}, photo from the owner` }));
  const entrance = all.find((p) => p.kind === "entrance") ?? null;
  const shown = all.filter((p) => p.kind !== "entrance");
  // A space needs a cover. With no photos yet the card shows the empty photo state.
  return { photos: shown.length ? shown : [{ id: `${l.id}-none`, url: "", alt: `No photo yet for ${l.title || "this space"}`, kind: "space" }], entrance };
}

export interface ConvertInput {
  listing: OwnerListing;
  owner: OwnerProfile;
  /** Reviews drivers left on this space (any browser). */
  reviews: Omit<Review, "id">[];
  /** Bays already taken, by booking id. */
  busy: { id: string; start: string; end: string }[];
  /** When the owner first published, for "Hosting since". */
  ownerSince: string;
}

export function toMockListing({ listing: l, owner, reviews, busy, ownerSince }: ConvertInput): MockListing {
  const lat = l.latitude ?? 12.9716, lng = l.longitude ?? 77.5946;
  const vehicle_types = vehicleTypesFrom(l.vehicles);
  const facilities = facilitiesFrom(l.facilities);
  const capacity = Math.max(1, Math.min(50, Math.round(l.capacity) || 1));
  // The host workspace asks for sizes in metres; 0 means "not given". The fit check needs numbers, so a
  // missing size falls back to a standard car bay (5 m × 2.5 m) and missing clearance to "no limit".
  const dimensions = { length_cm: cmFrom(l.length, 500), width_cm: cmFrom(l.width, 250), height_cm: l.clearance > 0 ? cmFrom(l.clearance, 0) : null };
  const entrance = { width_cm: cmFrom(l.entranceWidth, dimensions.width_cm + 50), height_cm: dimensions.height_cm };
  const covered = facilities.includes("covered");
  const first = owner.name.trim().split(/\s+/)[0] || "Owner";
  const house_rules = rulesFrom(l.restrictions);
  const { photos, entrance: entrancePhoto } = photosFrom(l);
  const layout = [
    `${l.propertyType || "Private parking"} with ${capacity} ${capacity === 1 ? "bay" : "bays"}${covered ? " under a roof" : ""}.`,
    l.entranceLocation ? `Entrance: ${l.entranceLocation}.` : "",
  ].filter(Boolean).join(" ");
  const terms = [
    ...house_rules,
    "Park only in the bay named in your booking, inside its markings.",
    "Arrive within 10 minutes of your start time. After that the booking is cancelled as a no-show and the bay goes to the next driver in the queue.",
    "Leave by your departure time. Overstay after a 10-minute grace is charged at 1.5× the hourly rate.",
    `${first} and ParkFee aren't responsible for valuables left in the vehicle.`,
  ];
  const site: SiteInfo = {
    spaces: Array.from({ length: capacity }, (_, i) => ({
      id: `${l.id}-bay-${i + 1}`, label: `Bay ${i + 1}`, ...dimensions, covered, vehicle_types,
    })),
    layout,
    terms,
    terms_version: `${l.id.slice(-4)}-${fingerprint(terms.join("\n"))}`,
  };
  const ownerRatings = reviews.map((r) => r.owner_rating).filter((r): r is number => r != null);
  const assisted = l.access === "owner_assisted";
  // The host workspace has no cancellation policy setting yet: host spaces use "moderate".
  return {
    id: l.id,
    title: l.title || "Parking space",
    approx_area: areaName(l),
    approx: { lat: snap(lat), lng: snap(lng) },
    exact: { lat, lng, address: l.address || areaName(l) },
    scene: vehicle_types.length === 1 && vehicle_types[0] === "two_wheeler" ? "bike" : covered ? "carport" : "driveway",
    palette: 0,
    hourly_paise: l.hourlyPaise,
    vehicle_types,
    facilities,
    verified: l.verification === "approved" && owner.verification === "approved",
    instant_book: l.autoApprove,
    description: l.description || `${l.propertyType || "Private parking"} in ${areaName(l)}.`,
    owner: {
      id: owner.id, first_name: first, avatar_url: null, joined_at: ownerSince, verified: owner.verification === "approved",
      response_time_minutes: null, rating: ownerRatings.length ? Math.round((ownerRatings.reduce((a, b) => a + b, 0) / ownerRatings.length) * 10) / 10 : null,
    },
    dimensions,
    entrance,
    house_rules,
    policy: "moderate",
    // An owner who lets drivers in checks the 6-digit code; self-service spaces need no code.
    access_method: assisted ? "host_assisted" : "open_access",
    check_in_method: assisted ? "otp" : "self",
    instructions: [l.entryInstructions, l.gateInstructions].map((s) => s.trim()).filter(Boolean).join(" ") || "Follow the owner's directions at the gate.",
    min_minutes: Math.max(30, Math.ceil((l.minMinutes || 60) / 30) * 30),
    max_minutes: Math.max(60, Math.floor((l.maxMinutes || 720) / 30) * 30),
    buffer_minutes: Math.max(0, l.availability.bufferMinutes || 0),
    hours: hoursFrom(l.availability.week, l.availability.vacation),
    busyness: 0,
    reviews,
    linked: {
      bookable: l.status === "live" && l.verification === "approved",
      owner_listing_status: l.status,
      capacity,
      photos,
      entrance_photo: entrancePhoto,
      site,
      blocks: l.availability.blocks.map((b) => ({ start: b.startsAt, end: b.endsAt })),
      notice_minutes: Math.max(0, l.availability.noticeMinutes || 0),
      daily_paise: l.dailyPaise,
      busy,
      updated_at: l.updatedAt,
    },
  };
}
