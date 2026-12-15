// MapLibre loads its tile worker from a file next to its own script, which the
// bundler doesn't keep. Copy it into public/ so the host pin map can point at
// it (components/host/workspace/pin-map.tsx). Runs before dev and build.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const target = join(here, "..", "public", "vendor", "maplibre");
let source;
try {
  source = join(dirname(require.resolve("maplibre-gl/package.json")), "dist", "maplibre-gl-worker.mjs");
} catch {
  console.warn("[maplibre] maplibre-gl isn't installed; the host pin map won't load tiles.");
  process.exit(0);
}
mkdirSync(target, { recursive: true });
copyFileSync(source, join(target, "maplibre-gl-worker.mjs"));
