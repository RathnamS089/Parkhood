/**
 * Real public parking lots near a destination, from OpenStreetMap via this
 * app's /api/public-parking route (same in mock and shared mode). Not
 * bookable; OSM has no live occupancy, so the UI never calls a lot free.
 */
import type { LatLng } from "@shared/driver/types";
import type { PublicLot } from "@shared/lib/osm-parking";

export type { PublicLot };
export interface PublicLotsResponse {
  lots: PublicLot[];
  source: "database" | "snapshot" | "live" | "unavailable";
  attribution: { text: string; url: string };
}

export interface PublicLotResponse {
  lot: PublicLot;
  attribution: { text: string; url: string };
}

export const publicParkingService = {
  /** One lot with its photos. `from` (the destination) adds the distance. Null when there's no such lot. */
  async get(slug: string, from?: LatLng | null): Promise<PublicLotResponse | null> {
    const qs = new URLSearchParams({ slug });
    if (from) { qs.set("lat", from.lat.toFixed(5)); qs.set("lng", from.lng.toFixed(5)); }
    const res = await fetch(`/api/public-parking/lot?${qs}`, { headers: { Accept: "application/json" } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Couldn't load this parking lot (${res.status})`);
    return ((await res.json()) as { data: PublicLotResponse }).data;
  },

  async near(at: LatLng, radiusM = 1500, limit = 20): Promise<PublicLotsResponse> {
    const qs = new URLSearchParams({ lat: at.lat.toFixed(5), lng: at.lng.toFixed(5), radius_m: String(Math.round(Math.min(Math.max(radiusM, 100), 5000))), limit: String(limit) });
    const res = await fetch(`/api/public-parking?${qs}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Public parking lookup failed (${res.status})`);
    const json = (await res.json()) as { data: PublicLotsResponse };
    return json.data;
  },
};
