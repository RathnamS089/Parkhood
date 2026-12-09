// Renders the PWA icons from the app mark. Run: node scripts/generate-icons.cjs (needs Playwright)
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run with node, not bundled */
const { chromium } = require("playwright");
const { mkdirSync } = require("node:fs");
const path = require("node:path");

const mark = (pad) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${32 + pad * 2} ${32 + pad * 2}"><rect width="100%" height="100%" fill="#0f8a5f"/><g transform="translate(${pad} ${pad})"><path d="M11 24V8h6.2c3.6 0 5.8 2 5.8 5.1s-2.2 5.1-5.8 5.1H14.6V24zM14.6 15.2h2.3c1.5 0 2.4-.8 2.4-2.1S18.4 11 16.9 11h-2.3z" fill="#fff"/></g></svg>`;

const out = path.join(__dirname, "../public/icons");
mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [name, size, pad] of [["icon-192.png", 192, 0], ["icon-512.png", 512, 0], ["maskable-512.png", 512, 8], ["apple-touch-icon.png", 180, 2]]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0">${mark(pad).replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`);
    await page.screenshot({ path: path.join(out, name) });
  }
  await browser.close();
  console.log("icons written");
})();
