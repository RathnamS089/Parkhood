import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for the driver app in mock mode (no backend or keys needed).
 * Run: npm run test:e2e   (starts the frontend's `next dev` on port 3100 unless one is running)
 */
export default defineConfig({
  testDir: "frontend/tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://localhost:3100", trace: "off" },
  webServer: {
    command: "npm run dev --workspace frontend -- -p 3100",
    url: "http://localhost:3100/login",
    reuseExistingServer: true,
    timeout: 120_000,
    env: { NEXT_PUBLIC_APP_MODE: "mock" },
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 900 } } },
  ],
});
