/** The backup in Google Drive against a simulated Google, shared between devices. Fictional store and people only. */
import { readFile } from "node:fs/promises";
import { type BrowserContext, expect, test, type Page } from "@playwright/test";
import { SimulatedDrive } from "../test/google-drive";
import {
  changePhone, createAccess, field, heading, noSidewaysScroll, openPatient, press, register, screenshots, secondDevice, start, toBackup, toHome,
  toList, unlock, watch, write,
} from "./helpers";

const NAME = "Zoé Ficticia Núñez";
const PHONE = "4495550102";
const OTHER = "Bruno Ficticio";
const shot = (page: Page, step: string) => screenshots(page, `drive-${step}`);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const search = (page: Page) => press(page, "Buscar cambios");
const UPLOADED = "Listo: el respaldo quedó en tu Drive.";
const QUESTION = /^Hay datos más nuevos en tu Drive, del \d{1,2} de \p{L}+ de \d{4}.*¿Actualizar\?/u;
const backups = (drive: SimulatedDrive) => [...drive.files.values()].filter((f) => f.name.endsWith(".gop"));

type Answer = "grant" | "deny" | "nothing";
/** Google's two addresses. `google.answer` says what the person does in its window. */
function simulate() {
  const drive = new SimulatedDrive();
  const google = { drive, answer: "grant" as Answer, connect: async (context: BrowserContext) => {
    await context.route("https://www.googleapis.com/**", drive.route);
    await context.route("https://accounts.google.com/**", (route) => {
      const asked = new URL(route.request().url()).searchParams;
      if (google.answer === "nothing") return route.fulfill({ contentType: "text/html", body: "<p>Google simulado</p>" });
      const reply = new URLSearchParams({
        state: asked.get("state")!,
        ...(google.answer === "deny" ? { error: "access_denied" } : { access_token: drive.token, expires_in: "3600", scope: asked.get("scope")! }),
      });
      return route.fulfill({ status: 302, headers: { location: `${asked.get("redirect_uri")}#${reply}` } });
    });
  } };
  return google;
}

/** Nothing about people leaves the device: only encrypted bytes and names without personal data. */
function checkPrivacy(drive: SimulatedDrive) {
  expect(backups(drive).length).toBeGreaterThan(0);
  for (const { name, bytes } of backups(drive)) {
    expect(name).toMatch(/^gestor_[0-9a-f]{32}_\d{8}_\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\.gop$/);
    for (const clear of ["Ficticia", "Ficticio", PHONE, "persona@example.com", "SQLite format 3"]) expect(bytes.includes(clear)).toBe(false);
  }
  expect(drive.folders().map((f) => f.name)).toEqual(["Gestor óptica"]);
}

const section = (page: Page, name: string) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name, exact: true });

/** A device with its access and one patient, on the home. */
async function prepare(page: Page, google: ReturnType<typeof simulate>) {
  await google.connect(page.context());
  await start(page);
  await createAccess(page);
  await register(page, NAME, PHONE);
  await toList(page);
}
async function connect(page: Page) {
  await toBackup(page);
  await press(page, "Conectar con Google");
  await expect(page.getByText(UPLOADED)).toBeFocused();
}
async function fileOf(page: Page) {
  await toBackup(page);
  const [download] = await Promise.all([page.waitForEvent("download"), press(page, "Guardar archivo")]);
  return readFile(await download.path());
}
/** Waits for the automatic upload that follows a change. */
const uploadedAfter = (drive: SimulatedDrive, count: number) => expect.poll(() => backups(drive).length, { timeout: 15_000 }).toBeGreaterThan(count);
const stored = (page: Page) => write(page, "SELECT name, phone FROM patient ORDER BY name", "values");

test("without the Google setup it only says so", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("http://localhost:5200/");
  await createAccess(page);
  await toBackup(page);
  await expect(page.getByText(/Google Drive todavía no está disponible/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Google|Buscar cambios/ })).toHaveCount(0);
  await expect(button(page, "Guardar archivo")).toBeVisible();
  await shot(page, "0-not-available");
});

test("connect, cancel, deny, upload, and then by itself after saving", async ({ page }) => {
  test.setTimeout(90_000);
  const google = simulate();
  const problems = await watch(page);
  await prepare(page, google);
  await toBackup(page);
  await expect(page.getByText(/La app solo ve los archivos que ella misma crea/)).toBeVisible();
  await shot(page, "1-explanation");
  await noSidewaysScroll(page, "drive-size-explanation");

  google.answer = "nothing";
  await press(page, "Conectar con Google");
  await expect(page.getByText("Completa el permiso en la ventana de Google.")).toBeFocused();
  await shot(page, "2-waiting");
  await press(page, "Cancelar");
  await expect(page.getByText("Se canceló la conexión con Google.")).toBeFocused();
  google.answer = "deny";
  await press(page, "Conectar con Google");
  await expect(page.getByRole("alert")).toHaveText("No se dio el permiso en Google.");
  await shot(page, "3-denied");
  expect(google.drive.requests).toEqual([]);

  google.answer = "grant";
  await press(page, "Conectar con Google");
  await expect(page.getByText(UPLOADED)).toBeFocused();
  await expect(page.locator(".last-backup")).toContainText(/Último respaldo de este dispositivo: \d{1,2} de/);
  await shot(page, "4-uploaded");
  expect(backups(google.drive)).toHaveLength(1);
  await search(page);
  await expect(page.getByText("Todo está al día.")).toBeFocused();
  await shot(page, "5-up-to-date");

  // From another page, without asking anything.
  await toHome(page);
  await register(page, OTHER, "4495550104");
  await uploadedAfter(google.drive, 1);
  await toList(page);
  await toBackup(page);
  await expect(button(page, "Buscar cambios")).toBeVisible();
  await search(page);
  await expect(page.getByText("Todo está al día.")).toBeFocused();
  checkPrivacy(google.drive);
  expect(problems).toEqual([]);
});

test("a second device updates only after asking", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const google = simulate();
  await prepare(page, google);
  const other = await secondDevice(browser, await fileOf(page), google.connect);
  const problems = await watch(other);
  await connect(page);
  await toHome(page);
  await register(page, OTHER, "4495550104");
  await toList(page);
  await press(page, "Configuración");
  await field(page, "Nombre").fill("Óptica Ficticia");
  await press(page, "Guardar");
  await uploadedAfter(google.drive, 1);
  // Both the patient and the name, whether or not the automatic upload already took them.
  await toBackup(page);
  await search(page);
  await expect(page.getByText(/^(Todo está al día\.|Listo: el respaldo quedó en tu Drive\.)$/)).toBeFocused();

  const before = await stored(other);
  await toBackup(other);
  await press(other, "Conectar con Google");
  await expect(other.locator(".ask p")).toHaveText(QUESTION);
  await expect(other.locator(".ask p")).toBeFocused();
  await expect(other.locator(".ask p")).not.toContainText("se juntarán");
  await shot(other, "6-question");
  await noSidewaysScroll(other, "drive-size-question");
  await press(other, "Ahora no");
  await expect(other.getByText("No se cambió nada. Cuando quieras, toca «Buscar cambios».")).toBeFocused();
  expect(await stored(other)).toEqual(before);

  await search(other);
  await press(other, "Actualizar");
  await expect(other.getByText("Listo: tus datos se actualizaron con los de tu Drive.")).toBeFocused();
  // The brand at once, and the list without reloading.
  await expect(other.locator("header")).toContainText("Óptica Ficticia");
  await expect(other.locator(".shell-notice")).toHaveCount(0);
  await shot(other, "7-updated");
  await toHome(other);
  await expect(other.locator(".people b")).toHaveText([OTHER, NAME]);
  checkPrivacy(google.drive);
  expect(problems).toEqual([]);
  await other.context().close();
});

test("updated but not uploaded: the data is on screen, it says why, and a retry uploads", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const google = simulate();
  await prepare(page, google);
  const other = await secondDevice(browser, await fileOf(page), google.connect);
  await connect(page);
  await toHome(page);
  await register(page, OTHER, "4495550104");
  await toList(page);
  await press(page, "Configuración");
  await field(page, "Nombre").fill("Óptica Ficticia");
  await press(page, "Guardar");
  await uploadedAfter(google.drive, 1);
  // Both the patient and the name, whether or not the automatic upload already took them.
  await toBackup(page);
  await search(page);
  await expect(page.getByText(/^(Todo está al día\.|Listo: el respaldo quedó en tu Drive\.)$/)).toBeFocused();
  await toBackup(other);
  await press(other, "Conectar con Google");
  await expect(other.locator(".ask p")).toBeVisible();

  google.drive.fail = (method, url) => (method === "POST" && url.pathname.startsWith("/upload/") ? { status: 403, reason: "storageQuotaExceeded" } : undefined);
  const count = backups(google.drive).length;
  await press(other, "Actualizar");
  const failed = other.getByRole("alert");
  await expect(failed).toHaveText(/^Tus datos se actualizaron con los de tu Drive, pero no se pudo subir el respaldo\. .*Drive.*/);
  await expect(failed).toBeFocused();
  // Said once, and it is not counted as a backup.
  await expect(other.getByText(/No se pudo respaldar\./)).toHaveCount(0);
  await expect(other.getByText("Todavía no hay un respaldo guardado de este dispositivo.")).toBeVisible();
  await expect(other.getByRole("button", { name: "Deshacer la última unión" })).toBeVisible();
  expect(backups(google.drive)).toHaveLength(count);
  // What was already on screen is read again, not only what gets opened later.
  await expect(other.locator("header")).toContainText("Óptica Ficticia");
  await shot(other, "23-updated-not-uploaded");
  await noSidewaysScroll(other, "drive-size-updated-not-uploaded");
  await toHome(other);
  await expect(other.locator(".people b")).toHaveText([OTHER, NAME]);

  google.drive.fail = () => undefined;
  await toBackup(other);
  await search(other);
  await expect(other.locator(".last-backup")).toContainText("Último respaldo de este dispositivo:");
  expect(backups(google.drive).length).toBeGreaterThan(count);
  checkPrivacy(google.drive);
  await other.context().close();
});

test("both changed: a notice without merging, then the question and the conflict", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const google = simulate();
  await prepare(page, google);
  const other = await secondDevice(browser, await fileOf(page), google.connect);
  await connect(page);
  await toBackup(other);
  await press(other, "Conectar con Google");
  await expect(other.getByText("Todo está al día.")).toBeFocused();

  await toHome(page);
  await openPatient(page, NAME);
  let count = backups(google.drive).length;
  await changePhone(page, "4495550333");
  await uploadedAfter(google.drive, count);

  await toHome(other);
  await openPatient(other, NAME);
  count = backups(google.drive).length;
  await changePhone(other, "4495550222");
  await expect(other.locator(".shell-notice")).toContainText("Hay datos más nuevos en tu Drive.", { timeout: 15_000 });
  // Its own changes are backed up; nothing was merged.
  await uploadedAfter(google.drive, count);
  expect(await stored(other)).toEqual([[NAME, "4495550222"]]);
  await shot(other, "8-notice");
  await noSidewaysScroll(other, "drive-size-notice");

  await other.locator(".shell-notice").getByRole("button", { name: "Ir a Respaldo" }).click();
  await expect(other.locator(".ask p")).toHaveText(QUESTION);
  await expect(other.locator(".ask p")).toContainText("se juntarán los datos de los dos.");
  await shot(other, "9-question-both");
  await press(other, "Actualizar");
  await expect(other.getByRole("heading", { name: "Elige con cuál te quedas" })).toBeFocused();
  await expect(other.getByRole("radio", { name: "En tu Drive 449 555 0333" })).toHaveCount(1);
  await shot(other, "10-conflict");
  await noSidewaysScroll(other, "drive-size-conflict");
  await press(other, "Cancelar");
  await expect(other.getByText("Cancelaste: tus datos no cambiaron.")).toBeFocused();
  expect(await stored(other)).toEqual([[NAME, "4495550222"]]);

  await search(other);
  await press(other, "Actualizar");
  await other.getByRole("radio", { name: "En tu Drive 449 555 0333" }).check();
  await press(other, "Unir");
  await expect(other.getByText("Listo: tus datos se actualizaron con los de tu Drive.")).toBeFocused();
  expect(await stored(other)).toEqual([[NAME, "4495550333"]]);
  checkPrivacy(google.drive);
  await other.context().close();
});

test("Drive offline, permission expired and a backup that cannot be opened", async ({ page }) => {
  test.setTimeout(90_000);
  const google = simulate();
  await prepare(page, google);
  await connect(page);
  google.drive.add({ name: `gestor_${"0".repeat(32)}_00000001_2026-01-01T10-00-00Z.gop`, bytes: Buffer.from("basura") });
  await search(page);
  await expect(page.locator(".backup .ui-warning")).toHaveText("Algún respaldo de tu Drive no se pudo abrir y se dejó fuera. Los demás sí se usaron.");
  await shot(page, "11-unusable");

  google.drive.fail = () => "offline";
  await search(page);
  await expect(page.getByRole("alert")).toHaveText("No hay conexión con Google. Revisa el internet e inténtalo de nuevo.");
  await shot(page, "12-offline");
  // A failing automatic backup is only a status in Respaldo.
  await toHome(page);
  await register(page, OTHER, "4495550104");
  const asked = google.drive.requests.length;
  await expect.poll(() => google.drive.requests.length, { timeout: 15_000 }).toBeGreaterThan(asked);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await toList(page);
  await toBackup(page);
  await expect(page.getByText(/No se pudo respaldar\. No hay conexión con Google/)).toBeVisible();
  await shot(page, "13-automatic-failed");

  google.drive.fail = () => undefined;
  google.drive.token = "another";
  await search(page);
  await expect(page.getByRole("alert")).toHaveText("El permiso de Google venció o no se ha dado. Vuelve a conectar con Google.");
  await expect(page.getByText(/El permiso de Google dura poco/)).toBeVisible();
  await shot(page, "14-expired");
  const count = backups(google.drive).length;
  await search(page); // signs in again
  await expect(page.getByText(UPLOADED)).toBeFocused();
  expect(backups(google.drive).length).toBeGreaterThan(count);
});

test("locking during an upload stops everything", async ({ page }) => {
  const google = simulate();
  await prepare(page, google);
  await connect(page);
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  let holding = false;
  await page.context().route("https://www.googleapis.com/upload/**", async (route) => {
    if (route.request().method() === "POST") {
      holding = true;
      await held;
    }
    await google.drive.route(route);
  });
  await toHome(page);
  await register(page, OTHER, "4495550104");
  await expect.poll(() => holding, { timeout: 15_000 }).toBe(true);
  await press(page, "Bloquear");
  await expect(heading(page, "Entrar")).toBeVisible();
  const asked = google.drive.requests.length;
  release();
  await page.waitForTimeout(6000); // longer than the pause before an automatic upload
  // Only what was already on the way; not even the check of what was uploaded.
  expect(google.drive.requests.slice(asked).filter((r) => r.method !== "POST")).toEqual([]);
  await unlock(page);
  await toBackup(page);
  await expect(page.getByText(/El permiso de Google dura poco/)).toBeVisible();
});

test("three days without a backup warn loudly until a confirmed one", async ({ page }) => {
  const google = simulate();
  await prepare(page, google);
  const warning = page.locator(".shell-warning");
  await expect(warning).toHaveCount(0);
  const later = async (days: number) => {
    await page.clock.setFixedTime(Date.now() + days * 24 * 3600_000);
    await page.reload();
    await unlock(page);
  };
  await later(4);
  await expect(warning).toContainText("Llevas 3 días o más sin respaldar tus cambios.");
  await shot(page, "15-warning");
  await noSidewaysScroll(page, "drive-size-warning");

  await warning.getByRole("button", { name: "Respaldar ahora" }).click();
  await expect(heading(page, "Respaldo")).toBeFocused();
  await expect(warning).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), press(page, "Guardar archivo")]);
  await download.path();
  // Starting the download is not yet a backup.
  await expect(page.getByText("¿Ya viste el archivo en tus descargas?")).toBeVisible();
  await expect(warning).toBeVisible();
  await shot(page, "16-confirm-file");
  await press(page, "Sí, ya está guardado");
  await expect(page.getByText("Anotado: ese archivo cuenta como tu último respaldo.")).toBeFocused();
  await expect(warning).toHaveCount(0);
  await expect(page.locator(".last-backup")).toContainText("Último respaldo de este dispositivo:");

  // The file does not cover what comes later.
  await toHome(page);
  await register(page, OTHER, "4495550104");
  await expect(warning).toHaveCount(0);
  await later(8);
  await expect(warning).toBeVisible();
});

test("without the permission the home says so, and only the most important notice", async ({ page }) => {
  test.setTimeout(90_000);
  const google = simulate();
  await prepare(page, google);
  const notice = page.locator(".shell-notice");
  await connect(page);
  await expect(notice).toHaveCount(0);
  // The token lives only in memory: a reload loses it.
  await page.reload();
  await unlock(page);
  await expect(page.locator(".shell-notice, .shell-warning")).toHaveCount(0); // on Respaldo
  await toHome(page);
  await expect(notice).toContainText("El permiso de Google terminó: tus cambios ya no se respaldan solos.");
  await shot(page, "17-no-permission");
  await noSidewaysScroll(page, "drive-size-no-permission");
  await notice.getByRole("button", { name: "Buscar cambios" }).click();
  await expect(heading(page, "Respaldo")).toBeFocused();
  await expect(notice).toHaveCount(0);
  await press(page, "Buscar cambios"); // signs in again
  await expect(page.getByText("Todo está al día.")).toBeFocused();
  await toHome(page);
  await expect(notice).toHaveCount(0);

  // It ends with the app open.
  google.drive.token = "another";
  await register(page, OTHER, "4495550104");
  await expect(notice).toContainText("El permiso de Google terminó", { timeout: 15_000 });

  // With three days pending, only the warning.
  await page.clock.setFixedTime(Date.now() + 4 * 24 * 3600_000);
  await page.reload();
  await unlock(page);
  await expect(page.locator(".shell-warning")).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test("an automatic failure is seen with an older message on screen, and says what works", async ({ page }) => {
  const google = simulate();
  await prepare(page, google);
  await connect(page);
  await toHome(page);

  // The change is followed by the upload a few seconds later: by then a success message is on screen.
  const failingAfter = async (name: string, phone: string) => {
    await register(page, name, phone);
    await toList(page);
    await toBackup(page);
    await press(page, "Guardar archivo");
    await expect(page.getByText(/Se inició la descarga/)).toBeVisible();
  };
  google.drive.fail = () => "offline";
  await failingAfter(OTHER, "4495550104");
  await expect(page.getByText(/No se pudo respaldar\. No hay conexión con Google.*Se volverá a intentar con el próximo cambio/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Se inició la descarga/)).toBeVisible();

  google.drive.fail = () => undefined;
  google.drive.token = "another";
  await toHome(page);
  await failingAfter("Carla Ficticia", "4495550105");
  const failure = page.getByText(/No se pudo respaldar\. El permiso de Google venció/);
  await expect(failure).toContainText("Toca «Buscar cambios» para intentarlo de nuevo.", { timeout: 15_000 });
  await expect(failure).not.toContainText("próximo cambio");
  await shot(page, "18-failed-expired");
});

test("leaving while it updates: what is on screen is still read again", async ({ page, browser }) => {
  const google = simulate();
  await prepare(page, google);
  const other = await secondDevice(browser, await fileOf(page), google.connect);
  await connect(page);
  await toHome(page);
  await register(page, OTHER, "4495550104");
  await uploadedAfter(google.drive, 1);

  await toBackup(other);
  await press(other, "Conectar con Google");
  await expect(other.locator(".ask p")).toBeVisible();
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await other.context().route(/alt=media/, async (route) => {
    await held;
    await route.fallback();
  });
  await press(other, "Actualizar");
  // Leaving now would lose the result or the choice it asks for.
  await section(other, "Pacientes").click();
  await expect(other.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(other, "Salir sin guardar");
  await expect(other.locator(".people b")).toHaveText([NAME]);
  release();
  await expect(other.locator(".people b")).toHaveText([OTHER, NAME]);
  await other.context().close();
});

test("leaving for Inicio while it updates: it is read again when the data arrives", async ({ page, browser }) => {
  const google = simulate();
  await prepare(page, google);
  const other = await secondDevice(browser, await fileOf(page), google.connect);
  await connect(page);
  await section(page, "Ventas").click();
  await press(page, "Nueva venta");
  await press(page, "Solo micas");
  await field(page, "Precio c/u").fill("100");
  await press(page, "Guardar venta");
  await expect(page.getByRole("heading", { level: 1, name: /^Venta / })).toBeVisible();
  await uploadedAfter(google.drive, 1);

  await toBackup(other);
  await press(other, "Conectar con Google");
  await expect(other.locator(".ask p")).toBeVisible();
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await other.context().route(/alt=media/, async (route) => {
    await held;
    await route.fallback();
  });
  await press(other, "Actualizar");
  await other.getByRole("link", { name: /, inicio$/ }).click();
  await press(other, "Salir sin guardar");
  const jobs = other.getByRole("region", { name: "Por entregar" });
  await expect(jobs).toContainText("cuando registres una venta");
  release();
  await expect(jobs.getByRole("link", { name: /Sin paciente/ })).toBeVisible();
  await other.context().close();
});

test("undo the last merge: it backs up first, stops if that fails, and Drive offers it again", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const google = simulate();
  await prepare(page, google);
  const other = await secondDevice(browser, await fileOf(page), google.connect);
  await connect(page);
  await toHome(page);
  await register(page, OTHER, "4495550104");
  await uploadedAfter(google.drive, 1);
  await toBackup(other);
  await press(other, "Conectar con Google");
  await press(other, "Actualizar");
  await expect(other.getByText("Listo: tus datos se actualizaron con los de tu Drive.")).toBeFocused();

  const open = button(other, "Deshacer la última unión");
  const dialog = other.getByRole("dialog", { name: "¿Deshacer la última unión?" });
  const names = async () => (await stored(other)).map((r) => r[0]);
  google.drive.fail = () => "offline";
  await toHome(other);
  await register(other, "Carla Ficticia", "4495550105");
  await toList(other);
  await toBackup(other);
  await open.click();
  await expect(dialog.getByRole("button")).toHaveText(["Respaldar y deshacer", "Cancelar"]);
  await shot(other, "20-undo-question");
  await press(other, "Respaldar y deshacer");
  await expect(dialog.getByRole("alert")).toHaveText("No se deshizo nada, porque no se pudo respaldar antes. No hay conexión con Google. Revisa el internet e inténtalo de nuevo.");
  await expect(dialog.getByRole("button")).toHaveText(["Guardar archivo", "Respaldar y deshacer", "Deshacer sin respaldar", "Cancelar"]);
  expect(await names()).toEqual([OTHER, "Carla Ficticia", NAME]);
  await shot(other, "21-undo-failed");
  await noSidewaysScroll(other, "drive-size-undo-failed");

  google.drive.fail = () => undefined;
  const count = backups(google.drive).length;
  await press(other, "Respaldar y deshacer");
  await expect(other.getByText("Listo: se deshizo la unión. Si esos datos están en tu Drive, «Buscar cambios» te los ofrecerá otra vez.")).toBeFocused();
  expect(backups(google.drive).length).toBe(count + 1);
  expect(await names()).toEqual([NAME]);
  await expect(other.locator(".last-backup")).toContainText("Último respaldo de este dispositivo:");
  await shot(other, "22-undone");

  // The automatic backup, after a new change, uploads and does not merge.
  await toHome(other);
  await register(other, "Diana Ficticia", "4495550106");
  await uploadedAfter(google.drive, count + 1);
  await expect(other.locator(".shell-notice")).toContainText("Hay datos más nuevos en tu Drive.", { timeout: 15_000 });
  expect(await names()).toEqual(["Diana Ficticia", NAME]);

  await other.reload();
  await unlock(other);
  await toBackup(other);
  await search(other);
  await expect(other.locator(".ask p")).toHaveText(QUESTION);
  await press(other, "Actualizar");
  await expect(other.getByText("Listo: tus datos se actualizaron con los de tu Drive.")).toBeFocused();
  expect(await names()).toEqual([OTHER, "Carla Ficticia", "Diana Ficticia", NAME]);
  checkPrivacy(google.drive);
  await other.context().close();
});
