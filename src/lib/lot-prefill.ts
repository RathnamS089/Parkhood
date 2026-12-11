/**
 * Turning a real public lot (from OpenStreetMap) into the start of a ParkFee
 * listing. The driver app links "List it" to /host/listings with these query
 * params; the host starts a draft and the location step opens with the pin on
 * that lot and its name as the landmark. Nothing is saved until the host
 * fills in and saves the step, so the params are only a starting point.
 */
import { lotLabel, type PublicLot } from "./osm-parking";

export interface LotPrefill {
  /** "osm:way/123" */
  lotId: string;
  lat: number;
  lng: number;
  name: string;
  capacity: number | null;
}

const LOT_ID = /^osm:(node|way|relation)\/\d{1,15}$/;
// Same box the /api/public-parking route accepts: greater Bengaluru with a margin.
const inBengaluru = (lat: number, lng: number) => lat >= 12.6 && lat <= 13.4 && lng >= 77.2 && lng <= 78.0;

export function lotPrefillParams(lot: PublicLot): URLSearchParams {
  const p = new URLSearchParams({ lot: lot.id, lat: lot.lat.toFixed(6), lng: lot.lng.toFixed(6), name: lotLabel(lot).slice(0, 120) });
  if (lot.capacity) p.set("cap", String(lot.capacity));
  return p;
}

type Params = URLSearchParams | Record<string, string | string[] | undefined>;
const get = (sp: Params, k: string) => {
  const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? null;
};

/** Reads and checks the params; anything malformed gives null, never a half-filled prefill. */
export function parseLotPrefill(sp: Params): LotPrefill | null {
  const lotId = get(sp, "lot");
  if (!lotId || !LOT_ID.test(lotId)) return null;
  const lat = Number(get(sp, "lat")), lng = Number(get(sp, "lng"));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inBengaluru(lat, lng)) return null;
  // Plain text only: drop control characters, collapse spaces, cap the length.
  const name = (get(sp, "name") ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  const cap = Number.parseInt(get(sp, "cap") ?? "", 10);
  return { lotId, lat, lng, name, capacity: Number.isFinite(cap) && cap > 0 && cap < 100_000 ? cap : null };
}

/** Query string to carry the prefill from /host/listings to the new draft's wizard. */
export function prefillQuery(p: LotPrefill | null): string {
  if (!p) return "";
  const q = new URLSearchParams({ lot: p.lotId, lat: String(p.lat), lng: String(p.lng), name: p.name });
  if (p.capacity) q.set("cap", String(p.capacity));
  return `&${q}`;
}
