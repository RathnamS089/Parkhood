/**
 * Destination search: restaurants, offices, hospitals, metro stations,
 * shopping areas, addresses and landmarks.
 * - With NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: Google Places API (New) autocomplete
 *   + place details, biased to Bengaluru. Restrict the key to this site's
 *   HTTP referrers in Google Cloud.
 * - Without it: Photon, a free OpenStreetMap search (no key), with the
 *   curated offline Bengaluru list first and as the fallback when Photon
 *   can't be reached. Set NEXT_PUBLIC_PLACES_SEARCH=offline to stay offline.
 */
import { DEFAULT_CENTER, GOOGLE_MAPS_API_KEY, hasGoogleMaps } from "@shared/driver/config";
import type { LatLng, Place, PlaceCategory } from "@shared/driver/types";
import { PLACES, haversine, searchPlaces, type PlaceKind } from "@shared/content/places";
import { dedupePlaces, photonReverse, photonSearch } from "@shared/lib/photon";
import { ServiceError } from "./errors";
import { readJSON, writeJSON } from "./storage";

const KIND_TO_CATEGORY: Record<PlaceKind, PlaceCategory> = {
  metro: "metro", hospital: "hospital", mall: "shopping", office: "office", landmark: "landmark",
  area: "area", station: "landmark", college: "landmark", restaurant: "restaurant",
};

export interface PlacesService {
  readonly source: "google" | "osm" | "offline";
  autocomplete(q: string, near?: LatLng): Promise<Place[]>;
  /** Resolve a suggestion to coordinates (Google needs a details call). */
  resolve(place: Place): Promise<Place>;
  reverse(loc: LatLng): Promise<string>;
  popular(category?: PlaceCategory): Place[];
}

const offlineId = (name: string) => `offline:${name}`;
const fromGazetteer = (p: (typeof PLACES)[number]): Place => ({
  id: offlineId(p.name), name: p.name, secondary: "Bengaluru", category: KIND_TO_CATEGORY[p.kind], location: { lat: p.lat, lng: p.lng }, source: "offline",
});

export const offlinePlaces: PlacesService = {
  source: "offline",
  async autocomplete(q) {
    return searchPlaces(q, 8).map(fromGazetteer);
  },
  async resolve(p) {
    return p;
  },
  async reverse(loc) {
    let best = PLACES[0], d = Infinity;
    for (const p of PLACES) {
      const x = haversine(loc, p);
      if (x < d) { d = x; best = p; }
    }
    return d < 3000 ? `Near ${best.name}` : "Bengaluru";
  },
  popular(category) {
    const pick = category ? PLACES.filter((p) => KIND_TO_CATEGORY[p.kind] === category) : PLACES.filter((p) => ["metro", "hospital", "mall", "restaurant", "office"].includes(p.kind));
    return pick.slice(0, 6).map(fromGazetteer);
  },
};

const GOOGLE_TYPES: [RegExp, PlaceCategory][] = [
  [/restaurant|cafe|food|bakery|meal/, "restaurant"], [/hospital|doctor|health|clinic/, "hospital"],
  [/subway|transit|train|metro/, "metro"], [/shopping|mall|store|market/, "shopping"],
  [/corporate|office|establishment/, "office"], [/street_address|premise|route|subpremise/, "address"],
  [/locality|sublocality|neighborhood/, "area"],
];
const categoryOf = (types: string[] = []) => GOOGLE_TYPES.find(([re]) => types.some((t) => re.test(t)))?.[1] ?? "landmark";

let sessionToken = "";
const newToken = () => (sessionToken = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()));

export const googlePlaces: PlacesService = {
  source: "google",
  async autocomplete(q, near = DEFAULT_CENTER) {
    if (!q.trim()) return [];
    if (!sessionToken) newToken();
    const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY },
      body: JSON.stringify({ input: q, sessionToken, includedRegionCodes: ["in"], locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 30000 } } }),
    });
    if (!res.ok) throw new ServiceError("Place search is unavailable right now.", "unavailable", res.status);
    const json = (await res.json()) as { suggestions?: { placePrediction?: { placeId: string; types?: string[]; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } }; text?: { text: string } } }[] };
    return (json.suggestions ?? []).flatMap((s) => s.placePrediction ? [{
      id: s.placePrediction.placeId,
      name: s.placePrediction.structuredFormat?.mainText?.text ?? s.placePrediction.text?.text ?? "Place",
      secondary: s.placePrediction.structuredFormat?.secondaryText?.text ?? null,
      category: categoryOf(s.placePrediction.types), location: { lat: 0, lng: 0 }, source: "google" as const,
    }] : []);
  },
  async resolve(p) {
    if (p.source !== "google" || (p.location.lat && p.location.lng)) return p;
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(p.id)}?sessionToken=${sessionToken}`, {
      headers: { "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY, "X-Goog-FieldMask": "id,displayName,formattedAddress,location,types" },
    });
    newToken(); // a details call ends the billing session
    if (!res.ok) throw new ServiceError("Couldn't load that place.", "unavailable", res.status);
    const d = (await res.json()) as { location: { latitude: number; longitude: number }; displayName?: { text: string }; formattedAddress?: string; types?: string[] };
    return { ...p, name: d.displayName?.text ?? p.name, secondary: d.formattedAddress ?? p.secondary, location: { lat: d.location.latitude, lng: d.location.longitude }, category: categoryOf(d.types) };
  },
  async reverse(loc) {
    const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${loc.lat},${loc.lng}&result_type=sublocality|neighborhood|locality&key=${GOOGLE_MAPS_API_KEY}`);
    const json = (await res.json().catch(() => null)) as { results?: { formatted_address: string; address_components: { long_name: string }[] }[] } | null;
    return json?.results?.[0]?.address_components?.[0]?.long_name ?? offlinePlaces.reverse(loc);
  },
  popular: offlinePlaces.popular,
};

/** Curated offline matches first (they know nicknames like "bsk"), then OpenStreetMap results. */
export const osmPlaces: PlacesService = {
  source: "osm",
  async autocomplete(q, near = DEFAULT_CENTER) {
    const local = await offlinePlaces.autocomplete(q);
    const remote = await photonSearch(q, { near, limit: 8 }).catch(() => null);
    if (!remote) return local;
    return dedupePlaces([...local.slice(0, 3), ...remote]).slice(0, 8);
  },
  async resolve(p) {
    return p;
  },
  async reverse(loc) {
    const name = await photonReverse(loc).catch(() => null);
    return name ?? offlinePlaces.reverse(loc);
  },
  popular: offlinePlaces.popular,
};

const OFFLINE_ONLY = process.env.NEXT_PUBLIC_PLACES_SEARCH === "offline";
export const placesService: PlacesService = hasGoogleMaps ? googlePlaces : OFFLINE_ONLY ? offlinePlaces : osmPlaces;

/* Recent searches stay on this device (no account data). */
export interface RecentSearch { place: Place; at: string }
const RECENT_KEY = "parkfee.recent-searches";
export const recentSearches = {
  list(): RecentSearch[] {
    return readJSON<RecentSearch[]>(RECENT_KEY, []);
  },
  add(place: Place) {
    const next = [{ place, at: new Date().toISOString() }, ...this.list().filter((r) => r.place.id !== place.id)].slice(0, 6);
    writeJSON(RECENT_KEY, next);
    return next;
  },
  clear() {
    writeJSON(RECENT_KEY, []);
  },
};
