import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import snapshot from "@backend/content/osm-parking.json";
import { OVERPASS_URL, haversine, lotsNear, overpassQuery, toPublicLots, type OsmElement, type PublicLot } from "@shared/lib/osm-parking";
import { fromLotRow, oneLotPerPhoto, type PublicLotRow } from "@shared/lib/public-lots";

export type LotsSource = "database" | "snapshot" | "live" | "unavailable";

let db: SupabaseClient | null | undefined;
/** Read-only client with the public anon key: public_lots is readable by anyone (RLS). */
function lotsDb(): SupabaseClient | null {
  if (db !== undefined) return db;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  db = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  return db;
}

/** Supabase project URL, for the Storage links of lot photos. */
const photoBase = () => process.env.NEXT_PUBLIC_SUPABASE_URL ?? null;

const LOT_COLUMNS = "id,name,vehicle,layout,access,fee,capacity,operator,opening_hours,lat,lng,photo_id,photo_creator,photos";

/**
 * One lot by id with its photos, for the lot page: the table first, then the
 * snapshot. `from` (the driver's destination) adds the distance.
 */
export async function publicLotById(id: string, from?: { lat: number; lng: number } | null, client: SupabaseClient | null = lotsDb()): Promise<PublicLot | null> {
  let lot: PublicLot | null = null;
  if (client) {
    try {
      const { data, error } = await client.from("public_lots").select(LOT_COLUMNS).eq("id", id).maybeSingle();
      if (!error && data) lot = fromLotRow(data as unknown as PublicLotRow, photoBase());
    } catch { /* fall through to the snapshot */ }
  }
  lot ??= snapshotPublicLots().find((l) => l.id === id) ?? null;
  if (lot && from) lot = { ...lot, distance_m: Math.round(haversine(from, lot)) };
  return lot;
}

/**
 * Lots from the public_lots table (filled by backend/scripts/seed-public-lots.mjs),
 * never showing the same photo on two lots. null when Supabase isn't set up, the table is missing or empty, so the
 * caller falls back to the snapshot or Overpass.
 */
export async function databaseLotsNear(at: { lat: number; lng: number }, radiusM: number, limit: number, client: SupabaseClient | null = lotsDb()): Promise<PublicLot[] | null> {
  if (!client) return null;
  try {
    const { data, error } = await client.rpc("public_lots_near", { p_lat: at.lat, p_lng: at.lng, p_radius_m: radiusM, p_limit: limit });
    if (error || !Array.isArray(data)) return null;
    // Neighbouring lots can share a photo: it stays only on the lot it was taken closest to.
    if (data.length) return oneLotPerPhoto((data as PublicLotRow[]).map((r) => fromLotRow(r, photoBase())));
    // Nothing nearby: only trust that if the table has been seeded at all.
    const { count } = await client.from("public_lots").select("id", { count: "exact", head: true });
    return count ? [] : null;
  } catch {
    return null;
  }
}

let snapshotLots: PublicLot[] | null = null;
/** Lots from backend/content/osm-parking.json (npm run data:osm-parking), parsed once. */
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

/**
 * Public lots near a point: the public_lots table when it has been seeded,
 * else the saved snapshot, else a live Overpass lookup.
 */
export async function publicLotsNear(at: { lat: number; lng: number }, radiusM: number, limit: number, fetchImpl: typeof fetch = fetch, client?: SupabaseClient | null): Promise<{ lots: PublicLot[]; source: LotsSource }> {
  const fromDb = await databaseLotsNear(at, radiusM, limit, client === undefined ? lotsDb() : client);
  if (fromDb) return { lots: fromDb, source: "database" };
  const snap = snapshotPublicLots();
  if (snap.length) return { lots: lotsNear(snap, at, radiusM, limit), source: "snapshot" };
  const lots = await liveLotsAround(at, radiusM, fetchImpl);
  return lots ? { lots: lotsNear(lots, at, radiusM, limit), source: "live" } : { lots: [], source: "unavailable" };
}

/** For tests. */
export function resetPublicLotsCache() {
  live.clear();
  db = undefined;
  snapshotLots = null;
}
