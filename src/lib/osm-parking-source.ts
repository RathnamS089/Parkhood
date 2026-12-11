import "server-only";
import snapshot from "@/content/osm-parking.json";
import { OVERPASS_URL, lotsNear, overpassQuery, toPublicLots, type OsmElement, type PublicLot } from "./osm-parking";

export type LotsSource = "snapshot" | "live" | "unavailable";

let snapshotLots: PublicLot[] | null = null;
/** Lots from src/content/osm-parking.json (npm run data:osm-parking), parsed once. */
export function snapshotPublicLots(): PublicLot[] {
  snapshotLots ??= toPublicLots((snapshot as { elements: OsmElement[] }).elements ?? []);
  return snapshotLots;
}

const LIVE_TTL_MS = 24 * 60 * 60_000;
const live = new Map<string, { at: number; lots: PublicLot[] }>();

/**
 * Lots around a point straight from Overpass, for when no snapshot has been
 * saved yet. Cached per ~1 km cell for a day so the public Overpass server
 * sees at most one call per area per day from each server instance.
 */
export async function liveLotsAround(at: { lat: number; lng: number }, radiusM: number, fetchImpl: typeof fetch = fetch): Promise<PublicLot[] | null> {
  const cell = { lat: Math.round(at.lat * 100) / 100, lng: Math.round(at.lng * 100) / 100 };
  const key = `${cell.lat},${cell.lng}`;
  const hit = live.get(key);
  if (hit && Date.now() - hit.at < LIVE_TTL_MS) return hit.lots;
  try {
    const res = await fetchImpl(OVERPASS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Parkhood/1.0" },
      // The cell centre is up to ~800 m from the point, so fetch a little wider than asked.
      body: new URLSearchParams({ data: overpassQuery({ around: { ...cell, radiusM: Math.min(radiusM + 1000, 6000) } }, 15) }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { elements?: OsmElement[] };
    const lots = toPublicLots(json.elements ?? []);
    live.set(key, { at: Date.now(), lots });
    if (live.size > 500) live.delete(live.keys().next().value!);
    return lots;
  } catch {
    return null;
  }
}

/** Public lots near a point: the saved snapshot when there is one, otherwise a live Overpass lookup. */
export async function publicLotsNear(at: { lat: number; lng: number }, radiusM: number, limit: number, fetchImpl: typeof fetch = fetch): Promise<{ lots: PublicLot[]; source: LotsSource }> {
  const snap = snapshotPublicLots();
  if (snap.length) return { lots: lotsNear(snap, at, radiusM, limit), source: "snapshot" };
  const lots = await liveLotsAround(at, radiusM, fetchImpl);
  return lots ? { lots: lotsNear(lots, at, radiusM, limit), source: "live" } : { lots: [], source: "unavailable" };
}

/** For tests. */
export function resetPublicLotsCache() {
  live.clear();
  snapshotLots = null;
}
