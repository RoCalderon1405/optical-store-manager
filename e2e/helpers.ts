/** Fictional data only. */
import { type Browser, type BrowserContext, expect, test, type Page } from "@playwright/test";

export const EMAIL = "persona@example.com";
export const PASSWORD = "clave ficticia 1";

export const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
export const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
/** Password inputs have no textbox role. */
export const secret = (page: Page, name: string) => page.getByLabel(name, { exact: true });
export const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

/** What the person does in Google's window. */
export type Answer = "grant" | "deny" | "nothing";
/** Google's permission page, simulated: it goes back to /google with `token` and what was asked. */
export const simulateSignIn = (context: BrowserContext, token: () => string, answer: () => Answer) =>
  context.route("https://accounts.google.com/**", (route) => {
    const asked = new URL(route.request().url()).searchParams;
    if (answer() === "nothing") return route.fulfill({ contentType: "text/html", body: "<p>Google simulado</p>" });
    const reply = new URLSearchParams({
      state: asked.get("state")!,
      ...(answer() === "deny" ? { error: "access_denied" } : { access_token: token(), expires_in: "3600", scope: asked.get("scope")! }),
    });
    return route.fulfill({ status: 302, headers: { location: `${asked.get("redirect_uri")}#${reply}` } });
  });

/** Collects console errors, uncaught errors and CSP violations of the page. */
export async function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.exposeFunction("cspViolation", (v: string) => problems.push(v));
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) =>
    (window as unknown as { cspViolation: (v: string) => void }).cspViolation(`CSP ${e.violatedDirective} ${e.blockedURI}`)));
  return problems;
}

export async function fillSetup(page: Page) {
  await expect(heading(page, "Crea tu acceso")).toBeFocused();
  await field(page, "Correo").fill(EMAIL);
  await secret(page, "Contraseña").fill(PASSWORD);
  await secret(page, "Repetir contraseña").fill(PASSWORD);
  await press(page, "Continuar");
  await expect(heading(page, "Guarda tu código de recuperación")).toBeFocused();
  return (await page.getByTestId("recovery-code").textContent())!;
}

export const toPatients = (page: Page) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name: "Pacientes" }).click();

/** First run, on Inicio, then to the list of patients. */
export async function createAccess(page: Page) {
  const code = await fillSetup(page);
  await field(page, "Últimos 4 caracteres del código").fill(code.slice(-4));
  await press(page, "Guardar y entrar");
  await expect(heading(page, "¿Quién está enfrente?")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Configura tu óptica" })).toBeVisible();
  await toPatients(page);
  await expect(page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" })).toBeVisible();
}

export const wide = (page: Page) => page.viewportSize()!.width >= 980;
/** Back to the list: on desktop it is always there. */
export const toList = async (page: Page) => { if (!wide(page)) await press(page, "‹ Volver"); };

export async function register(page: Page, name: string, phone: string) {
  await press(page, "Nuevo paciente");
  await expect(heading(page, "Nuevo paciente")).toBeFocused();
  await field(page, "Nombre completo").fill(name);
  await field(page, "Teléfono").fill(phone);
  await press(page, "Guardar paciente");
  await expect(heading(page, name)).toBeVisible();
}

export async function unlock(page: Page) {
  await secret(page, "Contraseña").fill(PASSWORD);
  await press(page, "Entrar");
  await expect(page.locator("header")).toBeVisible();
}

/** Both themes; the app follows the device while the choice is "Automático". */
export async function screenshots(page: Page, name: string) {
  await page.mouse.move(0, 0); // a notice waits while the pointer rests on it, and it can appear under the last click
  await expect(page.getByRole("status", { name: "Avisos" }).filter({ hasText: "guardad" })).toHaveCount(0, { timeout: 6000 }); // the public page has none
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.screenshot({ path: `test-results/capturas/${name}-${theme}-${test.info().project.name}.png` });
  }
}

export async function noSidewaysScroll(page: Page, name: string) {
  const original = page.viewportSize()!;
  for (const [width, height] of [[1280, 800], [980, 700], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".results, .detail")].map((e) => e.clientWidth ? e.scrollWidth - e.clientWidth : 0));
    expect(Math.max(...overflow), `${name} at ${width}`).toBe(0);
    // Both projects set the same widths: one picture of each is enough.
    if (test.info().project.name === "escritorio") await page.screenshot({ path: `test-results/capturas/${name}-${width}-${test.info().project.name}.png` });
  }
  await page.setViewportSize(original);
}

/** Call before loading the page, to be able to `write` in its database. */
export const captureDatabase = (page: Page) =>
  page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: unknown) {
      (window as unknown as { database: Worker }).database = this;
      return (send as (m: unknown) => void).call(this, message);
    } as typeof send;
  });

/** Writes straight to the database of the open app: what a merge from another device would leave. */
export async function write(page: Page, sql: string, method: "run" | "values" = "run") {
  return page.evaluate(([statement, method]) => {
    const worker = (window as unknown as { database: Worker }).database;
    return new Promise<unknown[][]>((done, fail) => {
      worker.addEventListener("message", function reply(e) {
        if (e.data.id !== -1) return;
        worker.removeEventListener("message", reply);
        if (e.data.error) fail(new Error(e.data.error.message)); else done(e.data.value.rows);
      });
      worker.postMessage({ id: -1, op: "query", args: [statement, [], method] });
    });
  }, [sql, method] as const);
}

/** Call instead of the first `goto`. */
export async function start(page: Page) {
  await page.emulateMedia({ colorScheme: "light" });
  await captureDatabase(page);
  await page.goto("/");
}

export const toBackup = async (page: Page) => {
  await press(page, "Configuración");
  await press(page, "Ir a Respaldo");
  await expect(heading(page, "Respaldo")).toBeFocused();
};
export const toHome = async (page: Page) => {
  await page.getByRole("link", { name: /, inicio$/ }).click();
  await expect(heading(page, "¿Quién está enfrente?")).toBeVisible();
  await toPatients(page);
  await expect(page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" })).toBeVisible();
};
export const openPatient = async (page: Page, name: string) => {
  await page.locator(".people a", { hasText: name }).click();
  await expect(heading(page, name)).toBeVisible();
};
export async function changePhone(page: Page, phone: string) {
  const name = (await page.getByRole("heading", { level: 1 }).textContent())!;
  await press(page, "Editar");
  await field(page, "Teléfono").fill(phone);
  await press(page, "Guardar cambios");
  await expect(heading(page, name)).toBeVisible();
}

export const picker = (page: Page) => page.getByLabel("Elegir archivo");
export const pick = (page: Page, buffer: Buffer) => picker(page).setInputFiles({ name: "respaldo.gop", mimeType: "application/octet-stream", buffer });
export const openButton = (page: Page) => page.getByRole("button", { name: "Abrir y entrar" });

/** First run of another device: another browser with its own database, opened from a backup file. */
export async function newDevice(browser: Browser, prepare?: (context: BrowserContext) => Promise<unknown>) {
  const context = await browser.newContext();
  await prepare?.(context);
  const page = await context.newPage();
  await start(page);
  await expect(heading(page, "Crea tu acceso")).toBeFocused();
  await press(page, "Ya uso la app en otro dispositivo");
  await expect(heading(page, "Abre tu respaldo")).toBeFocused();
  return page;
}
export async function secondDevice(browser: Browser, file: Buffer, prepare?: (context: BrowserContext) => Promise<unknown>) {
  const page = await newDevice(browser, prepare);
  await pick(page, file);
  await secret(page, "Contraseña").fill(PASSWORD);
  await openButton(page).click();
  // A restored backup lands on Inicio.
  await expect(heading(page, "¿Quién está enfrente?")).toBeFocused();
  await toPatients(page);
  return page;
}
