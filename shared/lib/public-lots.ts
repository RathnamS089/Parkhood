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
  /** Missing means Mapillary. */
  source?: "mapillary" | "commons";
  page_url?: string | null;
  licence?: string | null;
  licence_url?: string | null;
  /** Pixel width of the stored copy. */
  width?: number | null;
  /** True when the stored copy was enlarged with an AI upscaler (Real-ESRGAN). */
  upscaled?: boolean;
  /**
   * Commons photos only: the COMMONS_RULES version the photo passed. Photos
   * without it were picked by the first, looser fallback (insects, food, a
   * scooter...) and are never shown.
   */
  vetted?: number;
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

const SAFE_PATH = /^(node|way|relation)-[0-9]{1,15}\/(commons-)?[0-9]{1,30}\.jpg$/;
const SAFE_PAGE = /^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^\s"<>]{1,300}$/;
const SAFE_LICENCE_URL = /^https:\/\/creativecommons\.org\/[^\s"<>]{1,200}$/;

/** True for a stored photo the app may show: every Mapillary photo, and Commons photos that passed the current rules. */
export function showablePhoto(p: Pick<StoredLotPhoto, "source" | "vetted">) {
  return p.source !== "commons" || (typeof p.vetted === "number" && p.vetted >= COMMONS_RULES);
}

/**
 * Row to lot. Stored photos become Storage URLs (needs the project URL); a
 * lot with only the Mapillary id from the first seed falls back to the
 * /api/public-parking/photo/:id redirect, which needs MAPILLARY_ACCESS_TOKEN.
 * Commons photos from before the street-scene check are left out.
 */
export function fromLotRow(r: PublicLotRow, supabaseUrl?: string | null): PublicLot {
  const stored = (Array.isArray(r.photos) ? r.photos : []).filter((p) => p && showablePhoto(p));
  let photos: LotPhoto[] = supabaseUrl
    ? stored.filter((p) => p && /^[0-9]{1,30}$/.test(String(p.id)) && SAFE_PATH.test(String(p.path))).map((p): LotPhoto => {
      const base: LotPhoto = {
        id: String(p.id), url: lotPhotoUrl(supabaseUrl, p.path), creator: p.creator ?? null,
        captured_at: p.captured_at ?? null, heading: p.heading ?? null, distance_m: p.distance_m ?? null,
      };
      if (p.upscaled === true) base.upscaled = true;
      if (p.source !== "commons") return base;
      return {
        ...base, source: "commons",
        page_url: typeof p.page_url === "string" && SAFE_PAGE.test(p.page_url) ? p.page_url : null,
        licence: typeof p.licence === "string" ? p.licence.slice(0, 40) : null,
        licence_url: typeof p.licence_url === "string" && SAFE_LICENCE_URL.test(p.licence_url) ? p.licence_url : null,
      };
    })
    : [];
  if (!photos.length && r.photo_id) photos = [{ id: r.photo_id, url: `/api/public-parking/photo/${r.photo_id}`, creator: r.photo_creator ?? null }];
  return {
    id: r.id, name: r.name, lat: r.lat, lng: r.lng, vehicle: r.vehicle, layout: r.layout, access: r.access, fee: r.fee,
    capacity: r.capacity, operator: r.operator, opening_hours: r.opening_hours,
    ...(r.distance_m != null ? { distance_m: r.distance_m } : {}),
    photos,
  };
}

/** One key per picture across both sources, for "never the same photo on two lots". */
export const photoKey = (p: { id: string; source?: "mapillary" | "commons" | null }) => `${p.source ?? "mapillary"}:${p.id}`;

/**
 * Neighbouring lots can have been given the same photo. Each photo stays on
 * the one lot it was taken closest to (the first listed on a tie) and is
 * dropped from the others, which then show their next photo or none.
 */
export function oneLotPerPhoto<T extends { photos: LotPhoto[] }>(lots: T[]): T[] {
  const owner = new Map<string, { at: number; d: number }>();
  lots.forEach((l, at) => {
    for (const p of l.photos) {
      const k = photoKey(p), d = p.distance_m ?? Number.MAX_SAFE_INTEGER, cur = owner.get(k);
      if (!cur || d < cur.d) owner.set(k, { at, d });
    }
  });
  return lots.map((l, at) => {
    const photos = l.photos.filter((p) => owner.get(photoKey(p))?.at === at);
    return photos.length === l.photos.length ? l : { ...l, photos };
  });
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
  const fields = "id,computed_geometry,geometry,creator,compass_angle,computed_compass_angle,captured_at,is_pano,thumb_1024_url,thumb_2048_url";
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
  thumb_2048_url?: string;
}

export interface PickedPhoto {
  id: string;
  creator: string | null;
  captured_at: string | null;
  heading: number | null;
  distance_m: number;
  /** Mapillary's signed picture link (2048 px when there is one, else 1024 px), to copy into Storage. Expires, so never stored. */
  thumb_url: string;
  /** The 1024 px link, to fall back on if the 2048 px copy can't be stored. */
  thumb_small_url: string;
  /** Width of thumb_url in pixels. */
  width: number;
}

/** How far off the line to the lot the camera may point and still count as facing it. */
const FACING_DEG = 50;

/**
 * The best street photos of a lot, up to `max`: within PHOTO_MAX_DISTANCE_M,
 * flat (no 360° panoramas), the camera facing the lot first, then the
 * closest and the most recent. Near-duplicates (same spot, same direction)
 * are skipped so the pictures show the lot from different sides. Photos in
 * `taken` (keys from photoKey) already belong to another lot and are skipped.
 */
export function pickLotPhotos(images: MapillaryImage[], lot: Pt, max = PHOTOS_PER_LOT, now = Date.now(), taken?: ReadonlySet<string>): PickedPhoto[] {
  const scored: (PickedPhoto & { score: number; at: Pt })[] = [];
  for (const img of images) {
    const c = img.computed_geometry?.coordinates ?? img.geometry?.coordinates;
    const id = String(img.id);
    if (!c || !/^\d{1,30}$/.test(id) || img.is_pano) continue;
    if (taken?.has(photoKey({ id, source: "mapillary" }))) continue; // already another lot's photo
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
      heading: heading == null ? null : Math.round(heading), distance_m: Math.round(d),
      thumb_url: img.thumb_2048_url?.startsWith("https://") ? img.thumb_2048_url : img.thumb_1024_url,
      thumb_small_url: img.thumb_1024_url, width: img.thumb_2048_url?.startsWith("https://") ? 2048 : 1024,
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
  return out.map((p) => ({
    id: p.id, creator: p.creator, captured_at: p.captured_at, heading: p.heading, distance_m: p.distance_m,
    thumb_url: p.thumb_url, thumb_small_url: p.thumb_small_url, width: p.width,
  }));
}

/** Where a lot's photo goes in the bucket. */
export function lotPhotoPath(lotSlug: string, imageId: string) {
  return `${lotSlug}/${imageId}.jpg`;
}

/** Page for a photo on Mapillary, for the credit link. */
export function photoPageUrl(id: string) {
  return `https://www.mapillary.com/app/?pKey=${encodeURIComponent(id)}`;
}

/* ---------------------------------------------------------------------------
 * Mapillary answers
 * ------------------------------------------------------------------------- */

/**
 * What a Mapillary search answer means for the seed script.
 * Mapillary sends HTTP 403 both for a bad token and when the app or the
 * machine has made too many requests ("Application request limit reached",
 * in the www-authenticate header or the body, sometimes as an HTML login
 * page). Only a bad token should stop the script.
 */
export type MapillaryVerdict = "ok" | "rate_limited" | "bad_token" | "retry" | "skip";

export function mapillaryVerdict(status: number, wwwAuthenticate: string | null, body: string, contentType: string | null = null): MapillaryVerdict {
  const html = /text\/html/i.test(contentType ?? "") || /^\s*<(!doctype|html)/i.test(body.slice(0, 200));
  if (status >= 200 && status < 300) return html ? "rate_limited" : "ok";
  const text = `${wwwAuthenticate ?? ""} ${body.slice(0, 2000)}`;
  if (status === 429 || html || /request limit|rate limit|too many|"code"\s*:\s*(4|17|32|613)\b/i.test(text)) return "rate_limited";
  if (status === 401) return "bad_token";
  if (status === 403) return /"code"\s*:\s*190\b|invalid oauth|access token|expired|malformed/i.test(text) ? "bad_token" : "rate_limited";
  if (status >= 500 || status === 408) return "retry";
  return "skip";
}

/* ---------------------------------------------------------------------------
 * Wikimedia Commons fallback, for lots Mapillary has no photo of
 * ------------------------------------------------------------------------- */

export const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
/**
 * Commons dates carry no time zone ("2023:05:01 10:00:00"), so read them as UTC.
 * Otherwise the same photo would get a different date on each computer.
 */
export function commonsDate(text: string): number {
  const iso = text.trim().replace(/^(\d{4}):(\d{2}):(\d{2})/, "$1-$2-$3").replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2");
  if (!/^\d{4}-\d{2}-\d{2}(T|$)/.test(iso)) return NaN; // "circa 1990" and the like
  const zoned = /T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(iso) ? `${iso}Z` : iso;
  return Date.parse(zoned);
}

/**
 * How far from a lot a Commons photo may be. Commons is searched by where a
 * photo was taken, and most photos near a lot are of something else, so a
 * photo has to say what it shows (see commonsScene): one of parking may be up
 * to 200 m away, one of a street at most 80 m.
 */
export const COMMONS_MAX_DISTANCE_M = 200;
export const COMMONS_STREET_DISTANCE_M = 80;
/**
 * Version of the rules a Commons photo must pass to be shown. Bump it when the
 * rules get stricter: stored photos from older rules are then hidden until
 * `npm run data:seed-lots -- --redo-commons` checks them again.
 */
export const COMMONS_RULES = 2;
/** Width asked of Commons. It only scales down, so a smaller original comes back at its own size. */
export const COMMONS_WIDTH = 2048;
/** Narrower photos are left out: too small to show well even after upscaling. */
export const COMMONS_MIN_WIDTH = 640;

/** Commons geosearch for photos (File: pages) around a lot, with licence details and a link at most 2048 px wide. */
export function commonsSearchUrl(at: Pt, radiusM = COMMONS_MAX_DISTANCE_M) {
  const q = new URLSearchParams({
    action: "query", format: "json", formatversion: "2", generator: "geosearch",
    ggscoord: `${at.lat.toFixed(6)}|${at.lng.toFixed(6)}`, ggsradius: String(radiusM), ggsnamespace: "6", ggslimit: "30",
    prop: "imageinfo|coordinates", iiprop: "url|size|mime|extmetadata",
    iiextmetadatafilter: "LicenseShortName|LicenseUrl|Artist|Credit|DateTimeOriginal|Restrictions|ImageDescription|ObjectName|Categories",
    iiurlwidth: String(COMMONS_WIDTH), maxlag: "5",
  });
  return `${COMMONS_API}?${q}`;
}

interface CommonsMeta { value?: unknown }
export interface CommonsPage {
  pageid?: number;
  title?: string;
  coordinates?: { lat: number; lon: number }[];
  imageinfo?: {
    url?: string; descriptionurl?: string; thumburl?: string; thumbwidth?: number; thumbheight?: number;
    width?: number; height?: number; mime?: string;
    extmetadata?: Record<string, CommonsMeta | undefined>;
  }[];
}

export interface PickedCommonsPhoto {
  id: string;
  title: string;
  /** What it shows, from its title, description and categories. */
  scene: "parking" | "street";
  creator: string | null;
  captured_at: string | null;
  distance_m: number;
  page_url: string;
  licence: string;
  licence_url: string | null;
  /** Link to the picture, at most 2048 px wide. */
  thumb_url: string;
  width: number;
}

const metaText = (m?: CommonsMeta) => (typeof m?.value === "string" ? m.value : "");

/** Commons artist fields are HTML: keep the words. */
export function plainText(html: string, max = 100): string | null {
  const t = html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
  return t.slice(0, max) || null;
}

/** Free licences the app can show with a credit line: CC0, public domain, CC BY and CC BY-SA. Never NC or ND. */
export function commonsLicenceOk(shortName: string) {
  const n = shortName.toLowerCase().trim();
  if (/\b(nc|nd)\b|non-?commercial|no ?deriv|fair use|copyright/.test(n)) return false;
  return /^cc0\b|^public domain\b|^pd(\b|-)|^cc[ -]by(-sa)?[ -]\d/.test(n);
}

/** Words in a file name that say it isn't a street view of the place. */
const NOT_A_STREET = /\b(map|logo|locator|diagram|plan|chart|svg|icon|flag|seal|emblem|portrait|selfie|signature|document|scan)\b/i;
/** A photo of parking: the best kind of Commons photo for a lot. */
const PARKING = /\b(parking|car ?parks?|parking (lots?|garages?|areas?)|multi-?level car ?park)\b/i;
/** A photo of a street or a place on one, where a lot would be in view. */
const STREET = new RegExp([
  String.raw`roads?|streets?|lanes?|avenues?|boulevards?|highways?|expressways?|tollways?|ring road`,
  String.raw`junctions?|intersections?|interchanges?|crossroads?|circles?|signals?|traffic|flyovers?|overpass(es)?|underpass(es)?|grade separators?`,
  String.raw`metro|viaducts?|railway stations?|train stations?|bus (stands?|stops?|stations?|depots?|terminals?|terminus)`,
  String.raw`sidewalks?|footpaths?|pavements?|\d+(st|nd|rd|th) (cross|main)`,
].map((s) => `\\b(${s})\\b`).join("|"), "i");
/**
 * Close-ups of something else, even when the title or a category names a
 * street ("Street food in Bengaluru", "Butterfly by the road"): animals,
 * plants, food and drink, people's portraits, insides of buildings.
 */
const OTHER_SUBJECT = new RegExp(`\\b(${[
  String.raw`insects?|beetles?|butterfl(y|ies)|moths?|caterpillars?|spiders?|ants?|bees?|wasps?|aphids?|bugs?|dragonfl(y|ies)|lepidoptera|coleoptera|arthropods?`,
  String.raw`birds?|animals?|mammals?|reptiles?|lizards?|snakes?|frogs?|dogs?|cats?|cows?|cattle|monkeys?|squirrels?|fauna|wildlife|species`,
  String.raw`flowers?|blooms?|blossoms?|leaf|leaves|plants?|fung(i|us)|mushrooms?|flora`,
  String.raw`food|foods|cuisine|dish(es)?|snacks?|meals?|drinks?|coffee|tea|chai|beverages?|fruits?|vegetables?|desserts?|sweets`,
  String.raw`portraits?|selfies?|headshots?|baristas?|interiors?|inside|indoors?`,
].join("|")})\\b`, "i");

/** What a Commons photo shows, from its title, description and categories: parking, a street, or neither (null). */
export function commonsScene(page: Pick<CommonsPage, "title" | "imageinfo">): "parking" | "street" | null {
  const meta = page.imageinfo?.[0]?.extmetadata ?? {};
  const words = [page.title ?? "", metaText(meta.ObjectName), plainText(metaText(meta.ImageDescription), 500) ?? "", metaText(meta.Categories).replace(/\|/g, " ; ")]
    .join(" ; ").replace(/^File:/, "").replace(/[_-]+/g, " ");
  if (NOT_A_STREET.test(page.title ?? "") || OTHER_SUBJECT.test(words)) return null;
  if (PARKING.test(words)) return "parking";
  return STREET.test(words) ? "street" : null;
}

/**
 * The best Commons photos of a lot, up to `max`: JPEG photos under a free
 * licence, at least COMMONS_MIN_WIDTH wide, that say they show parking
 * (within COMMONS_MAX_DISTANCE_M) or a street (within
 * COMMONS_STREET_DISTANCE_M). Parking first, then the closest, with bigger
 * pictures winning among close ones. Photos in `taken` already belong to
 * another lot.
 */
export function pickCommonsPhotos(answer: { query?: { pages?: CommonsPage[] | Record<string, CommonsPage> } } | null, lot: Pt, max = PHOTOS_PER_LOT, taken?: ReadonlySet<string>): PickedCommonsPhoto[] {
  const raw = answer?.query?.pages;
  const pages = Array.isArray(raw) ? raw : raw ? Object.values(raw) : [];
  const out: (PickedCommonsPhoto & { score: number })[] = [];
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    const c = p.coordinates?.[0];
    if (!info || !c || typeof p.pageid !== "number" || !p.title) continue;
    if (info.mime !== "image/jpeg") continue;
    if (taken?.has(photoKey({ id: String(p.pageid), source: "commons" }))) continue;
    const scene = commonsScene(p);
    if (!scene) continue; // a beetle, a plate of food, a scooter...: not a picture of the lot or its street
    const meta = info.extmetadata ?? {};
    const licence = plainText(metaText(meta.LicenseShortName), 40);
    if (!licence || !commonsLicenceOk(licence) || metaText(meta.Restrictions).trim()) continue;
    const thumb = info.thumburl ?? info.url;
    const width = info.thumburl ? info.thumbwidth ?? 0 : info.width ?? 0;
    if (!thumb?.startsWith("https://upload.wikimedia.org/") || width < COMMONS_MIN_WIDTH) continue;
    if ((info.height ?? 0) > (info.width ?? 0) * 1.6) continue; // tall slivers don't fill a 4:3 card
    const d = metres({ lat: c.lat, lng: c.lon }, lot);
    if (d > (scene === "parking" ? COMMONS_MAX_DISTANCE_M : COMMONS_STREET_DISTANCE_M)) continue;
    const licenceUrl = metaText(meta.LicenseUrl).replace(/^http:/, "https:");
    const date = plainText(metaText(meta.DateTimeOriginal), 40);
    const when = date ? commonsDate(date) : NaN;
    out.push({
      id: String(p.pageid), title: p.title, scene, creator: plainText(metaText(meta.Artist)) ?? plainText(metaText(meta.Credit)),
      captured_at: Number.isNaN(when) ? null : new Date(when).toISOString(), distance_m: Math.round(d),
      page_url: info.descriptionurl?.startsWith("https://commons.wikimedia.org/wiki/File:") ? info.descriptionurl : commonsPageUrl(p.title),
      licence, licence_url: /^https:\/\/creativecommons\.org\//.test(licenceUrl) ? licenceUrl : null,
      thumb_url: thumb, width,
      score: (scene === "parking" ? 0 : 1000) + d - Math.min(width, COMMONS_WIDTH) / 40,
    });
  }
  out.sort((a, b) => a.score - b.score);
  return out.slice(0, max).map(({ score: _score, ...p }) => p);
}

/** Commons page of a file title. */
export function commonsPageUrl(title: string) {
  return `https://commons.wikimedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%3A/gi, ":")}`;
}

/** Where a Commons photo of a lot goes in the bucket. */
export function commonsPhotoPath(lotSlug: string, pageId: string) {
  return `${lotSlug}/commons-${pageId}.jpg`;
}
