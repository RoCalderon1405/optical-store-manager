import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 2,
  use: { actionTimeout: 5000, baseURL: "http://localhost:5199", locale: "es-MX", timezoneId: "America/Mexico_City", trace: "retain-on-failure" },
  webServer: { command: "npx tsx e2e/servidor.ts", url: "http://localhost:5199", reuseExistingServer: false, timeout: 90_000 },
  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"], channel: "msedge" } },
    { name: "celular", use: { ...devices["Pixel 7"], channel: "msedge" } },
  ],
});
