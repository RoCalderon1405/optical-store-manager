/** Helpers for the tests in Edge (or WebKit, with WEBKIT set) with a profile on disk. Fictional data only. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type BrowserContext, chromium, type Page, test as baseTest, webkit } from "@playwright/test";
import type { Database } from "../src/core/database/connection";

declare global {
  interface Window {
    database: Database;
  }
}

/**
 * Opens a full browser on a profile on disk; closing it is the same as closing the app.
 * Each device name has its own profile.
 */
export const test = baseTest.extend<{ launch: (device?: string, options?: { offline?: boolean }) => Promise<BrowserContext> }>({
  launch: async ({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, locale, timezoneId, baseURL }, use) => {
    const profiles = mkdtempSync(path.join(tmpdir(), "gestor-browser-tests-"));
    const opened: BrowserContext[] = [];
    await use(async (device = "one", { offline = false } = {}) => {
      const engine = process.env.WEBKIT ? webkit : chromium;
      const home = path.join(profiles, device);
      // WebKit on macOS keeps the storage under the home folder, not in the profile: each device needs its own.
      const env = process.env.WEBKIT ? { ...process.env, HOME: home, CFFIXED_USER_HOME: home } as Record<string, string> : undefined;
      // Outside Chromium, a service worker hides its page's requests from the simulated ones: only the offline test keeps it.
      const serviceWorkers = process.env.WEBKIT && !offline ? "block" : "allow";
      const c = await engine.launchPersistentContext(home, { env, serviceWorkers, channel: process.env.WEBKIT ? undefined : "msedge", viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, locale, timezoneId, baseURL });
      opened.push(c);
      return c;
    });
    for (const c of opened) await c.close();
    rmSync(profiles, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
});

export async function visit(context: BrowserContext, url = "/") {
  const page = await context.newPage();
  await page.goto(url);
  return page;
}
/** Page with the database opened by the test, with the original migrations plus the extra ones. */
export async function withDatabase(context: BrowserContext) {
  const page = await visit(context, "/?no-open");
  await page.waitForFunction(() => !!window.testApi);
  return page;
}
/** Returns the error code, or "opened". */
export const openDb = (p: Page, extra: string[] = []) =>
  p.evaluate(async (extra) => {
    try {
      window.database = await window.testApi.openDatabase([...window.testApi.MIGRATIONS, ...extra]);
      return "opened";
    } catch (e) {
      return (e as { code: string }).code;
    }
  }, extra);
export const closeDb = (p: Page) => p.evaluate(() => window.database.close());
export const seed = (p: Page, name = "Persona Ficticia") =>
  p.evaluate(async (name) => {
    const { sql } = window.testApi;
    const id = crypto.randomUUID();
    // Raw SQL: it also seeds older versions, which lack columns that the Drizzle mirror names.
    await window.database.db.run(sql`INSERT INTO patient (id, name, phone) VALUES (${id}, ${name}, '449')`);
    await window.database.db.run(sql`INSERT INTO payment (id, patient_id, cents, date) VALUES (${crypto.randomUUID()}, ${id}, 15050, '2026-12-23')`);
  }, name);
export const readState = (p: Page) =>
  p.evaluate(async () => {
    const { sql } = window.testApi;
    const values = async (query: string) => (await window.database.db.values(sql.raw(query))).map((f) => (f as unknown[]).join("|"));
    return {
      version: (await values("PRAGMA user_version"))[0],
      columns: await values("SELECT name FROM pragma_table_info('patient')"),
      patients: await values("SELECT name FROM patient ORDER BY name"),
      payments: await values("SELECT cents, date FROM payment"),
    };
  });
export const fingerprint = (p: Page) =>
  p.evaluate(async () => {
    const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(await window.database.exportBytes()));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  });

/**
 * Before opening pages: lets the worker's writes fail as with a full disk.
 * Without a service worker, which would serve the worker without going through here.
 */
export async function breakableDisk(context: BrowserContext) {
  await context.addInitScript(() => Object.defineProperty(navigator, "serviceWorker", { value: undefined }));
  await context.route(/\/worker-[^/]*\.js$/, async (route) => {
    const response = await route.fetch();
    const sabotage = `let broken, left = 0;
      new BroadcastChannel("break-disk").onmessage = ({ data }) => { broken = data.file; left = data.after; };
      const write = FileSystemSyncAccessHandle.prototype.write;
      FileSystemSyncAccessHandle.prototype.write = function (data, options) {
        const name = new Uint8Array(64);
        this.read(name, { at: 0 });
        if (options.at >= 4096 && new TextDecoder().decode(name).split("\\0")[0] === broken && left-- <= 0) throw new DOMException("full", "QuotaExceededError");
        return write.call(this, data, options);
      };`;
    await route.fulfill({ response, body: `${sabotage}\n${await response.text()}` });
  });
}
/**
 * Fails the write on `file` after `after` attempts; "" is a file being imported
 * (not yet named). Without `file`, the disk recovers.
 */
export const breakDisk = (p: Page, file?: string, after = 0) =>
  p.evaluate(
    async (v) => {
      new BroadcastChannel("break-disk").postMessage(v);
      await new Promise((r) => setTimeout(r, 200));
    },
    { file, after },
  );
