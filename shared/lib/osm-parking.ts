/**
 * Real public parking lots from OpenStreetMap (amenity=parking and
 * amenity=motorcycle_parking), for showing next to Parkhood's own listings.
 *
 * - Data © OpenStreetMap contributors, ODbL 1.0. Anywhere lots are shown,
 *   show OSM_ATTRIBUTION with a link to OSM_COPYRIGHT_URL.
 * - These lots are not bookable through Parkhood and OSM has no live
 *   occupancy, so the app never claims one is free.
 * - Pure functions: used by backend/scripts/fetch-osm-parking.mjs output, the
 *   /api/public-parking route and unit tests.
 */

export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";
export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

/** Greater Bengaluru, as south, west, north, east (Overpass order). */
export const BENGALURU_BBOX = [12.83, 77.45, 13.14, 77.78] as const;

export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface PublicLot {
  /** "osm:way/123", stable across fetches. */
  id: string;
  name: string | null;
  lat: number;
  lng: number;
  vehicle: "car" | "two_wheeler";
  layout: "surface" | "multi_storey" | "underground" | "street_side" | "rooftop" | null;
  /** "customers": for people visiting the place it belongs to (malls, hospitals). */
  access: "public" | "customers";
  fee: "free" | "paid" | "unknown";
  capacity: number | null;
  operator: string | null;
  opening_hours: string | null;
  /** Set by lotsNear(). */
  distance_m?: number;
  /**
   * Street photos taken at the lot, best first (closest to it and facing it).
   * Only lots from the database have them; empty when none was found.
   */
  photos: LotPhoto[];
}

export interface LotPhoto {
  /** Mapillary image id, or the Wikimedia Commons page id for a Commons photo. */
  id: string;
  /** Where the photo came from. Missing means Mapillary (lots seeded before Commons photos existed). */
  source?: "mapillary" | "commons";
  /** Page to credit, for Commons photos (Mapillary pages are built from the id). */
  page_url?: string | null;
  /** Licence short name and link, for Commons photos (Mapillary is always CC BY-SA 4.0). */
  licence?: string | null;
  licence_url?: string | null;
  /** True when the stored copy was enlarged with an AI upscaler. */
  upscaled?: boolean;
  /** The picture: a copy in Supabase Storage, or /api/public-parking/photo/:id for lots seeded before copies were kept. */
  url: string;
  creator: string | null;
  /** When it was taken (ISO), if known. */
  captured_at?: string | null;
  /** Compass direction the camera faced, degrees from north. */
  heading?: number | null;
  /** Metres from the camera to the lot. */
  distance_m?: number | null;
}

/** Tags kept in the snapshot file; everything else is dropped to keep it small. */
export const KEPT_TAGS = ["name", "name:en", "amenity", "parking", "access", "fee", "capacity", "operator", "opening_hours"] as const;

/** Lots drivers can't use: private, residents-only or closed. */
const EXCLUDED_ACCESS = new Set(["private", "no", "permit", "residents", "delivery", "employees", "staff"]);

const LAYOUTS: Record<string, PublicLot["layout"]> = {
  surface: "surface", "multi-storey": "multi_storey", underground: "underground",
  street_side: "street_side", lane: "street_side", "on_kerb": "street_side", "half_on_kerb": "street_side", layby: "street_side",
  rooftop: "rooftop",
};

/** Overpass QL for every parking lot in a bbox, or around a point. */
export function overpassQuery(area: { bbox: readonly [number, number, number, number] } | { around: { lat: number; lng: number; radiusM: number } }, timeoutS = 60) {
  const filter = "bbox" in area
    ? `(${area.bbox.join(",")})`
    : `(around:${Math.round(area.around.radiusM)},${area.around.lat.toFixed(5)},${area.around.lng.toFixed(5)})`;
  return `[out:json][timeout:${timeoutS}];(nwr["amenity"="parking"]${filter};nwr["amenity"="motorcycle_parking"]${filter};);out center tags;`;
}

/** Drop tags we don't use; keeps the committed snapshot small. */
export function slimElement(e: OsmElement): OsmElement | null {
  const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
  if (lat == null || lon == null) return null;
  const tags: Record<string, string> = {};
  for (const k of KEPT_TAGS) if (e.tags?.[k]) tags[k] = e.tags[k];
  return { type: e.type, id: e.id, lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6, tags };
}

export function toPublicLot(e: OsmElement): PublicLot | null {
  const t = e.tags ?? {};
  const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (t.amenity !== "parking" && t.amenity !== "motorcycle_parking") return null;
  const access = (t.access ?? "yes").toLowerCase();
  if (EXCLUDED_ACCESS.has(access)) return null;
  const capacity = Number.parseInt(t.capacity ?? "", 10);
  const fee = (t.fee ?? "").toLowerCase();
  return {
    id: `osm:${e.type}/${e.id}`,
    name: t["name:en"] || t.name || null,
    lat, lng,
    vehicle: t.amenity === "motorcycle_parking" ? "two_wheeler" : "car",
    layout: LAYOUTS[t.parking ?? ""] ?? null,
    access: access === "customers" ? "customers" : "public",
    fee: fee === "no" ? "free" : fee === "yes" || /\d/.test(fee) ? "paid" : "unknown",
    capacity: Number.isFinite(capacity) && capacity > 0 ? capacity : null,
    operator: t.operator || null,
    opening_hours: t.opening_hours || null,
    photos: [],
  };
}

export function toPublicLots(elements: OsmElement[]): PublicLot[] {
  const seen = new Set<string>();
  const out: PublicLot[] = [];
  for (const e of elements) {
    const lot = toPublicLot(e);
    if (lot && !seen.has(lot.id)) { seen.add(lot.id); out.push(lot); }
  }
  return out;
}

export function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Lots within radius of a point, closest first; named lots win ties so the list reads well. */
export function lotsNear(lots: PublicLot[], at: { lat: number; lng: number }, radiusM: number, limit = 20): PublicLot[] {
  return lots
    .map((l) => ({ ...l, distance_m: Math.round(haversine(at, l)) }))
    .filter((l) => l.distance_m <= radiusM)
    .sort((a, b) => a.distance_m - b.distance_m || Number(!a.name) - Number(!b.name))
    .slice(0, limit);
}

/** Directions in Google Maps by coordinates (works on phones without a key). */
export function directionsUrl(l: { lat: number; lng: number }) {
  return `https://www.google.com/maps/dir/?api=1&destination=${l.lat.toFixed(6)},${l.lng.toFixed(6)}`;
}

/** URL-safe form of a lot id for /lots/[slug]: "osm:way/123" -> "way-123". */
export function lotSlug(id: string) {
  return id.replace(/^osm:/, "").replace("/", "-");
}

/** Back from a slug to the lot id, or null when it isn't one. */
export function lotIdFromSlug(slug: string): string | null {
  const m = /^(node|way|relation)-([0-9]{1,15})$/.exec(slug);
  return m ? `osm:${m[1]}/${m[2]}` : null;
}

export function lotLabel(l: PublicLot) {
  if (l.name) return l.name;
  const kind = l.vehicle === "two_wheeler" ? "Two-wheeler parking" : l.layout === "multi_storey" ? "Multi-level parking" : l.layout === "underground" ? "Underground parking" : l.layout === "street_side" ? "Street parking" : "Public parking";
  return l.operator ? `${kind} (${l.operator})` : kind;
}
