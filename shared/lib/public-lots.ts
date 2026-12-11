/**
 * The public_lots table (supabase/migrations/20261211000014_public_lots.sql
 * and 000015_public_lot_photos.sql): turning OpenStreetMap lots into rows,
 * rows back into lots, and choosing the Mapillary street photos taken at a
 * lot's exact location.
 *
 * Only type imports here, so backend/scripts/seed-public-lots.mjs can import this
 * file directly with Node's TypeScript support.
 */
import type { LotPhoto, PublicLot } from "./osm-parking";

export const MAPILLARY_GRAPH = "https://graph.mapillary.com";
export const MAPILLARY_ATTRIBUTION = "© Mapillary contributors, CC BY-SA 4.0";
export const MAPILLARY_LICENCE_URL = "https://creativecommons.org/licenses/by-sa/4.0/";
/** Supabase Storage bucket the seed script copies lot photos into (public read). */
export const LOT_PHOTO_BUCKET = "public-lot-photos";
/** How far from a lot a street photo may be and still count as a picture of it. */
export const PHOTO_MAX_DISTANCE_M = 60;
/** Photos kept per lot. The table allows up to 6. */
export const PHOTOS_PER_LOT = 3;

/** A photo as stored in public_lots.photos. */
export interface StoredLotPhoto {
  id: string;
  /** Object path in the public-lot-photos bucket, e.g. "way-123/456.jpg". */
  path: string;
  creator: string | null;
  captured_at: string | null;
  heading: number | null;
  distance_m: number;
}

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
  photos?: StoredLotPhoto[] | null;
  distance_m?: number;
}

const cut = (s: string | null, n: number) => (s == null ? null : s.slice(0, n));

/** Row to upsert. Leaves the photo columns out so a re-seed never wipes photos already found. */
export function toLotRow(l: PublicLot): Omit<PublicLotRow, "photo_id" | "photo_creator" | "photos" | "distance_m"> & { last_seen_at: string } {
  return {
    id: l.id, name: cut(l.name, 200), vehicle: l.vehicle, layout: l.layout, access: l.access, fee: l.fee,
    capacity: l.capacity, operator: cut(l.operator, 200), opening_hours: cut(l.opening_hours, 300),
    lat: Math.round(l.lat * 1e6) / 1e6, lng: Math.round(l.lng * 1e6) / 1e6, last_seen_at: new Date().toISOString(),
  };
}

/** Public URL of a stored lot photo. */
export function lotPhotoUrl(supabaseUrl: string, path: string) {
  return `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/${LOT_PHOTO_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

const SAFE_PATH = /^(node|way|relation)-[0-9]{1,15}\/[0-9]{1,30}\.jpg$/;

/**
 * Row to lot. Stored photos become Storage URLs (needs the project URL); a
 * lot with only the Mapillary id from the first seed falls back to the
 * /api/public-parking/photo/:id redirect, which needs MAPILLARY_ACCESS_TOKEN.
 */
export function fromLotRow(r: PublicLotRow, supabaseUrl?: string | null): PublicLot {
  const stored = Array.isArray(r.photos) ? r.photos : [];
  let photos: LotPhoto[] = supabaseUrl
    ? stored.filter((p) => p && /^[0-9]{1,30}$/.test(String(p.id)) && SAFE_PATH.test(String(p.path))).map((p) => ({
      id: String(p.id), url: lotPhotoUrl(supabaseUrl, p.path), creator: p.creator ?? null,
      captured_at: p.captured_at ?? null, heading: p.heading ?? null, distance_m: p.distance_m ?? null,
    }))
    : [];
  if (!photos.length && r.photo_id) photos = [{ id: r.photo_id, url: `/api/public-parking/photo/${r.photo_id}`, creator: r.photo_creator ?? null }];
  return {
    id: r.id, name: r.name, lat: r.lat, lng: r.lng, vehicle: r.vehicle, layout: r.layout, access: r.access, fee: r.fee,
    capacity: r.capacity, operator: r.operator, opening_hours: r.opening_hours,
    ...(r.distance_m != null ? { distance_m: r.distance_m } : {}),
    photos,
  };
}

type Pt = { lat: number; lng: number };
const rad = (x: number) => (x * Math.PI) / 180;

function metres(a: Pt, b: Pt) {
  const R = 6371000;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Compass bearing from a to b, degrees from north. */
export function bearing(a: Pt, b: Pt) {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const angleGap = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** Mapillary bbox (west,south,east,north) of about ±radius metres around a point. */
export function photoBbox(at: Pt, radiusM = PHOTO_MAX_DISTANCE_M) {
  const dLat = radiusM / 111_320, dLng = radiusM / (111_320 * Math.cos((at.lat * Math.PI) / 180));
  return [at.lng - dLng, at.lat - dLat, at.lng + dLng, at.lat + dLat].map((n) => n.toFixed(6)).join(",");
}

/** URL for Mapillary's image search around a lot. The token goes in the Authorization header, not here. */
export function photoSearchUrl(at: Pt) {
  const fields = "id,computed_geometry,geometry,creator,compass_angle,computed_compass_angle,captured_at,is_pano,thumb_1024_url";
  return `${MAPILLARY_GRAPH}/images?fields=${fields}&limit=100&bbox=${photoBbox(at)}`;
}

export interface MapillaryImage {
  id: string;
  geometry?: { coordinates: [number, number] };
  computed_geometry?: { coordinates: [number, number] };
  creator?: { username?: string };
  compass_angle?: number;
  computed_compass_angle?: number;
  /** Milliseconds since 1970. */
  captured_at?: number;
  is_pano?: boolean;
  thumb_1024_url?: string;
}

export interface PickedPhoto {
  id: string;
  creator: string | null;
  captured_at: string | null;
  heading: number | null;
  distance_m: number;
  /** Mapillary's signed 1024 px picture link, to copy into Storage. Expires, so never stored. */
  thumb_url: string;
}

/** How far off the line to the lot the camera may point and still count as facing it. */
const FACING_DEG = 50;

/**
 * The best street photos of a lot, up to `max`: within PHOTO_MAX_DISTANCE_M,
 * flat (no 360° panoramas), the camera facing the lot first, then the
 * closest and the most recent. Near-duplicates (same spot, same direction)
 * are skipped so the pictures show the lot from different sides.
 */
export function pickLotPhotos(images: MapillaryImage[], lot: Pt, max = PHOTOS_PER_LOT, now = Date.now()): PickedPhoto[] {
  const scored: (PickedPhoto & { score: number; at: Pt })[] = [];
  for (const img of images) {
    const c = img.computed_geometry?.coordinates ?? img.geometry?.coordinates;
    const id = String(img.id);
    if (!c || !/^\d{1,30}$/.test(id) || img.is_pano) continue;
    if (!img.thumb_1024_url?.startsWith("https://")) continue;
    const at = { lat: c[1], lng: c[0] };
    const d = metres(at, lot);
    if (d > PHOTO_MAX_DISTANCE_M) continue;
    const heading = img.computed_compass_angle ?? img.compass_angle ?? null;
    // Standing on the lot, any direction shows it; further out the camera has to point at it.
    const facing = d < 10 || (heading != null && angleGap(heading, bearing(at, lot)) <= FACING_DEG);
    const ageYears = img.captured_at ? Math.max(0, (now - img.captured_at) / 31_557_600_000) : 5;
    scored.push({
      id, creator: img.creator?.username?.slice(0, 100) ?? null,
      captured_at: img.captured_at ? new Date(img.captured_at).toISOString() : null,
      heading: heading == null ? null : Math.round(heading), distance_m: Math.round(d), thumb_url: img.thumb_1024_url,
      score: d + (facing ? 0 : 80) + Math.min(ageYears, 8) * 4, at,
    });
  }
  scored.sort((a, b) => a.score - b.score);
  const out: typeof scored = [];
  for (const p of scored) {
    if (out.length >= max) break;
    const dup = out.some((q) => metres(p.at, q.at) < 6 && (p.heading == null || q.heading == null || angleGap(p.heading, q.heading) < 35));
    if (!dup) out.push(p);
  }
  return out.map((p) => ({ id: p.id, creator: p.creator, captured_at: p.captured_at, heading: p.heading, distance_m: p.distance_m, thumb_url: p.thumb_url }));
}

/** Where a lot's photo goes in the bucket. */
export function lotPhotoPath(lotSlug: string, imageId: string) {
  return `${lotSlug}/${imageId}.jpg`;
}

/** Page for a photo on Mapillary, for the credit link. */
export function photoPageUrl(id: string) {
  return `https://www.mapillary.com/app/?pKey=${encodeURIComponent(id)}`;
}
