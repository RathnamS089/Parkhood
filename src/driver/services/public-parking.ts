/**
 * Real public parking lots near a destination, from OpenStreetMap via this
 * app's /api/public-parking route (same in mock and shared mode). Not
 * bookable; OSM has no live occupancy, so the UI never calls a lot free.
 */
import type { LatLng } from "@/driver/types";
import type { PublicLot } from "@/lib/osm-parking";

export type { PublicLot };
export interface PublicLotsResponse {
  lots: PublicLot[];
  source: "database" | "snapshot" | "live" | "unavailable";
  attribution: { text: string; url: string };
}

export const publicParkingService = {
  async near(at: LatLng, radiusM = 1500, limit = 20): Promise<PublicLotsResponse> {
    const qs = new URLSearchParams({ lat: at.lat.toFixed(5), lng: at.lng.toFixed(5), radius_m: String(Math.round(Math.min(Math.max(radiusM, 100), 5000))), limit: String(limit) });
    const res = await fetch(`/api/public-parking?${qs}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Public parking lookup failed (${res.status})`);
    const json = (await res.json()) as { data: PublicLotsResponse };
    return json.data;
  },
};
