/** Respaldo with the manual file, between separate browsers. Fictional store and people only. */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import {
  changePhone, createAccess, EMAIL, field, fillSetup, heading, newDevice, noSidewaysScroll, openButton, openPatient, PASSWORD, pick, picker, press,
  register, screenshots, secondDevice, secret, start, toBackup, toHome, toList, toPatients, unlock, watch, write,
} from "./helpers";

const NAME = "Zoé Ficticia Núñez";
const shot = (page: Page, step: string) => screenshots(page, `backup-${step}`);
const group = (page: Page, name: string) => page.getByRole("group", { name });
const radio = (page: Page, within: string, name: string | RegExp) => group(page, within).getByRole("radio", { name });
const join = (page: Page) => page.getByRole("button", { name: "Unir", exact: true });
/** In every conflict on screen, this device's option is drawn first. */
const mineFirst = (page: Page, count: number) =>
  expect(page.locator(".conflicts fieldset .option:first-child label")).toHaveText(Array(count).fill(/este dispositivo/));

/** First run, keeping the recovery code. */
async function createStore(page: Page) {
  const code = await fillSetup(page);
  await field(page, "Últimos 4 caracteres del código").fill(code.slice(-4));
  await press(page, "Guardar y entrar");
  await expect(page.locator("header")).toBeVisible();
  return code;
}

/** From any screen: saves the file and leaves the page on Respaldo. */
async function saveFile(page: Page) {
  await toBackup(page);
  const [download] = await Promise.all([page.waitForEvent("download"), press(page, "Guardar archivo")]);
  expect(download.suggestedFilename()).toMatch(/^respaldo-gestor-\d{4}-\d\d-\d\d\.gop$/);
  await expect(page.getByText(/no avisa si el archivo quedó guardado/)).toBeVisible();
  return readFile(await download.path());
}

async function merge(page: Page, file: Buffer, message: string | RegExp = "Listo: se unieron los datos del archivo.") {
  await toBackup(page);
  await pick(page, file);
  await expect(page.getByText(message)).toBeFocused();
}

async function recordExam(page: Page, sphere: string) {
  await press(page, "Nuevo examen");
  await page.locator('input[name="right.sphere"]').fill(sphere);
  await press(page, "Guardar examen");
  await expect(page.getByRole("button", { name: "Editar examen" })).toBeVisible();
}
async function correctExam(page: Page, sphere: string) {
  await press(page, "Editar examen");
  await page.locator('input[name="right.sphere"]').fill(sphere);
  await press(page, "Guardar cambios");
  await expect(page.locator(".rx")).toContainText(sphere);
}
async function configure(page: Page, name: string, palette: string) {
  await press(page, "Configuración");
  await field(page, "Nombre").fill(name);
  await press(page, palette);
  await press(page, "Guardar");
  await expect(page).toHaveTitle(name);
}
test.beforeEach(async ({ page }) => { await start(page); });

test("save the file, merge it again and refuse what cannot be used", async ({ page, browser }) => {
  const problems = await watch(page);
  await page.reload();
  await createAccess(page);
  await register(page, NAME, "4495550102");
  await toList(page);

  // Unsaved changes of Configuración are asked about before going to Respaldo.
  await press(page, "Configuración");
  await field(page, "Nombre").fill("Sin guardar");
  await press(page, "Ir a Respaldo");
  await expect(page.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(page, "Seguir editando");
  await expect(field(page, "Nombre")).toHaveValue("Sin guardar");
  await press(page, "Ir a Respaldo");
  await press(page, "Salir sin guardar");
  await expect(heading(page, "Respaldo")).toBeFocused();
  await expect(page).toHaveURL(/#respaldo$/);
  await press(page, "‹ Volver");
  await expect(heading(page, "Configuración")).toBeVisible();

  const file = await saveFile(page);
  expect(file.subarray(0, 8).toString()).toBe("GOPTRESP");
  for (const clear of ["Ficticia", "4495550102", "SQLite format 3"]) expect(file.includes(clear)).toBe(false);
  await expect(picker(page)).not.toHaveAttribute("accept");
  await shot(page, "1-saved");
  await noSidewaysScroll(page, "backup-size-page");

  // Twice in a row, the same file counts both times.
  for (let i = 0; i < 2; i++) {
    await pick(page, file);
    await expect(page.getByText("Ese archivo no trae nada nuevo. No se cambió nada.")).toBeFocused();
  }
  await shot(page, "2-nothing-new");

  const stranger = await (await browser.newContext()).newPage();
  await start(stranger);
  await createAccess(stranger);
  await register(stranger, "Ajena Ficticia", "4495550103");
  await toList(stranger);
  await pick(page, await saveFile(stranger));
  await expect(page.getByRole("alert")).toHaveText("El respaldo es de otra óptica; no se cambió nada.");
  await shot(page, "3-other-store");
  await pick(page, Buffer.from("esto no es un respaldo"));
  await expect(page.getByRole("alert")).toHaveText("No se pudo abrir el respaldo; no se cambió nada. El archivo no es un respaldo del gestor.");
  await toHome(page);
  await expect(page.locator(".people b")).toHaveText([NAME]);
  await stranger.context().close();
  expect(problems).toEqual([]);
});

test("leaving while a file is being merged asks first", async ({ page }) => {
  await createAccess(page);
  await toBackup(page);
  // The file never finishes being read.
  await page.evaluate(() => { Blob.prototype.arrayBuffer = () => new Promise(() => {}); });
  await pick(page, Buffer.from("ficticio"));
  await expect(page.getByText("Uniendo…")).toBeVisible();
  await page.getByRole("link", { name: /, inicio$/ }).click();
  await expect(page.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(page, "Seguir editando");
  await expect(heading(page, "Respaldo")).toBeVisible();
});

test("a new patient from another device appears without reloading and stays", async ({ page, browser }) => {
  const problems = await watch(page);
  await page.reload();
  await createAccess(page);
  await register(page, NAME, "4495550102");
  await toList(page);
  const other = await secondDevice(browser, await saveFile(page));
  await expect(other.locator(".people b")).toHaveText([NAME]);
  await register(other, "Bruno Ficticio", "4495550104");
  await toList(other);

  await toHome(page);
  await merge(page, await saveFile(other));
  await toHome(page);
  await expect(page.locator(".people b")).toHaveText(["Bruno Ficticio", NAME]);
  await page.reload();
  await unlock(page);
  await expect(page.locator(".people b")).toHaveText(["Bruno Ficticio", NAME]);
  await other.context().close();
  expect(problems).toEqual([]);
});

test("conflicts: cancel changes nothing and choosing applies exactly what was chosen", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const problems = await watch(page);
  await page.reload();
  await createAccess(page);
  await configure(page, "Óptica Ficticia", "Bosque");
  await toHome(page);
  await register(page, NAME, "4495550102");
  await recordExam(page, "-1.00");
  await toList(page);
  const other = await secondDevice(browser, await saveFile(page));
  await expect(other).toHaveTitle("Óptica Ficticia");

  await openPatient(other, NAME);
  await changePhone(other, "4495550222");
  await correctExam(other, "-2.00");
  await configure(other, "Óptica del Otro", "Vino");
  await toHome(other);
  const file = await saveFile(other);

  await toHome(page);
  await openPatient(page, NAME);
  await changePhone(page, "4495550333");
  await correctExam(page, "-3.00");
  await configure(page, "Óptica de Aquí", "Grafito");
  const colorOf = () => page.evaluate(() => document.documentElement.style.getPropertyValue("--primario-claro"));
  const mine = await colorOf();

  const phone = `${NAME} · Teléfono`, exam = `${NAME} · Examen de la vista`, name = "Tu óptica · Nombre", brand = "Tu óptica · Logo y colores";
  await toBackup(page);
  await pick(page, file);
  await expect(page.getByRole("heading", { name: "Elige con cuál te quedas" })).toBeFocused();
  await expect(page.locator(".conflicts fieldset")).toHaveCount(4);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(join(page)).toBeDisabled();
  await expect(radio(page, phone, "En este dispositivo 449 555 0333")).toHaveCount(1);
  await expect(radio(page, phone, "En el archivo 449 555 0222")).toHaveCount(1);
  await expect(radio(page, exam, "En el archivo")).toHaveAccessibleDescription(/-2\.00/);
  await expect(radio(page, exam, "En este dispositivo")).toHaveAccessibleDescription(/-3\.00/);
  await expect(radio(page, name, "En el archivo Óptica del Otro")).toHaveCount(1);
  await mineFirst(page, 4);
  await shot(page, "4-conflicts");
  await page.screenshot({ path: `test-results/capturas/backup-4-conflicts-full-${test.info().project.name}.png`, fullPage: true });
  await noSidewaysScroll(page, "backup-size-conflicts");
  // The page not scrolling is not enough: a table must not stick out of its card either.
  const original = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await page.locator(".option").evaluateAll((all) => Math.max(...all.map((e) => e.scrollWidth - e.clientWidth)))).toBe(0);
  await page.screenshot({ path: `test-results/capturas/backup-size-conflicts-320-full-${test.info().project.name}.png`, fullPage: true });
  await page.setViewportSize(original);

  // Leaving in the middle asks first.
  await press(page, "‹ Volver");
  await expect(page.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(page, "Seguir editando");
  await page.goBack();
  await expect(page.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(page, "Seguir editando");
  await expect(page.locator(".conflicts fieldset")).toHaveCount(4);

  await press(page, "Cancelar");
  await expect(page.getByText("Cancelaste: no se cambió nada.")).toBeFocused();
  await expect(page).toHaveTitle("Óptica de Aquí");
  await toHome(page);
  await openPatient(page, NAME);
  await expect(page.locator(".record").getByText("449 555 0333", { exact: true })).toBeVisible();
  await expect(page.locator(".rx")).toContainText("-3.00");

  // With the keyboard alone: Tab between groups, arrows inside one.
  await toBackup(page);
  await pick(page, file);
  await expect(page.getByRole("heading", { name: "Elige con cuál te quedas" })).toBeFocused();
  const wanted = new Map([[phone, "En el archivo"], [exam, "En este dispositivo"], [name, "En el archivo"], [brand, "En el archivo"]]);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    const title = (await page.locator("fieldset:has(input:focus) legend").textContent())!;
    const target = group(page, title).getByRole("radio", { name: new RegExp(`^${wanted.get(title)}`) });
    await page.keyboard.press("Space");
    if (!(await target.isChecked())) await page.keyboard.press("ArrowDown");
    await expect(target).toBeChecked();
    await expect(target).toBeFocused();
  }
  await expect(join(page)).toBeEnabled();
  await page.screenshot({ path: `test-results/capturas/backup-5-chosen-full-${test.info().project.name}.png`, fullPage: true });
  await page.keyboard.press("Tab"); // Cancelar
  await page.keyboard.press("Tab");
  await expect(join(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Listo: se unieron los datos del archivo.")).toBeFocused();

  // Header and colours at once.
  await expect(page).toHaveTitle("Óptica del Otro");
  await expect(page.locator("header")).toContainText("Óptica del Otro");
  expect(await colorOf()).not.toBe(mine);
  await toHome(page);
  await openPatient(page, NAME);
  await expect(page.locator(".record").getByText("449 555 0222", { exact: true })).toBeVisible();
  await expect(page.locator(".rx")).toContainText("-3.00");
  // The choice is remembered: the same file does not ask again.
  await merge(page, file, "Ese archivo no trae nada nuevo. No se cambió nada.");
  await other.context().close();
  expect(problems).toEqual([]);
});

test("data that changes while choosing: nothing is applied and only that is chosen again", async ({ page, browser }) => {
  const problems = await watch(page);
  await page.reload();
  await createAccess(page);
  await configure(page, "Óptica Ficticia", "Bosque");
  await toHome(page);
  await register(page, NAME, "4495550102");
  await toList(page);
  const other = await secondDevice(browser, await saveFile(page));
  await openPatient(other, NAME);
  await changePhone(other, "4495550222");
  await toList(other);
  // Not in conflict: it shows whether anything was applied.
  await register(other, "Bruno Ficticio", "4495550104");
  await toList(other);
  await configure(other, "Óptica del Otro", "Bosque");
  await toHome(other);
  const file = await saveFile(other);

  await toHome(page);
  await openPatient(page, NAME);
  await changePhone(page, "4495550333");
  await configure(page, "Óptica de Aquí", "Bosque");
  const stored = () => write(page, `SELECT (SELECT group_concat(name || ' ' || phone, ', ') FROM (SELECT name, phone FROM patient ORDER BY name)),
    (SELECT value FROM setting WHERE key = 'store-name')`, "values");

  const phone = `${NAME} · Teléfono`, name = "Tu óptica · Nombre";
  await toBackup(page);
  await pick(page, file);
  await radio(page, phone, /^En el archivo/).check();
  await radio(page, name, /^En el archivo/).check();
  await write(page, "UPDATE patient SET phone = '4495550444'");
  await join(page).click();

  await expect(page.getByRole("alert")).toHaveText("Los datos de este dispositivo cambiaron mientras elegías. Revisa y vuelve a elegir.");
  expect(await stored()).toEqual([[`${NAME} 4495550444`, "Óptica de Aquí"]]);
  await expect(page).toHaveTitle("Óptica de Aquí");
  await mineFirst(page, 2);
  await expect(radio(page, phone, "En este dispositivo 449 555 0444")).not.toBeChecked();
  await expect(radio(page, phone, "En el archivo 449 555 0222")).not.toBeChecked();
  await expect(radio(page, name, "En el archivo Óptica del Otro")).toBeChecked();
  await expect(join(page)).toBeDisabled();
  await shot(page, "7-changed-meanwhile");

  await radio(page, phone, /^En este dispositivo/).check();
  await join(page).click();
  await expect(page.getByText("Listo: se unieron los datos del archivo.")).toBeFocused();
  expect(await stored()).toEqual([[`Bruno Ficticio 4495550104, ${NAME} 4495550444`, "Óptica del Otro"]]);
  await expect(page).toHaveTitle("Óptica del Otro");
  await other.context().close();
  expect(problems).toEqual([]);
});

test("a technical message is never shown; the one about free space is", async ({ page }) => {
  // The database worker answers the reading of the file with the error asked for.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: { id: number; op: string }) {
      const w = window as unknown as { failRead?: object };
      if (w.failRead && message.op === "read")
        return void setTimeout(() => this.onmessage?.(new MessageEvent("message", { data: { id: message.id, error: w.failRead } })), 50);
      return (send as (m: unknown) => void).call(this, message);
    } as typeof send;
  });
  await page.reload();
  await createAccess(page);
  const file = await saveFile(page);
  const fail = (code: string, message: string) =>
    page.evaluate((error) => { (window as unknown as { failRead: object }).failRead = error; }, { code, message });

  await fail("unexpected", "SQLITE_ERROR: simulated technical message");
  await pick(page, file);
  await expect(page.getByRole("alert")).toHaveText("Algo falló y no se pudo terminar. Recarga la app, revisa tus datos y vuelve a intentar.");
  const full = "No se pudo usar el almacenamiento de este dispositivo; no se cambió nada. Puede faltar espacio libre: revísalo y vuelve a intentar.";
  await fail("failure", full);
  await pick(page, file);
  await expect(page.getByRole("alert")).toHaveText(full);
});

test("the password changed on both: it is chosen without seeing it and used from the next entry", async ({ page, browser }) => {
  const code = await createStore(page);
  const other = await secondDevice(browser, await saveFile(page));

  const recover = async (device: Page, password: string) => {
    await press(device, "Bloquear");
    await press(device, "Olvidé mi contraseña");
    await field(device, "Código de recuperación").fill(code);
    await secret(device, "Contraseña nueva").fill(password);
    await secret(device, "Repetir contraseña").fill(password);
    await press(device, "Cambiar contraseña y entrar");
    await expect(device.locator("header")).toBeVisible();
  };
  await recover(other, "clave ficticia del otro");
  await toHome(other);
  const file = await saveFile(other);
  await toHome(page);
  await recover(page, "clave ficticia de aqui");

  await toBackup(page);
  await pick(page, file);
  await expect(page.locator(".conflicts fieldset")).toHaveCount(1);
  await expect(page.getByText("La que elijas es la que usarás desde la próxima vez que entres.")).toBeVisible();
  // Although the values are random, this device's comes first.
  await expect(page.locator(".option")).toHaveText(["La contraseña de este dispositivo", "La contraseña del otro dispositivo"]);
  await shot(page, "6-password");
  await page.getByRole("radio", { name: "La contraseña del otro dispositivo" }).check();
  await join(page).click();
  await expect(page.getByText("Listo: se unieron los datos del archivo.")).toBeFocused();

  await press(page, "Bloquear");
  await secret(page, "Contraseña").fill("clave ficticia de aqui");
  await press(page, "Entrar");
  await expect(page.getByText("La contraseña no es correcta.")).toBeVisible();
  await secret(page, "Contraseña").fill("clave ficticia del otro");
  await press(page, "Entrar");
  await expect(page.locator("header")).toBeVisible();
  await other.context().close();
});

test("first run from a backup: errors at their field, the way back, and a round trip", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const problems = await watch(page);
  await page.reload();
  const code = await createStore(page);
  await configure(page, "Óptica Ficticia", "Vino");
  await field(page, "WhatsApp de la óptica (opcional)").fill("4495550100");
  await press(page, "Guardar");
  // The earlier notice may still be there: the button is what says that this save ended.
  await expect(page.getByRole("button", { name: "Guardar", exact: true })).toBeEnabled();
  await toHome(page);
  await register(page, NAME, "4495550102");
  await recordExam(page, "-1.00");
  await toList(page);
  const colorOf = (device: Page) => device.evaluate(() => document.documentElement.style.getPropertyValue("--primario-claro"));
  const file = await saveFile(page);

  const other = await (await browser.newContext()).newPage();
  const otherProblems = await watch(other);
  await start(other);
  await expect(heading(other, "Crea tu acceso")).toBeFocused();
  await shot(other, "8-first-run");
  await noSidewaysScroll(other, "backup-size-first-run");
  // Visible without scrolling on a small phone.
  const original = other.viewportSize()!;
  await other.setViewportSize({ width: 320, height: 568 });
  await expect(other.getByRole("button", { name: "Ya uso la app en otro dispositivo" })).toBeInViewport({ ratio: 1 });
  await other.setViewportSize(original);

  // With the keyboard: from the heading, the first stop. And the way back.
  await other.keyboard.press("Tab");
  await expect(other.getByRole("button", { name: "Ya uso la app en otro dispositivo" })).toBeFocused();
  await other.keyboard.press("Enter");
  await expect(heading(other, "Abre tu respaldo")).toBeFocused();
  await press(other, "Volver");
  await expect(heading(other, "Crea tu acceso")).toBeFocused();
  await press(other, "Ya uso la app en otro dispositivo");
  await expect(heading(other, "Abre tu respaldo")).toBeFocused();
  // Without the other device: which file of the Drive to take.
  await expect(other.getByText(/¿Perdiste ese dispositivo\?.*«Gestor óptica».*más reciente/)).toBeVisible();
  await expect(picker(other)).not.toHaveAttribute("accept");
  await other.keyboard.press("Tab");
  await expect(picker(other)).toBeFocused();
  await shot(other, "9-restore");
  await noSidewaysScroll(other, "backup-size-restore");

  const password = secret(other, "Contraseña");
  await openButton(other).click();
  await expect(picker(other)).toHaveAccessibleDescription("Elige el archivo de respaldo");
  await expect(picker(other)).toBeFocused();
  await expect(password).toHaveAccessibleDescription("Escribe tu contraseña");

  await pick(other, Buffer.from("esto no es un respaldo"));
  await expect(other.getByText("Archivo: respaldo.gop")).toBeVisible();
  await password.fill(PASSWORD);
  await openButton(other).click();
  await expect(picker(other)).toHaveAccessibleDescription(/El archivo no es un respaldo del gestor\.$/);

  await pick(other, file);
  await password.fill("clave equivocada");
  await password.press("Enter");
  await expect(password).toHaveAccessibleDescription("La contraseña no es correcta. Usa la que tenía tu óptica cuando se guardó el archivo.");
  await expect(password).toBeFocused();
  await shot(other, "10-restore-wrong");
  await noSidewaysScroll(other, "backup-size-restore-wrong");

  await press(other, "Olvidé mi contraseña");
  await field(other, "Código de recuperación").fill("2222-2222");
  await openButton(other).click();
  await expect(field(other, "Código de recuperación")).toHaveAccessibleDescription(/^El código de recuperación no es correcto\./);
  await shot(other, "11-restore-code");
  await press(other, "Usar mi contraseña");
  await password.fill(PASSWORD);
  await openButton(other).click();

  // Straight in, already as the store.
  await expect(other.locator("header")).toContainText("Óptica Ficticia");
  await expect(other).toHaveTitle("Óptica Ficticia");
  expect(await colorOf(other)).toBe(await colorOf(page));
  await expect(heading(other, "¿Quién está enfrente?")).toBeVisible();
  await toPatients(other);
  await expect(other.locator(".people b")).toHaveText([NAME]);
  await expect(other.locator(".setup-notice")).toHaveCount(0);
  await openPatient(other, NAME);
  await expect(other.locator(".rx")).toContainText("-1.00");
  await toList(other);
  await press(other, "Configuración");
  await expect(field(other, "WhatsApp de la óptica (opcional)")).toHaveValue(/449\s?555\s?0100/);
  await toHome(other);

  await other.reload();
  await expect(field(other, "Correo")).toHaveValue(EMAIL);
  await unlock(other);
  await press(other, "Bloquear");
  await press(other, "Olvidé mi contraseña");
  await field(other, "Código de recuperación").fill(code);
  await secret(other, "Contraseña nueva").fill(PASSWORD);
  await secret(other, "Repetir contraseña").fill(PASSWORD);
  await press(other, "Cambiar contraseña y entrar");
  await expect(other.locator("header")).toBeVisible();

  // Back again: what the second device adds reaches the first.
  await toHome(other);
  await register(other, "Bruno Ficticio", "4495550104");
  await toList(other);
  await openPatient(other, NAME);
  await changePhone(other, "4495550222");
  await toList(other);
  await toHome(page);
  await merge(page, await saveFile(other));
  await toHome(page);
  await expect(page.locator(".people b")).toHaveText(["Bruno Ficticio", NAME]);
  await openPatient(page, NAME);
  await expect(page.locator(".record").getByText("449 555 0222", { exact: true })).toBeVisible();
  await other.context().close();
  expect([...problems, ...otherProblems]).toEqual([]);
});

test("first run from a backup with the recovery code", async ({ page, browser }) => {
  const code = await createStore(page);
  const file = await saveFile(page);
  const other = await newDevice(browser);
  await pick(other, file);
  await press(other, "Olvidé mi contraseña");
  await field(other, "Código de recuperación").fill(code.toLowerCase());
  await openButton(other).click();
  await expect(other.locator("header")).toBeVisible();
  await other.reload();
  await unlock(other);
  await other.context().close();
});

test("undo the last merge without Drive: cancel, save the file, confirm, and enter with the previous password", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const problems = await watch(page);
  await page.reload();
  const code = await createStore(page);
  await register(page, NAME, "4495550102");
  await toList(page);
  const other = await secondDevice(browser, await saveFile(page));
  await expect(page.getByRole("heading", { name: "Última unión" })).toHaveCount(0);
  await register(other, "Bruno Ficticio", "4495550104");
  await toList(other);
  await press(other, "Bloquear");
  await press(other, "Olvidé mi contraseña");
  await field(other, "Código de recuperación").fill(code);
  await secret(other, "Contraseña nueva").fill("clave ficticia nueva");
  await secret(other, "Repetir contraseña").fill("clave ficticia nueva");
  await press(other, "Cambiar contraseña y entrar");
  await expect(other.locator("header")).toBeVisible();
  await configure(other, "Óptica del Otro", "Vino");
  await toHome(other);

  await toHome(page);
  await merge(page, await saveFile(other));
  await expect(page).toHaveTitle("Óptica del Otro");
  await toHome(page);
  await register(page, "Carla Ficticia", "4495550105");
  await toList(page);
  await toBackup(page);
  const everyone = ["Bruno Ficticio", "Carla Ficticia", NAME];

  const dialog = page.getByRole("dialog", { name: "¿Deshacer la última unión?" });
  const open = page.getByRole("button", { name: "Deshacer la última unión" });
  await expect(page.getByText(/^La última vez que se unieron datos en este dispositivo fue el \d{1,2} de/)).toBeVisible();
  await open.scrollIntoViewIfNeeded();
  await shot(page, "20-undo-offer");
  await noSidewaysScroll(page, "backup-size-undo-offer");
  await open.click();
  await expect(dialog).toContainText("también todo lo que capturaste aquí después");
  await expect(dialog).toContainText("volverá la contraseña que tenías antes de la unión");
  await expect(dialog.getByRole("button")).toHaveText(["Guardar archivo", "Deshacer sin respaldar", "Cancelar"]);
  await shot(page, "21-undo-question");
  await noSidewaysScroll(page, "backup-size-undo");
  await press(page, "Cancelar");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await toHome(page);
  await expect(page.locator(".people b")).toHaveText(everyone);

  await toBackup(page);
  await open.click();
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Guardar archivo" }).click()]);
  const saved = await readFile(await download.path());
  await expect(dialog.getByText(/no avisa si el archivo quedó guardado/)).toBeFocused();
  await shot(page, "22-undo-saved");
  await press(page, "Ya está guardado, deshacer");
  await expect(page.getByText(/^Listo: se deshizo la unión\..*usa la contraseña que tenías antes de la unión\.$/)).toBeFocused();
  await expect(open).toHaveCount(0);
  await shot(page, "23-undone");
  // The screens at once.
  await expect(page).toHaveTitle("Gestor óptica");
  await toHome(page);
  await expect(page.locator(".people b")).toHaveText([NAME]);

  await page.reload();
  await secret(page, "Contraseña").fill("clave ficticia nueva");
  await press(page, "Entrar");
  await expect(page.getByText("La contraseña no es correcta.")).toBeVisible();
  await unlock(page);
  await expect(page.locator(".people b")).toHaveText([NAME]);
  // The file that was saved brings everything back.
  await merge(page, saved);
  await toHome(page);
  await expect(page.locator(".people b")).toHaveText(everyone);
  await other.context().close();
  expect(problems).toEqual([]);
});

test("conflicts: a sale cancelled on one side only warns before choosing", async ({ page, browser }) => {
  const problems = await watch(page);
  await page.reload();
  await createAccess(page);
  const agreed = JSON.stringify({ lines: [{ productId: null, description: "Mica ficticia", quantity: 1, unitPrice: 100, unitCost: null }], discount: 0, note: "", warrantyOf: null });
  const progress = (note: string, cancelled: boolean) => JSON.stringify({
    status: "Solicitado", laboratory: "", laboratoryCost: null, lens: "", treatments: "", promisedDate: "", dueDates: [], duePaid: 0, note,
    cancelled: cancelled ? { date: "2026-01-02", restock: [] } : null,
  });
  for (const id of ["s-undone", "s-agreed"]) {
    await write(page, `INSERT INTO sale (id, patient_id, date, data) VALUES ('${id}', NULL, '2026-01-02', '${agreed}')`);
    await write(page, `INSERT INTO sale_progress (id, data) VALUES ('${id}', '${progress("", false)}')`);
  }
  const change = (on: Page, id: string, note: string, cancelled = false) => write(on, `UPDATE sale_progress SET data = '${progress(note, cancelled)}' WHERE id = '${id}'`);
  const other = await secondDevice(browser, await saveFile(page));
  await change(other, "s-undone", "Nota del otro");
  await change(other, "s-agreed", "Nota del otro");
  const file = await saveFile(other);
  await change(page, "s-undone", "", true);
  await change(page, "s-agreed", "Nota de aquí");
  await toBackup(page);
  await pick(page, file);

  await expect(page.locator(".conflicts fieldset")).toHaveCount(2);
  const warned = page.locator(".conflicts fieldset", { has: page.locator(".ui-warning") });
  await expect(warned).toHaveCount(1);
  await expect(warned.locator(".ui-warning")).toContainText("Una versión cancela esta venta.");
  for (const option of await warned.getByRole("radio").all()) await expect(option).toHaveAccessibleDescription(/quedará como deuda/);
  await warned.scrollIntoViewIfNeeded();
  await shot(page, "10-cancelled-conflict");
  await noSidewaysScroll(page, "backup-size-cancelled-conflict");
  await other.context().close();
  expect(problems).toEqual([]);
});

test("conflicts: an exam voided here and corrected on the other says which one is voided", async ({ page, browser }) => {
  const problems = await watch(page);
  await page.reload();
  await createAccess(page);
  await register(page, NAME, "4495550102");
  await recordExam(page, "-1.00");
  await toList(page);
  const other = await secondDevice(browser, await saveFile(page));
  await openPatient(other, NAME);
  await correctExam(other, "-2.00");
  const file = await saveFile(other);

  await toHome(page);
  await openPatient(page, NAME);
  await press(page, "Anular examen");
  await page.getByRole("dialog").getByRole("button", { name: "Anular examen" }).click();
  await expect(page.getByText("No hay un examen válido")).toBeVisible();
  await toBackup(page);
  await pick(page, file);

  const exam = `${NAME} · Examen de la vista`;
  await expect(radio(page, exam, "En este dispositivo")).toHaveAccessibleDescription(/Anulado/);
  await expect(radio(page, exam, "En el archivo")).not.toHaveAccessibleDescription(/Anulado/);
  await expect(page.locator(".option .exam-voided")).toBeVisible();
  await shot(page, "9-voided-conflict");
  await other.context().close();
  expect(problems).toEqual([]);
});

test("conflicts: an appointment given to two patients says so, and one that cannot be read does not", async ({ page, browser }) => {
  const problems = await watch(page);
  await page.reload();
  await createAccess(page);
  await write(page, "INSERT INTO patient (id, name, phone) VALUES ('p1', 'Ana Ficticia', '4495550101'), ('p2', 'Beto Ficticio', '4495550102')");
  const booked = (patientId: string, start = "10:00") =>
    JSON.stringify({ patientId, date: "2026-12-23", start, minutes: 30, reason: "", status: "Programada", invite: false });
  for (const id of ["a-moved", "a-damaged"]) await write(page, `INSERT INTO appointment VALUES ('${id}', '${booked("p1")}')`);
  const change = (on: Page, id: string, data: string) => write(on, `UPDATE appointment SET data = '${data}' WHERE id = '${id}'`);
  const other = await secondDevice(browser, await saveFile(page));
  await change(other, "a-moved", booked("p2", "11:00"));
  await change(other, "a-damaged", "{}");
  const file = await saveFile(other);
  await change(page, "a-moved", booked("p1", "12:00"));
  await change(page, "a-damaged", booked("p1", "13:00"));
  await toBackup(page);
  await pick(page, file);

  await expect(page.locator(".conflicts fieldset")).toHaveCount(2);
  await expect(page.locator(".conflicts legend").filter({ hasText: "Dos pacientes · Cita" })).toHaveCount(1);
  await expect(page.locator(".conflicts legend").filter({ hasText: "Ana Ficticia · Cita" })).toHaveCount(1);
  await expect(group(page, "Dos pacientes · Cita").getByRole("radio", { name: "En el archivo" })).toHaveAccessibleDescription(/Beto Ficticio.*11:00 a 11:30/);
  await expect(group(page, "Ana Ficticia · Cita")).toContainText("No se puede mostrar");
  await shot(page, "14-appointment-conflicts");
  await noSidewaysScroll(page, "backup-size-appointment-conflicts");
  await other.context().close();
  expect(problems).toEqual([]);
});

