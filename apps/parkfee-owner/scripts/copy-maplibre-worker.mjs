// MapLibre loads its tile worker from a file next to its own script, which a
// bundler doesn't keep. Copy it into public/ so the pin map can point at it.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";

const src = "node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs";
if (existsSync(src)) {
  mkdirSync("public/vendor/maplibre", { recursive: true });
  copyFileSync(src, "public/vendor/maplibre/maplibre-gl-worker.mjs");
}
