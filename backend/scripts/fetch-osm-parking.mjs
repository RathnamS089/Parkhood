#!/usr/bin/env node
/**
 * Snapshot every public parking lot in Bengaluru from OpenStreetMap into
 * backend/content/osm-parking.json, so the app shows real lots without calling
 * Overpass at runtime.
 *
 *   npm run data:osm-parking                  # fetch from the Overpass API
 *   npm run data:osm-parking -- --from FILE   # use an Overpass JSON export instead
 *                                             # (e.g. saved from overpass-turbo.eu)
 *
 * Data © OpenStreetMap contributors, ODbL 1.0: keep the attribution wherever
 * the lots are shown. Re-run every few weeks; OSM changes daily.
 * Needs Node 22.18+ (imports the TypeScript helpers directly).
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { BENGALURU_BBOX, OVERPASS_URL, overpassQuery, slimElement, toPublicLots } from "../../shared/lib/osm-parking.ts";

const out = fileURLToPath(new URL("../content/osm-parking.json", import.meta.url));
const fromIdx = process.argv.indexOf("--from");

let json;
if (fromIdx > 0) {
  json = JSON.parse(await readFile(process.argv[fromIdx + 1], "utf8"));
} else {
  const query = overpassQuery({ bbox: BENGALURU_BBOX }, 120);
  console.log("Asking Overpass for parking lots in Bengaluru (this can take a minute)…");
  const res = await fetch(OVERPASS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Parkhood-data-script/1.0" },
    body: new URLSearchParams({ data: query }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) {
    console.error(`Overpass answered ${res.status}. It rate-limits busy times: wait a minute and try again, or export from overpass-turbo.eu and use --from.`);
    process.exit(1);
  }
  json = await res.json();
}

const elements = (json.elements ?? []).map(slimElement).filter(Boolean).sort((a, b) => a.type.localeCompare(b.type) || a.id - b.id);
const usable = toPublicLots(elements).length;
await writeFile(out, JSON.stringify({
  source: "OpenStreetMap via the Overpass API (amenity=parking, amenity=motorcycle_parking)",
  licence: "ODbL 1.0, © OpenStreetMap contributors, https://www.openstreetmap.org/copyright",
  bbox: BENGALURU_BBOX,
  fetched_at: new Date().toISOString(),
  elements,
}) + "\n");
console.log(`Saved ${elements.length} OSM parking features (${usable} open to drivers) to backend/content/osm-parking.json`);
