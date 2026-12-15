/**
 * parkingService: search near a destination, details, recommendations and
 * saved parking. Results never include exact addresses; the backend only
 * returns spaces eligible for the requested interval and vehicle.
 */
import { APP_MODE, DEFAULT_CENTER } from "@shared/driver/config";
import { applyFilters, sortResults } from "@shared/driver/lib/search";
import { serverNow, syncServerClock } from "@shared/driver/lib/time";
import type { LatLng, ParkingDetails, ParkingSummary, SearchFilters, SearchQuery, SortKey } from "@shared/driver/types";
import { ServiceError } from "./errors";
import { request } from "./http";
import { findListing, searchableListings, toDetails, toSummary } from "./mock/engine";
import { linkReady } from "./owner-link";
import { requireUserId } from "./mock/session";
import { latency, load, mutate, suspensionOf, sweep } from "./mock/store";

/**
 * Spaces drivers can see: the demo listings plus live spaces from the host workspace.
 * A host suspended from the admin space has their spaces taken out of search.
 */
const visibleListings = () => {
  const s = load();
  return searchableListings().filter((l) => !suspensionOf(s, l.owner.id));
};

export interface SearchResponse { items: ParkingSummary[]; total: number; server_now: string }

export interface ParkingService {
  search(q: SearchQuery, filters?: SearchFilters, sort?: SortKey): Promise<SearchResponse>;
  get(id: string): Promise<ParkingDetails>;
  recommended(near?: LatLng): Promise<ParkingSummary[]>;
  nearby(near: LatLng, limit?: number): Promise<ParkingSummary[]>;
  saved(): Promise<ParkingSummary[]>;
  savedIds(): Promise<string[]>;
  setSaved(id: string, saved: boolean): Promise<void>;
}

export const mockParking: ParkingService = {
  async search(q, filters = {}, sort = "recommended") {
    await Promise.all([latency(420), linkReady()]);
    const s = load();
    sweep(s);
    const now = Date.now();
    const start = Date.parse(q.starts_at), end = Date.parse(q.ends_at);
    if (!(end > start)) throw new ServiceError("Departure must be after arrival.", "validation", 422);
    const radius = q.radius_m ?? 3000;
    let items = visibleListings().map((l) => toSummary(l, { dest: q.destination.location, start, end, now, s }))
      .filter((p) => (p.distance_m ?? 0) <= radius)
      .filter((p) => !q.vehicle_type || p.vehicle_types.includes(q.vehicle_type));
    // Every space near the place; ones booked for the interval come last (drivers can join their waiting queue).
    items = applyFilters(items, filters);
    const sorted = sortResults(items, sort);
    const ordered = [...sorted.filter((p) => p.availability !== "unavailable"), ...sorted.filter((p) => p.availability === "unavailable")];
    return { items: ordered, total: ordered.length, server_now: new Date(now).toISOString() };
  },
  async get(id) {
    await Promise.all([latency(300), linkReady()]);
    const l = findListing(id);
    if (!l || (l.linked && !l.linked.bookable) || suspensionOf(load(), l.owner.id)) throw new ServiceError("This parking space isn't available any more.", "not_found", 404);
    return toDetails(l, Date.now());
  },
  async recommended(near = DEFAULT_CENTER) {
    await Promise.all([latency(350), linkReady()]);
    const now = Date.now();
    return sortResults(visibleListings().map((l) => toSummary(l, { dest: near, now })).filter((p) => p.verified && (p.rating ?? 0) >= 4.7), "rating").slice(0, 6);
  },
  async nearby(near, limit = 6) {
    await Promise.all([latency(350), linkReady()]);
    const now = Date.now();
    return sortResults(visibleListings().map((l) => toSummary(l, { dest: near, now })), "distance").slice(0, limit);
  },
  async saved() {
    await Promise.all([latency(300), linkReady()]);
    const uid = requireUserId();
    const s = load();
    const now = Date.now();
    return s.saved.filter((x) => x.user_id === uid).flatMap((x) => {
      const l = findListing(x.listing_id);
      return l ? [toSummary(l, { now, s })] : [];
    });
  },
  async savedIds() {
    const uid = load().sessionUserId;
    return uid ? load().saved.filter((x) => x.user_id === uid).map((x) => x.listing_id) : [];
  },
  async setSaved(id, saved) {
    await latency(150);
    const uid = requireUserId();
    mutate((s) => {
      s.saved = s.saved.filter((x) => !(x.user_id === uid && x.listing_id === id));
      if (saved) s.saved.push({ user_id: uid, listing_id: id });
    });
  },
};

export const sharedParking: ParkingService = {
  async search(q, filters = {}, sort = "recommended") {
    const res = await request<SearchResponse>("/driver/parking/search", {
      query: {
        lat: q.destination.location.lat, lng: q.destination.location.lng, q: q.destination.name,
        starts_at: q.starts_at, ends_at: q.ends_at, vehicle_type: q.vehicle_type, radius_m: q.radius_m,
        max_hourly_paise: filters.max_hourly_paise, max_distance_m: filters.max_distance_m, covered: filters.covered,
        cctv: filters.cctv, verified: filters.verified, available_now: filters.available_now, sort,
      },
    });
    syncServerClock(res.server_now);
    return res;
  },
  get: (id) => request<ParkingDetails>(`/driver/parking/${id}`),
  recommended: (near = DEFAULT_CENTER) => request<ParkingSummary[]>("/driver/parking/recommended", { query: { lat: near.lat, lng: near.lng } }),
  nearby: (near, limit = 6) => request<ParkingSummary[]>("/driver/parking/nearby", { query: { lat: near.lat, lng: near.lng, limit } }),
  saved: () => request<ParkingSummary[]>("/driver/saved"),
  savedIds: () => request<string[]>("/driver/saved/ids"),
  async setSaved(id, saved) {
    await request(`/driver/saved/${id}`, { method: saved ? "PUT" : "DELETE" });
  },
};

export const parkingService: ParkingService = APP_MODE === "shared" ? sharedParking : mockParking;
export { serverNow };
