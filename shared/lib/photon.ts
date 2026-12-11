/**
 * Photon (https://photon.komoot.io): free, key-less search over OpenStreetMap
 * places and addresses. Used for destination search and the host address step
 * when no Google key is set. Fair use: debounce typing and keep result counts
 * small. Results © OpenStreetMap contributors (ODbL).
 */
import type { LatLng, Place, PlaceCategory } from "@shared/driver/types";

export const PHOTON_URL = "https://photon.komoot.io";
/** Bengaluru, as minLon, minLat, maxLon, maxLat (Photon's bbox order). */
export const BENGALURU_PHOTON_BBOX = "77.45,12.83,77.78,13.14";

export interface PhotonFeature {
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    type?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    district?: string;
    locality?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
}

const CATEGORY_RULES: [(k: string, v: string, name: string) => boolean, PlaceCategory][] = [
  [(k, v, n) => (k === "railway" && /station|halt|stop/.test(v) && /metro/i.test(n)) || (k === "station" && v === "subway") || (k === "railway" && v === "subway_entrance"), "metro"],
  [(k, v) => k === "amenity" && /restaurant|cafe|fast_food|food_court|bar|pub|ice_cream/.test(v), "restaurant"],
  [(k, v) => (k === "amenity" && /hospital|clinic|doctors|dentist/.test(v)) || k === "healthcare", "hospital"],
  [(k, v) => k === "shop" || (k === "amenity" && v === "marketplace") || (k === "building" && /retail|commercial/.test(v)), "shopping"],
  [(k, v) => k === "office" || (k === "building" && v === "office"), "office"],
  [(k, v) => k === "place" && /suburb|neighbourhood|quarter|locality|city_block|village|hamlet|city|town/.test(v), "area"],
  [(k, v) => k === "highway" || (k === "building" && /house|residential|apartments|yes/.test(v)) || k === "place" && v === "house", "address"],
];

export function photonCategory(f: PhotonFeature): PlaceCategory {
  const k = f.properties.osm_key ?? "", v = f.properties.osm_value ?? "", n = f.properties.name ?? "";
  return CATEGORY_RULES.find(([test]) => test(k, v, n))?.[1] ?? "landmark";
}

/** "12, 24th Main" for an address without a name. */
function addressLine(p: PhotonFeature["properties"]) {
  return [p.housenumber, p.street].filter(Boolean).join(", ");
}

export function photonToPlace(f: PhotonFeature): Place | null {
  const [lng, lat] = f.geometry?.coordinates ?? [];
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const p = f.properties ?? {};
  const name = p.name || addressLine(p) || p.district || p.locality;
  if (!name) return null;
  const area = [p.name ? addressLine(p) : null, p.locality, p.district, p.city ?? p.county].filter((x, i, a): x is string => Boolean(x) && x !== name && a.indexOf(x) === i);
  return {
    id: `osm:${p.osm_type ?? "X"}${p.osm_id ?? `${lat.toFixed(5)},${lng.toFixed(5)}`}`,
    name,
    secondary: area.slice(0, 2).join(", ") || "Bengaluru",
    category: photonCategory(f),
    location: { lat, lng },
    source: "osm",
  };
}

/** Same place twice (Photon returns a building and its node, say): keep the first within ~60 m of a same-named one. */
export function dedupePlaces(places: Place[]): Place[] {
  const out: Place[] = [];
  for (const p of places) {
    const dup = out.some((q) => q.name.toLowerCase() === p.name.toLowerCase() && Math.abs(q.location.lat - p.location.lat) < 0.0006 && Math.abs(q.location.lng - p.location.lng) < 0.0006);
    if (!dup) out.push(p);
  }
  return out;
}

export async function photonSearch(q: string, opts: { near?: LatLng; limit?: number; signal?: AbortSignal; fetchImpl?: typeof fetch } = {}): Promise<Place[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const qs = new URLSearchParams({ q: term, limit: String(opts.limit ?? 8), bbox: BENGALURU_PHOTON_BBOX, lang: "en" });
  if (opts.near) { qs.set("lat", opts.near.lat.toFixed(4)); qs.set("lon", opts.near.lng.toFixed(4)); }
  const res = await (opts.fetchImpl ?? fetch)(`${PHOTON_URL}/api/?${qs}`, { signal: opts.signal });
  if (!res.ok) throw new Error(`Photon ${res.status}`);
  const json = (await res.json()) as { features?: PhotonFeature[] };
  return dedupePlaces((json.features ?? []).map(photonToPlace).filter((p): p is Place => p !== null));
}

/** Neighbourhood name for a point, or null. */
export async function photonReverse(at: LatLng, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const qs = new URLSearchParams({ lat: at.lat.toFixed(5), lon: at.lng.toFixed(5), lang: "en" });
  const res = await fetchImpl(`${PHOTON_URL}/reverse?${qs}`);
  if (!res.ok) return null;
  const json = (await res.json()) as { features?: PhotonFeature[] };
  const p = json.features?.[0]?.properties;
  return p ? p.district || p.locality || p.name || p.city || null : null;
}
