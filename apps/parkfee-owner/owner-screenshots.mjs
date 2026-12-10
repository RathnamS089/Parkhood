// Screenshots of the restyled ParkFee Owner app, in mock mode.
//
// Run from the Parkhood repo, on the redesign branch (claude/project-thread-2dplnf):
//   cd apps/parkfee-owner && npm ci && npx playwright install chromium
//   node /path/to/owner-screenshots.mjs .
// Pictures land in apps/parkfee-owner/owner-screenshots/ (desktop and phone, light and dark).

import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const appDir = path.resolve(process.argv[2] ?? ".");
const require = createRequire(path.join(appDir, "package.json"));
const { chromium } = require("@playwright/test");

const port = 3300;
const base = `http://localhost:${port}`;
const outDir = path.join(appDir, "owner-screenshots");
const pages = ["/login", "/dashboard", "/schedule", "/parking", "/revenue"];
const sizes = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};

const server = spawn("npm", ["run", "dev", "--", "--port", String(port)], {
  cwd: appDir, env: { ...process.env, NEXT_PUBLIC_APP_MODE: "mock" }, stdio: "inherit",
});

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(base + "/dashboard")).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error("The owner app did not start on port " + port);
}

try {
  await waitForServer();
  await mkdir(outDir, { recursive: true });
  const browser = await chromium.launch();
  for (const [size, options] of Object.entries(sizes)) {
    for (const scheme of ["light", "dark"]) {
      const context = await browser.newContext({ ...options, colorScheme: scheme, reducedMotion: "reduce" });
      const page = await context.newPage();
      for (const route of pages) {
        await page.goto(base + route);
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(800);
        const file = path.join(outDir, `${size}-${scheme}${route.replaceAll("/", "-")}.png`);
        await page.screenshot({ path: file, fullPage: route !== "/login" });
        console.log("saved", file);
      }
      await context.close();
    }
  }
  await browser.close();
} finally {
  server.kill();
}
