/** Opening without internet, installing and updating. Fictional store and people only. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { SimulatedDrive } from "../test/google-drive";
import {
  createAccess, field, heading, noSidewaysScroll, openPatient, press, register, screenshots, toBackup, toHome, toList, toPatients, unlock, watch,
} from "./helpers";

const NAME = "Zoé Ficticia Núñez";
const OTHER = "Bruno Ficticio";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const banner = (page: Page) => page.getByRole("status").filter({ hasText: "Hay una versión nueva" });
/** The service worker is installed: everything it needs is saved. */
const ready = (page: Page) => page.evaluate(async () => void (await navigator.serviceWorker.ready));
const cacheNames = (page: Page) => page.evaluate(() => caches.keys());

/**
 * The real build and headers, in memory, so a test can publish another version. As the hosting does,
 * it answers 200 with the app's page for a file that is not there.
 */
async function host() {
  const dist = path.join(import.meta.dirname, "..", "dist");
  const files = new Map<string, Buffer>(readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.join(f.parentPath, f.name))
    .map((f) => ["/" + path.relative(dist, f).replaceAll("\\", "/"), readFileSync(f)]));
  const headers = Object.fromEntries(files.get("/_headers")!.toString().split(/\r?\n/).filter((l) => /^\s+\S+:/.test(l))
    .map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
  const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
  const server = createServer((request, response) => {
    const asked = new URL(request.url!, "http://localhost").pathname;
    const name = [asked, `${asked}.html`].find((n) => files.has(n)) ?? "/index.html";
    response.writeHead(200, { ...headers, "Content-Type": types[path.extname(name)] ?? "application/octet-stream" });
    response.end(files.get(name));
  });
  await new Promise<void>((done) => server.listen(0, "localhost", done));
  const base64 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("base64");
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}/`,
    close: () => { server.closeAllConnections(); server.close(); },
    /** Publishes another version. `broken`: one of its files never arrives. */
    publish(broken = false) {
      const before = files.get("/index.html")!;
      const after = Buffer.from(before.toString().replace("<title>", '<meta name="version" content="2" /><title>'));
      files.set("/index.html", after);
      files.set("/sw.js", Buffer.from(files.get("/sw.js")!.toString().replace(base64(before), base64(after)).replace(/gestor-app-[0-9a-f]+/, "gestor-app-2")));
      if (broken) files.delete([...files.keys()].find((n) => n.endsWith(".wasm"))!);
    },
  };
}
const version = (page: Page) => page.evaluate(() => document.querySelector('meta[name="version"]')?.getAttribute("content") ?? "1");
/** What the app does when it comes back to the foreground. */
const foreground = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event("visibilitychange")));
const mark = (page: Page) => page.evaluate(() => void Object.assign(window, { notReloaded: true }));
const marked = (page: Page) => page.evaluate(() => "notReloaded" in window);
/** Comes back until the notice shows: a check already under way may have fetched the old version, and the next one joins it. */
const comeBackForNotice = (page: Page) => expect(async () => {
  await foreground(page);
  await expect(banner(page)).toBeVisible({ timeout: 1000 });
}).toPass({ timeout: 20_000 });

test("after the first visit it opens, reads and records without internet", async ({ context, page }) => {
  await page.goto("/");
  await createAccess(page);
  await register(page, NAME, "4495550102");
  await ready(page);
  await page.close();
  await context.setOffline(true);

  const offline = await context.newPage();
  const problems = await watch(offline);
  const fromNetwork: string[] = [];
  offline.on("response", (r) => { if (!r.fromServiceWorker() && r.url().startsWith("http")) fromNetwork.push(r.url()); });
  await offline.goto("/");
  await unlock(offline);
  await toPatients(offline);
  await openPatient(offline, NAME);
  await toList(offline);
  await register(offline, OTHER, "4495550103");
  await offline.reload();
  await unlock(offline);
  await expect(heading(offline, OTHER)).toBeVisible(); // the address kept the record
  expect(fromNetwork).toEqual([]);
  expect(problems).toEqual([]);
});

test("the registration and Google pages are never replaced by the app", async ({ context, page }) => {
  await page.goto("/");
  await ready(page);
  await page.reload(); // now the worker sees every request
  const other = await context.newPage();
  for (const [address, title] of [["/registro", "Registro"], ["/registro.html", "Registro"], ["/google", "Google"], ["/google.html", "Google"]] as const) {
    const response = (await other.goto(address))!;
    expect(response.fromServiceWorker(), address).toBe(false);
    await expect(other).toHaveTitle(title);
  }
  await context.setOffline(true);
  // A new page each time: the browser's error page arrives late and would interrupt the next navigation.
  for (const address of ["/registro", "/google"]) await expect((await context.newPage()).goto(address), address).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
  // The app's address does come from the device.
  expect((await (await context.newPage()).goto("/?desde=inicio"))!.fromServiceWorker()).toBe(true);
});

test("the registration page installs nothing on a patient's phone", async ({ page }) => {
  await page.goto("/registro");
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(async () => [(await navigator.serviceWorker.getRegistrations()).length, await caches.keys()])).toEqual([0, []]);
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
});

test("a new version waits, warns, asks about unsaved changes and keeps the data", async ({ context, page }) => {
  test.setTimeout(60_000);
  const site = await host();
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(site.url);
  await createAccess(page);
  await register(page, NAME, "4495550102");
  await toList(page);
  await ready(page);
  await expect(banner(page)).toHaveCount(0); // the first install is not a new version
  const second = await context.newPage();
  await second.goto(site.url);
  await mark(second);

  site.publish();
  await comeBackForNotice(page);
  await screenshots(page, "offline-update");
  await noSidewaysScroll(page, "offline-size-update");

  // Closing over nothing: reloading does not activate it, and it is offered before entering too.
  await page.reload();
  expect(await version(page)).toBe("1");
  await expect(heading(page, "Entrar")).toBeVisible();
  await expect(banner(page)).toBeVisible();
  await screenshots(page, "offline-update-locked");
  await unlock(page);

  await press(page, "Nuevo paciente");
  await field(page, "Nombre completo").fill(OTHER);
  await mark(page);
  await press(page, "Actualizar");
  await expect(page.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(page, "Seguir editando");
  await expect(field(page, "Nombre completo")).toHaveValue(OTHER);
  expect(await marked(page)).toBe(true);
  expect(await version(page)).toBe("1");

  await press(page, "Actualizar");
  await press(page, "Salir sin guardar");
  await expect(heading(page, "Entrar")).toBeVisible();
  await expect.poll(() => version(page)).toBe("2");
  await expect(banner(page)).toHaveCount(0);
  await unlock(page);
  await toHome(page);
  await expect(page.locator(".people a", { hasText: NAME })).toBeVisible();
  await expect.poll(() => cacheNames(page)).toEqual(["gestor-app-2"]);
  expect(await marked(second)).toBe(true);
  site.close();
});

test("updating waits for the backup that is going up", async ({ context, page }) => {
  test.setTimeout(60_000);
  const site = await host();
  const drive = new SimulatedDrive();
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await context.route("https://www.googleapis.com/**", async (route) => { await held; await drive.route(route); });
  await context.route("https://accounts.google.com/**", (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const reply = new URLSearchParams({ state: asked.get("state")!, access_token: drive.token, expires_in: "3600", scope: asked.get("scope")! });
    return route.fulfill({ status: 302, headers: { location: `${asked.get("redirect_uri")}#${reply}` } });
  });
  await page.goto(site.url);
  await createAccess(page);
  await ready(page);
  await page.reload(); // controlled by the worker: Google must still be reached
  await unlock(page);
  site.publish();
  await comeBackForNotice(page);
  await toBackup(page);
  await press(page, "Conectar con Google");
  await expect(page.getByText("Buscando cambios…")).toBeVisible();
  await mark(page);
  await press(page, "Actualizar");
  await expect(page.getByText("Termina primero el respaldo o la unión y vuelve a tocar Actualizar.")).toBeVisible();
  expect(await marked(page)).toBe(true);
  release();
  await expect(page.getByText("Listo: el respaldo quedó en tu Drive.")).toBeVisible();
  await press(page, "Actualizar");
  await expect.poll(() => version(page)).toBe("2");
  site.close();
});

test("a version with a file that does not arrive is not installed, and the previous one still opens", async ({ context, page }) => {
  const site = await host();
  await page.goto(site.url);
  await createAccess(page);
  await register(page, NAME, "4495550102");
  await ready(page);
  const before = await cacheNames(page);

  site.publish(true);
  await page.evaluate(async () => {
    const registration = (await navigator.serviceWorker.getRegistration())!;
    const failed = new Promise<void>((done) => registration.addEventListener("updatefound", () => {
      const worker = registration.installing!;
      worker.addEventListener("statechange", () => { if (worker.state === "redundant") done(); });
    }));
    await registration.update();
    await failed;
  });
  await expect(banner(page)).toHaveCount(0);
  expect(await cacheNames(page)).toEqual(before);

  site.close();
  await context.setOffline(true);
  await page.reload();
  expect(await version(page)).toBe("1");
  await unlock(page);
  await toHome(page);
  await expect(page.locator(".people a", { hasText: NAME })).toBeVisible();
});

for (const [how, breaks] of [
  ["rejected", () => { navigator.serviceWorker.register = () => Promise.reject(new DOMException("No", "SecurityError")); }],
  ["not supported", () => { Object.defineProperty(navigator, "serviceWorker", { value: undefined }); }],
] as const) {
  test(`opens and works when the service worker is ${how}`, async ({ page }) => {
    await page.addInitScript(breaks);
    const problems = await watch(page);
    await page.goto("/");
    await createAccess(page);
    await press(page, "Configuración");
    await expect(page.getByText("Todavía no está lista para abrir sin internet.")).toBeVisible();
    expect(problems).toEqual([]);
  });
}

test("the production headers, the manifest and its icons", async ({ page, request }) => {
  const worker = await request.get("/sw.js");
  expect(worker.headers()["cache-control"]).toBe("no-cache");
  expect(worker.headers()["content-security-policy"]).toContain("default-src 'self'");
  await page.goto("/");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/apple-touch-icon.png");
  const session = await page.context().newCDPSession(page);
  const { errors, url } = await session.send("Page.getAppManifest");
  expect([url.endsWith("/manifest.webmanifest"), errors]).toEqual([true, []]);
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ id: "/", start_url: "/", scope: "/", display: "standalone", lang: "es-MX", name: "Gestor óptica" });
  const sizes = await page.evaluate((sources) => Promise.all(sources.map(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image.naturalWidth;
  })), [...manifest.icons.map((i: { src: string }) => i.src), "/apple-touch-icon.png"]);
  expect(sizes).toEqual([192, 512, 512, 180]);
});

test("Configuración says how to install, offers the button and says when it is installed", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await createAccess(page);
  await press(page, "Configuración");
  const section = page.getByRole("region", { name: "Instalar la app" });
  await expect(section).toContainText("Abre el menú del navegador");
  await expect(section).toContainText("Lista para abrir sin internet.");
  await section.scrollIntoViewIfNeeded();
  await screenshots(page, "offline-install");

  await page.evaluate(() => void dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt: async () => { Object.assign(window, { prompted: true }); } })));
  await noSidewaysScroll(page, "offline-size-install");
  await section.getByRole("button", { name: "Instalar" }).click();
  expect(await page.evaluate(() => "prompted" in window)).toBe(true);
  await expect(button(page, "Instalar")).toHaveCount(0);
  await page.evaluate(() => void dispatchEvent(new Event("appinstalled")));
  await expect(section).toContainText("La app quedó instalada.");

  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.reload();
  await unlock(page);
  await press(page, "Configuración");
  await expect(section).toContainText("La app ya está instalada en este dispositivo.");
});

const DEVICES = [
  ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"],
  ["iPad", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15"],
] as const;
for (const [device, userAgent] of DEVICES) {
  test.describe(device, () => {
    test.use({ userAgent });
    /** `installed` in sessionStorage plays the app opened from the home screen. */
    test.beforeEach(({ page }) => page.addInitScript(() => {
      Object.defineProperty(navigator, "maxTouchPoints", { get: () => 5 });
      Object.defineProperty(navigator, "standalone", { get: () => sessionStorage.getItem("installed") === "yes" });
    }));

    test("first run in the browser only explains how to install", async ({ page }) => {
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto("/");
      await expect(heading(page, "Instala la app")).toBeFocused();
      await expect(page.getByText("Agregar a inicio", { exact: true })).toBeVisible();
      await expect(page.getByRole("textbox")).toHaveCount(0);
      await expect(button(page, "Ya uso la app en otro dispositivo")).toHaveCount(0);
      await screenshots(page, `offline-ios-${device}`);
      await noSidewaysScroll(page, `offline-size-ios-${device}`);
    });

    test("installed it starts as usual, and with data already in the browser it still gets in", async ({ page }) => {
      await page.goto("/");
      await page.evaluate(() => sessionStorage.setItem("installed", "yes"));
      await page.reload();
      await createAccess(page);
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await unlock(page);
      await press(page, "Configuración");
      await expect(page.getByRole("region", { name: "Instalar la app" })).toContainText("La app instalada empieza vacía.");
    });
  });
}
