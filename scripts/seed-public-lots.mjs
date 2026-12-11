#!/usr/bin/env node
/**
 * Put every public parking lot in Bengaluru into Supabase (table public_lots),
 * then look up a Mapillary street photo for each lot that has none yet.
 *
 *   npm run data:seed-lots                    # fetch lots from the Overpass API
 *   npm run data:seed-lots -- --snapshot      # use src/content/osm-parking.json
 *   npm run data:seed-lots -- --from FILE     # use an Overpass JSON export (overpass-turbo.eu)
 *   npm run data:seed-lots -- --no-photos     # skip the Mapillary step
 *   npm run data:seed-lots -- --max-photos 500 --recheck-photos
 *
 * Needs (from .env.local or the environment):
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (writes the table; keep the key secret)
 *   MAPILLARY_ACCESS_TOKEN                               (optional, for photos)
 * and the migration supabase/migrations/20261211000014_public_lots.sql applied.
 *
 * Re-running is safe: lots are upserted by OpenStreetMap id and photos already
 * found are kept. Data © OpenStreetMap contributors (ODbL); photos © Mapillary
 * contributors (CC BY-SA 4.0). Needs Node 22.18+.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { BENGALURU_BBOX, OVERPASS_URL, overpassQuery, toPublicLots } from "../src/lib/osm-parking.ts";
import { closestPhoto, photoSearchUrl, toLotRow } from "../src/lib/public-lots.ts";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const MAPILLARY = process.env.MAPILLARY_ACCESS_TOKEN;
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (in .env.local or the environment).");
  process.exit(1);
}
const rest = (path, init = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...init.headers },
});

// 1. Lots from OpenStreetMap.
let elements;
if (opt("--from")) {
  elements = JSON.parse(await readFile(opt("--from"), "utf8")).elements ?? [];
} else if (flag("--snapshot")) {
  const file = fileURLToPath(new URL("../src/content/osm-parking.json", import.meta.url));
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

// 3. Street photos from Mapillary for lots not checked yet.
if (flag("--no-photos")) process.exit(0);
if (!MAPILLARY) {
  console.log("No MAPILLARY_ACCESS_TOKEN, so no photos this time. Lots without a photo show a placeholder.");
  process.exit(0);
}
const max = Number(opt("--max-photos", "2000"));
const filter = flag("--recheck-photos") ? "" : "&photo_checked_at=is.null";
const todoRes = await rest(`public_lots?select=id,lat,lng${filter}&order=id&limit=${max}`);
if (!todoRes.ok) { console.error(`Reading lots failed (${todoRes.status})`); process.exit(1); }
const todo = await todoRes.json();
console.log(`Looking for street photos of ${todo.length} lots…`);

let found = 0, done = 0;
async function photoFor(lot) {
  let photo = null;
  try {
    const res = await fetch(photoSearchUrl(lot), { headers: { Authorization: `OAuth ${MAPILLARY}` }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error("Mapillary refused the token"), { fatal: true });
    if (!res.ok) return; // try again next run
    photo = closestPhoto((await res.json()).data ?? [], lot);
  } catch (e) {
    if (e.fatal) throw e;
    return;
  }
  const patch = { photo_id: photo?.id ?? null, photo_creator: photo?.creator ?? null, photo_checked_at: new Date().toISOString() };
  await rest(`public_lots?id=eq.${encodeURIComponent(lot.id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) });
  if (photo) found++;
}
const queue = [...todo];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let lot = queue.shift(); lot; lot = queue.shift()) {
    await photoFor(lot);
    if (++done % 100 === 0) console.log(`  ${done}/${todo.length}…`);
  }
}));
console.log(`Found street photos for ${found} of ${todo.length} lots.`);
