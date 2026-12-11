// MapLibre loads its tile worker from a file next to its own script, which a
// bundler doesn't keep. Copy it into public/ so the 3D map can point at it.
// Paths are relative to frontend/, wherever this runs from: npm workspaces
// install maplibre-gl in the repo root's node_modules, so look there too.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..");
const worker = "maplibre-gl/dist/maplibre-gl-worker.mjs";
const src = [join(frontend, "node_modules", worker), join(frontend, "..", "node_modules", worker)].find(existsSync);
if (src) {
  mkdirSync(join(frontend, "public/vendor/maplibre"), { recursive: true });
  copyFileSync(src, join(frontend, "public/vendor/maplibre/maplibre-gl-worker.mjs"));
}
