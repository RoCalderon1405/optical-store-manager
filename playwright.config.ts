import { defineConfig, devices } from "@playwright/test";

/** The production build, served by wrangler with the real headers. */
export default defineConfig({
  testDir: "./e2e",
  workers: 2,
  use: { actionTimeout: 5000, baseURL: "http://localhost:5199", locale: "es-MX", timezoneId: "America/Mexico_City", trace: "retain-on-failure" },
  webServer: [
    // Fictional client id: Google is always simulated in these tests.
    { command: "npx vite build && npx wrangler dev --port 5199", url: "http://localhost:5199", reuseExistingServer: false, timeout: 90_000,
      env: { VITE_GOOGLE_CLIENT_ID: "cliente-ficticio.apps.googleusercontent.com" } },
    // The same app built before Google is set up.
    { command: "npx vite build --outDir dist-without-google && npx wrangler dev --assets dist-without-google --port 5200", url: "http://localhost:5200",
      reuseExistingServer: false, timeout: 90_000, env: { VITE_GOOGLE_CLIENT_ID: "" } },
  ],
  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"], channel: "msedge" } },
    { name: "celular", use: { ...devices["Pixel 7"], channel: "msedge" } },
  ],
});
