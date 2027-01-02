import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  outputDir: "../test-results/browser-tests",
  workers: 2,
  // The first test of each worker also pays for Edge's cold start: over 20 s on a CI runner.
  timeout: 60_000,
  use: { actionTimeout: 5000, baseURL: "http://localhost:5198", locale: "es-MX", timezoneId: "America/Mexico_City" },
  webServer: {
    command: "npx vite build -c browser-tests/vite.config.ts && npx vite preview -c browser-tests/vite.config.ts",
    cwd: "..",
    url: "http://localhost:5198",
    reuseExistingServer: false,
    timeout: 90_000,
  },
  // Data tests: nothing in them depends on the size of the screen, so one is enough.
  projects: [
    process.env.WEBKIT
      ? { name: "webkit", use: devices["Desktop Safari"] }
      : { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "msedge" } },
  ],
});
