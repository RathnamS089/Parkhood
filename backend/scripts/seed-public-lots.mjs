#!/usr/bin/env node
/**
 * Put every public parking lot in Bengaluru into Supabase (table public_lots),
 * then take street photos of each lot at its exact location: up to 3 Mapillary
 * photos within 60 m, the camera facing the lot first, copied into the
 * public-lot-photos Storage bucket so the app shows them without a map and
 * without Mapillary's expiring links. Photos are copied at 2048 px where
 * Mapillary has them.
 *
 * Lots Mapillary has no photo of get freely licensed photos from Wikimedia
 * Commons (CC0, public domain, CC BY, CC BY-SA), each credited in the app,
 * but only photos whose title, description or categories say they show
 * parking (within 200 m) or a street (within 80 m): most Commons photos near
 * a lot are of insects, food or buildings, not the lot. A photo is only ever
 * given to one lot. With --upscale, photos narrower than 2048 px are
 * enlarged with Real-ESRGAN (AI upscaling) before they're stored.
 *
 * If Mapillary starts refusing requests (its rate limit answers HTTP 403),
 * the script waits and tries again, and if the limit holds it stops cleanly:
 * lots already done are saved and the rest are picked up on the next run.
 *
 *   npm run data:seed-lots                    # fetch lots from the Overpass API
 *   npm run data:seed-lots -- --snapshot      # use backend/content/osm-parking.json
 *   npm run data:seed-lots -- --from FILE     # use an Overpass JSON export (overpass-turbo.eu)
 *   npm run data:seed-lots -- --no-photos     # skip the Mapillary step
 *   npm run data:seed-lots -- --max-photos 500 --recheck-photos
 *   npm run data:seed-lots -- --photos-per-lot 5      # up to 6
 *   npm run data:seed-lots -- --no-commons    # Mapillary only, no Wikimedia Commons fallback
 *   npm run data:seed-lots -- --redo-commons  # check every lot's Commons photos again with today's rules,
 *                                             # drop the ones that fail (and their files); lots aren't refetched
 *   npm run data:seed-lots -- --upscale       # enlarge small photos with Real-ESRGAN (needs realesrgan-ncnn-vulkan)
 *   npm run data:seed-lots -- --report FILE   # where to list lots left without a photo (JSON)
 *
 * Needs (from .env.local or the environment):
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (writes the table; keep the key secret)
 *   MAPILLARY_ACCESS_TOKEN                               (optional, for Mapillary photos)
 *   REALESRGAN_BIN                                       (optional, path to realesrgan-ncnn-vulkan for --upscale)
 * and the migrations 20261211000014_public_lots.sql,
 * 20261211000015_public_lot_photos.sql (makes the bucket) and
 * 20261216000019_lot_photo_fallback.sql (bigger photos, revisits lots without one) applied.
 *
 * Re-running is safe: lots are upserted by OpenStreetMap id and photos already
 * found are kept. Data © OpenStreetMap contributors (ODbL); photos © Mapillary
 * contributors (CC BY-SA 4.0) and the Wikimedia Commons authors named on each
 * photo. Needs Node 22.18+.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BENGALURU_BBOX, OVERPASS_URL, lotSlug, overpassQuery, toPublicLots } from "../../shared/lib/osm-parking.ts";
import {
  COMMONS_RULES, LOT_PHOTO_BUCKET, PHOTOS_PER_LOT, commonsPhotoPath, commonsSearchUrl, lotPhotoPath, mapillaryVerdict, photoKey,
  pickCommonsPhotos, pickLotPhotos, photoSearchUrl, showablePhoto, toLotRow,
} from "../../shared/lib/public-lots.ts";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const MAPILLARY = process.env.MAPILLARY_ACCESS_TOKEN;
const redoCommons = flag("--redo-commons");
if (redoCommons && (flag("--no-commons") || flag("--no-photos"))) {
  console.error("--redo-commons checks Commons photos, so it can't go with --no-commons or --no-photos.");
  process.exit(1);
}
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (in .env.local or the environment).");
  process.exit(1);
}
const rest = (path, init = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...init.headers },
});

// 1. Lots from OpenStreetMap (not with --redo-commons, which only fixes photos).
if (redoCommons) console.log("Checking the Commons photos already stored again (the lots themselves aren't refetched)…");
else await saveLots();
async function saveLots() {
  let elements;
  if (opt("--from")) {
    elements = JSON.parse(await readFile(opt("--from"), "utf8")).elements ?? [];
  } else if (flag("--snapshot")) {
    const file = fileURLToPath(new URL("../content/osm-parking.json", import.meta.url));
    elements = JSON.parse(await readFile(file, "utf8")).elements ?? [];
  } else {
    console.log("Asking Overpass for parking lots in Bengaluru (this can take a minute)…");
    const res = await fetch(OVERPASS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Parkhood-data-script/1.0" },
      body: new URLSearchParams({ data: overpassQuery({ bbox: BENGALURU_BBOX }, 120) }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) {
      console.error(`Overpass answered ${res.status}. Wait a minute and try again, or export from overpass-turbo.eu and use --from.`);
      process.exit(1);
    }
    elements = (await res.json()).elements ?? [];
  }
  const lots = toPublicLots(elements);
  if (!lots.length) {
    console.error("No lots found. With --snapshot, fill the snapshot first (npm run data:osm-parking).");
    process.exit(1);
  }

  // 2. Upsert, 500 at a time. Photo columns aren't sent, so existing photos stay.
  for (let i = 0; i < lots.length; i += 500) {
    const batch = lots.slice(i, i + 500).map(toLotRow);
    const res = await rest("public_lots?on_conflict=id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(batch) });
    if (!res.ok) {
      console.error(`Saving lots failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
      console.error("Is the public_lots migration applied to this Supabase project?");
      process.exit(1);
    }
  }
  console.log(`Saved ${lots.length} public lots to Supabase.`);
}

// 3. Street photos for lots not checked yet: Mapillary first, then Wikimedia
// Commons for lots Mapillary has none of, copied into Storage.
if (flag("--no-photos")) process.exit(0);
const useCommons = !flag("--no-commons");
if (!MAPILLARY && !useCommons) {
  console.log("No MAPILLARY_ACCESS_TOKEN and --no-commons, so no photos this time. Lots without a photo show a car or bike tile.");
  process.exit(0);
}
if (!MAPILLARY) console.log("No MAPILLARY_ACCESS_TOKEN: photos come from Wikimedia Commons only this time.");
const max = Number(opt("--max-photos", "2000"));
const perLot = Math.min(6, Math.max(1, Number(opt("--photos-per-lot", String(PHOTOS_PER_LOT)))));
// Every lot with its stored photos. Supabase caps each answer (1000 rows by default), so read in pages.
const all = [];
for (;;) {
  const res = await rest(`public_lots?select=id,name,lat,lng,photos,photo_checked_at&order=id&limit=1000&offset=${all.length}`);
  if (!res.ok) { console.error(`Reading lots failed (${res.status})`); process.exit(1); }
  const page = await res.json();
  all.push(...page);
  if (page.length < 1000) break;
}
const stored = (lot) => (Array.isArray(lot.photos) ? lot.photos : []);
const hasCommons = (lot) => stored(lot).some((p) => p?.source === "commons");
const todo = all.filter(redoCommons ? hasCommons : flag("--recheck-photos") ? () => true : (l) => !l.photo_checked_at).slice(0, max);
const todoIds = new Set(todo.map((l) => l.id));
// A photo goes to one lot only: photos other lots already show are off limits.
const taken = new Set();
for (const lot of all) if (!todoIds.has(lot.id)) for (const p of stored(lot)) if (p && showablePhoto(p)) taken.add(photoKey(p));
console.log(redoCommons
  ? `Checking ${todo.length} lots that have Wikimedia Commons photos (up to ${perLot} photos each)…`
  : `Taking street photos of ${todo.length} lots (up to ${perLot} each)…`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fatal = (message) => Object.assign(new Error(message), { fatal: true });
const USER_AGENT = "Parkhood-data-script/1.1 (https://github.com/RathnamS089/Parkhood)";

// --- Real-ESRGAN upscaling (optional) -------------------------------------
const run = promisify(execFile);
const UPSCALE_TO = 2048;
let upscaler = null;
if (flag("--upscale")) {
  const bin = process.env.REALESRGAN_BIN || "realesrgan-ncnn-vulkan";
  try {
    await run(bin, ["-h"]).catch((e) => { if (e.code === "ENOENT") throw e; });
    upscaler = bin;
    console.log(`Upscaling photos narrower than ${UPSCALE_TO} px with Real-ESRGAN (${bin}).`);
  } catch {
    console.log(`--upscale: ${bin} isn't installed, so photos are stored at their own size. Get it from github.com/xinntao/Real-ESRGAN/releases (realesrgan-ncnn-vulkan) and set REALESRGAN_BIN.`);
  }
}
/** Real-ESRGAN x4, then down to UPSCALE_TO px wide as JPEG (sips on a Mac, else ImageMagick). Null if anything fails. */
async function upscale(jpeg) {
  const dir = await mkdtemp(join(tmpdir(), "parkhood-upscale-"));
  try {
    const src = join(dir, "in.jpg"), big = join(dir, "big.png"), out = join(dir, "out.jpg");
    await writeFile(src, jpeg);
    await run(upscaler, ["-i", src, "-o", big, "-n", "realesrgan-x4plus", "-s", "4"], { timeout: 180_000 });
    try {
      await run("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", "--resampleWidth", String(UPSCALE_TO), big, "--out", out], { timeout: 60_000 });
    } catch {
      await run("magick", [big, "-resize", `${UPSCALE_TO}x`, "-quality", "85", out], { timeout: 60_000 });
    }
    return await readFile(out);
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// --- Storage ----------------------------------------------------------------
/** Downloads one picture and copies it into the bucket. Returns { width, upscaled } or null if it couldn't. */
async function store(path, url, width, headers = {}) {
  const img = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  const type = img.headers.get("content-type") ?? "";
  if (!img.ok || !type.startsWith("image/jpeg")) return null;
  let body = Buffer.from(await img.arrayBuffer());
  let upscaled = false;
  if (upscaler && width < UPSCALE_TO) {
    const big = await upscale(body);
    if (big) { body = big; width = UPSCALE_TO; upscaled = true; }
  }
  if (body.length > 5_000_000) return null;
  const up = await fetch(`${SUPABASE_URL}/storage/v1/object/${LOT_PHOTO_BUCKET}/${path}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "image/jpeg", "x-upsert": "true", "Cache-Control": "max-age=2592000" },
    body,
  });
  if (!up.ok) {
    const text = await up.text();
    if (/bucket not found/i.test(text)) throw fatal(`The ${LOT_PHOTO_BUCKET} bucket is missing: apply 20261211000015_public_lot_photos.sql`);
    return null; // too big for the bucket (apply 000019 for 5 MB) or a passing error: the caller tries a smaller copy
  }
  return { width, upscaled };
}

/** Deletes files from the bucket. False if Storage refused (they stay, unused). */
async function removeFiles(paths) {
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${LOT_PHOTO_BUCKET}`, {
      method: "DELETE",
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: paths }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// --- Mapillary, with its rate limit ----------------------------------------
const LIMIT_WAITS_S = [60, 120, 300];
let limitHits = 0, pausedUntil = 0, mapillaryStopped = false;
/** Mapillary's search around a lot: the images, or null to leave the lot for the next run. */
async function mapillaryImages(lot) {
  for (let attempt = 0; ; attempt++) {
    if (mapillaryStopped) return null;
    if (Date.now() < pausedUntil) await sleep(pausedUntil - Date.now());
    let res, body;
    try {
      res = await fetch(photoSearchUrl(lot), { headers: { Authorization: `OAuth ${MAPILLARY}` }, signal: AbortSignal.timeout(20_000) });
      body = await res.text();
    } catch {
      if (attempt < 2) { await sleep(2000 * (attempt + 1)); continue; }
      return null;
    }
    const verdict = mapillaryVerdict(res.status, res.headers.get("www-authenticate"), body, res.headers.get("content-type"));
    if (verdict === "ok") {
      limitHits = 0;
      try { return JSON.parse(body).data ?? []; } catch { return null; }
    }
    if (verdict === "bad_token") throw fatal("Mapillary refused the token (it's wrong or expired). Make a new one at mapillary.com/dashboard/developers, or run with --no-photos.");
    if (verdict === "rate_limited") {
      if (limitHits >= LIMIT_WAITS_S.length) { mapillaryStopped = true; return null; }
      if (Date.now() >= pausedUntil) {
        const wait = LIMIT_WAITS_S[limitHits++];
        console.log(`  Mapillary is limiting requests; waiting ${wait} s before going on…`);
        pausedUntil = Date.now() + wait * 1000;
      }
      continue;
    }
    if (verdict === "retry" && attempt < 2) { await sleep(3000 * (attempt + 1)); continue; }
    return null; // other errors: try this lot again next run
  }
}

// --- Wikimedia Commons (one request at a time, as Wikimedia asks) -----------
let commonsChain = Promise.resolve();
const commonsTurn = (fn) => { const next = commonsChain.then(fn, fn); commonsChain = next.catch(() => {}); return next; };
/** Commons photos near a lot: a list (maybe empty), or null to leave the lot for the next run. */
async function commonsPhotos(lot, want) {
  return commonsTurn(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(commonsSearchUrl(lot), { headers: { "User-Agent": USER_AGENT, "Api-User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20_000) });
        const json = res.ok ? await res.json() : null;
        if (json?.error?.code === "maxlag" || res.status === 429 || res.status >= 500) {
          await sleep(Number(res.headers.get("retry-after") ?? 5) * 1000);
          continue;
        }
        if (!json || json.error) return null;
        const picks = pickCommonsPhotos(json, lot, want, taken);
        for (const p of picks) taken.add(photoKey({ id: p.id, source: "commons" })); // before the next lot's turn
        return picks;
      } catch {
        await sleep(2000);
      }
    }
    return null;
  });
}

// --- One lot ------------------------------------------------------------------
let found = 0, lotsWithPhotos = 0, fromCommons = 0, upscaledCount = 0, done = 0, leftForLater = 0, removedCommons = 0;
const noPhoto = [];
const lotReport = (lot) => ({ id: lot.id, name: lot.name ?? null, lat: lot.lat, lng: lot.lng, osm: `https://www.openstreetmap.org/${lot.id.slice(4)}` });
async function photosFor(lot) {
  const slug = lotSlug(lot.id);
  const photos = [];
  let unsure = false;
  if (MAPILLARY && !mapillaryStopped) {
    const images = await mapillaryImages(lot);
    if (images === null) { leftForLater++; return; } // limit or error: next run
    const picks = pickLotPhotos(images, lot, perLot, Date.now(), taken);
    for (const p of picks) taken.add(photoKey({ id: p.id, source: "mapillary" })); // claimed before any await
    for (const p of picks) {
      const path = lotPhotoPath(slug, p.id);
      let saved = null;
      try {
        saved = (await store(path, p.thumb_url, p.width)) ?? (p.width > 1024 ? await store(path, p.thumb_small_url, 1024) : null);
        if (saved) photos.push({ id: p.id, path, creator: p.creator, captured_at: p.captured_at, heading: p.heading, distance_m: p.distance_m, source: "mapillary", width: saved.width, ...(saved.upscaled ? { upscaled: true } : {}) });
      } catch (e) {
        if (e.fatal) throw e;
      }
      if (!saved) taken.delete(photoKey({ id: p.id, source: "mapillary" })); // free for a neighbour
    }
    if (picks.length && !photos.length) unsure = true;
  } else if (MAPILLARY && mapillaryStopped) {
    leftForLater++;
    return; // keep the lot for a run where Mapillary answers, so it isn't marked done on Commons alone
  }
  if (!photos.length && useCommons) {
    const picks = await commonsPhotos(lot, perLot);
    if (picks === null) unsure = true;
    for (const p of picks ?? []) {
      const path = commonsPhotoPath(slug, p.id);
      let saved = null;
      try {
        const small = p.thumb_url.replace(/\/\d+px-/, "/1280px-");
        saved = (await commonsTurn(() => store(path, p.thumb_url, p.width, { "User-Agent": USER_AGENT })))
          ?? (small !== p.thumb_url && p.width > 1280 ? await commonsTurn(() => store(path, small, 1280, { "User-Agent": USER_AGENT })) : null);
        if (saved) {
          photos.push({
            id: p.id, path, creator: p.creator, captured_at: p.captured_at, heading: null, distance_m: p.distance_m, source: "commons",
            page_url: p.page_url, licence: p.licence, licence_url: p.licence_url, width: saved.width, vetted: COMMONS_RULES, ...(saved.upscaled ? { upscaled: true } : {}),
          });
        }
      } catch (e) {
        if (e.fatal) throw e;
      }
      if (!saved) taken.delete(photoKey({ id: p.id, source: "commons" }));
    }
    if (picks?.length && !photos.length) unsure = true;
    if (photos.length) fromCommons++;
  }
  if (!photos.length && unsure) { leftForLater++; return; } // couldn't copy any: try again next run
  // No photo and Mapillary not asked: leave the lot for a run that can ask Mapillary too.
  // A lot being redone still gets its old Commons photos cleared.
  const waitForMapillary = !photos.length && !MAPILLARY;
  if (waitForMapillary && !redoCommons) { noPhoto.push(lotReport(lot)); return; }
  const first = photos.find((p) => p.source === "mapillary");
  const patch = { photos, photo_id: first?.id ?? null, photo_creator: first?.creator ?? null, photo_checked_at: waitForMapillary ? null : new Date().toISOString() };
  const res = await rest(`public_lots?id=eq.${encodeURIComponent(lot.id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) });
  if (!res.ok) throw fatal(`Saving photos failed (${res.status}): are 20261211000015_public_lot_photos.sql and 20261216000019_lot_photo_fallback.sql applied?`);
  // Files of photos the lot no longer has (old Commons picks that failed the check) leave the bucket too.
  const gone = stored(lot).filter((p) => typeof p?.path === "string" && p.path.startsWith(`${slug}/`) && !photos.some((q) => q.path === p.path));
  if (gone.length && await removeFiles(gone.map((p) => p.path))) removedCommons += gone.filter((p) => p.source === "commons").length;
  found += photos.length;
  upscaledCount += photos.filter((p) => p.upscaled).length;
  if (photos.length) lotsWithPhotos++;
  else noPhoto.push(lotReport(lot));
}

const queue = [...todo];
try {
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let lot = queue.shift(); lot; lot = queue.shift()) {
      await photosFor(lot);
      if (++done % 100 === 0) console.log(`  ${done}/${todo.length}…`);
    }
  }));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const n = (k, word) => `${k} ${word}${k === 1 ? "" : "s"}`;
console.log(`Stored ${n(found, "street photo")} for ${lotsWithPhotos} of ${n(todo.length, "lot")}`
  + `${fromCommons ? ` (${fromCommons} from Wikimedia Commons)` : ""}${upscaledCount ? `, ${n(upscaledCount, "photo")} upscaled with Real-ESRGAN` : ""}.`);
if (removedCommons) console.log(`Removed ${n(removedCommons, "old Wikimedia Commons photo")} that didn't show parking or a street.`);
if (mapillaryStopped) console.log(`Mapillary kept refusing requests, so ${n(leftForLater, "lot")} wait for the next run. Run the same command again in an hour or so: lots already done are kept.`);
else if (leftForLater) console.log(`${n(leftForLater, "lot")} couldn't be checked this time (network errors); the next run tries them again.`);
if (noPhoto.length) {
  const report = opt("--report", join(tmpdir(), "parkhood-lots-without-photos.json"));
  await writeFile(report, JSON.stringify(noPhoto, null, 2));
  const named = noPhoto.filter((l) => l.name);
  console.log(`${n(noPhoto.length, "lot")} ${noPhoto.length === 1 ? "has" : "have"} no free street photo on Mapillary or Commons (they show a car or bike tile). List: ${report}`);
  for (const l of named.slice(0, 15)) console.log(`  - ${l.name} (${l.lat.toFixed(5)}, ${l.lng.toFixed(5)})`);
}
