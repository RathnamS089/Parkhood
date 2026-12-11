/**
 * The public_lots table (supabase/migrations/20261211000014_public_lots.sql):
 * turning OpenStreetMap lots into rows, rows back into lots, and finding the
 * closest Mapillary street photo for a lot.
 *
 * Only type imports here, so scripts/seed-public-lots.mjs can import this
 * file directly with Node's TypeScript support.
 */
import type { PublicLot } from "./osm-parking";

export const MAPILLARY_GRAPH = "https://graph.mapillary.com";
export const MAPILLARY_ATTRIBUTION = "© Mapillary contributors, CC BY-SA 4.0";
/** How far from a lot a street photo may be and still count as a picture of it. */
export const PHOTO_MAX_DISTANCE_M = 60;

export interface PublicLotRow {
  id: string;
  name: string | null;
  vehicle: PublicLot["vehicle"];
  layout: PublicLot["layout"];
  access: PublicLot["access"];
  fee: PublicLot["fee"];
  capacity: number | null;
  operator: string | null;
  opening_hours: string | null;
  lat: number;
  lng: number;
  photo_id?: string | null;
  photo_creator?: string | null;
  distance_m?: number;
}

const cut = (s: string | null, n: number) => (s == null ? null : s.slice(0, n));

/** Row to upsert. Leaves the photo columns out so a re-seed never wipes a photo already found. */
export function toLotRow(l: PublicLot): Omit<PublicLotRow, "photo_id" | "photo_creator" | "distance_m"> & { last_seen_at: string } {
  return {
    id: l.id, name: cut(l.name, 200), vehicle: l.vehicle, layout: l.layout, access: l.access, fee: l.fee,
    capacity: l.capacity, operator: cut(l.operator, 200), opening_hours: cut(l.opening_hours, 300),
    lat: Math.round(l.lat * 1e6) / 1e6, lng: Math.round(l.lng * 1e6) / 1e6, last_seen_at: new Date().toISOString(),
  };
}

export function fromLotRow(r: PublicLotRow): PublicLot {
  return {
    id: r.id, name: r.name, lat: r.lat, lng: r.lng, vehicle: r.vehicle, layout: r.layout, access: r.access, fee: r.fee,
    capacity: r.capacity, operator: r.operator, opening_hours: r.opening_hours,
    ...(r.distance_m != null ? { distance_m: r.distance_m } : {}),
    photo: r.photo_id ? { id: r.photo_id, creator: r.photo_creator ?? null } : null,
  };
}

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Mapillary bbox (west,south,east,north) of about ±radius metres around a point. */
export function photoBbox(at: { lat: number; lng: number }, radiusM = PHOTO_MAX_DISTANCE_M) {
  const dLat = radiusM / 111_320, dLng = radiusM / (111_320 * Math.cos((at.lat * Math.PI) / 180));
  return [at.lng - dLng, at.lat - dLat, at.lng + dLng, at.lat + dLat].map((n) => n.toFixed(6)).join(",");
}

/** URL for Mapillary's image search around a lot. The token goes in the Authorization header, not here. */
export function photoSearchUrl(at: { lat: number; lng: number }) {
  return `${MAPILLARY_GRAPH}/images?fields=id,computed_geometry,geometry,creator&limit=20&bbox=${photoBbox(at)}`;
}

export interface MapillaryImage {
  id: string;
  geometry?: { coordinates: [number, number] };
  computed_geometry?: { coordinates: [number, number] };
  creator?: { username?: string };
}

/** The closest image within PHOTO_MAX_DISTANCE_M, or null. */
export function closestPhoto(images: MapillaryImage[], at: { lat: number; lng: number }): { id: string; creator: string | null } | null {
  let best: { id: string; creator: string | null; d: number } | null = null;
  for (const img of images) {
    const c = img.computed_geometry?.coordinates ?? img.geometry?.coordinates;
    if (!c || !/^\d{1,30}$/.test(String(img.id))) continue;
    const d = metres(at, { lat: c[1], lng: c[0] });
    if (d <= PHOTO_MAX_DISTANCE_M && (!best || d < best.d)) best = { id: String(img.id), creator: img.creator?.username?.slice(0, 100) ?? null, d };
  }
  return best && { id: best.id, creator: best.creator };
}

/** Page for a photo on Mapillary, for the credit link. */
export function photoPageUrl(id: string) {
  return `https://www.mapillary.com/app/?pKey=${encodeURIComponent(id)}`;
}
