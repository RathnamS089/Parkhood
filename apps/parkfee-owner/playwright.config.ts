import { defineConfig } from "@playwright/test";

const port = 3200;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  workers: 2,
  use: {
    baseURL: "http://localhost:" + port,
    ...(process.env.PARKFEE_TEST_CHROME === "1" ? { channel: "chrome" } : {}),
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev -- --port " + port,
    // The owner suite runs alone: no driver app to link with (see docs/owner-link.md).
    env: { NEXT_PUBLIC_APP_MODE: "mock", NEXT_PUBLIC_DRIVER_APP_URL: "off" },
    url: "http://localhost:" + port + "/dashboard",
    timeout: 90_000,
    reuseExistingServer: false,
  },
});
