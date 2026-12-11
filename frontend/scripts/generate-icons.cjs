// Renders the PWA icons and favicon from public/brand/parkfee-mark*.svg.
// Run: node frontend/scripts/generate-icons.cjs  (needs Playwright; the favicon also needs python3 with Pillow)
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run with node, not bundled */
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const { mkdirSync, readFileSync, rmSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
const mark = readFileSync(path.join(root, "public/brand/parkfee-mark.svg"), "utf8");
const compact = readFileSync(path.join(root, "public/brand/parkfee-mark-compact.svg"), "utf8");
const out = path.join(root, "public/icons");
mkdirSync(out, { recursive: true });

// [file, size, mark size as a share of the icon, background]
const ICONS = [
  ["icon-192.png", 192, 0.8, "#eef8f3"],
  ["icon-512.png", 512, 0.8, "#eef8f3"],
  ["maskable-512.png", 512, 0.6, "#eef8f3"], // inside the maskable safe zone
  ["apple-touch-icon.png", 180, 0.74, "#eef8f3"],
];

const html = (svg, size, share, bg) =>
  `<html><body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${bg}">` +
  svg.replace("<svg ", `<svg width="${Math.round(size * share)}" height="${Math.round(size * share)}" `) +
  "</body></html>";

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [name, size, share, bg] of ICONS) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(html(mark, size, share, bg));
    await page.screenshot({ path: path.join(out, name) });
  }
  // Favicon: transparent, the compact pin at 16 px and the full mark above that.
  const tmp = path.join(os.tmpdir(), "parkfee-favicon");
  mkdirSync(tmp, { recursive: true });
  const parts = [];
  for (const size of [16, 32, 48]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(html(size < 24 ? compact : mark, size, 1, "transparent"));
    const file = path.join(tmp, `${size}.png`);
    await page.screenshot({ path: file, omitBackground: true });
    parts.push(file);
  }
  await browser.close();
  execFileSync("python3", ["-c", "import sys;from PIL import Image;ims=[Image.open(p) for p in sys.argv[2:]];ims[-1].save(sys.argv[1],sizes=[i.size for i in ims],append_images=ims[:-1])", path.join(root, "src/app/favicon.ico"), ...parts]);
  rmSync(tmp, { recursive: true, force: true });
  console.log("icons written");
})();
