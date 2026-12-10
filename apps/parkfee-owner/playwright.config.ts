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
    env: { NEXT_PUBLIC_APP_MODE: "mock" },
    url: "http://localhost:" + port + "/dashboard",
    timeout: 90_000,
    reuseExistingServer: false,
  },
});
