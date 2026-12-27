import { defineConfig, devices } from "@playwright/test";

// Puerto distinto al de `npm run disenos`, y sin su candado, para no chocar con uno que ya esté abierto.
export default defineConfig({
  testDir: ".",
  testMatch: "disenos.spec.ts",
  outputDir: "../test-results/disenos-fallas",
  workers: 2,
  use: { actionTimeout: 5000, baseURL: "http://localhost:5197", locale: "es-MX", timezoneId: "America/Mexico_City" },
  webServer: { command: "npx vite -c disenos/vite.config.ts --port 5197 --bypass-lock", cwd: "..", url: "http://localhost:5197", reuseExistingServer: false, timeout: 60_000 },
  projects: [
    { name: "computadora", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, channel: "msedge" } },
    { name: "celular", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, channel: "msedge" } },
  ],
});
