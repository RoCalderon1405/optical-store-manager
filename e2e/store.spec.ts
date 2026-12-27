/** Name, brand and Configuración under the production headers. Fictional store and logos. */
import { expect, test, type Page } from "@playwright/test";
import { captureDatabase, createAccess, field, heading, PASSWORD, press, register, secret, toPatients, watch, write } from "./helpers";

const NAME = "Óptica Horizonte";
const COLOR_LOGO = "disenos/public/logos/horizonte-color.svg";
const DARK_LOGO = "e2e/logo-oscuro-ficticio.svg";
const SIZES = [[1280, 800], [390, 844], [320, 568]] as const;

// The trace recorder fetches the blob: address of the broken image, which the CSP rightly blocks: it would
// show up as a violation of the app. Without tracing the same checks stay strict.
test.use({ trace: "off" });

const picker = (page: Page) => page.locator('input[type="file"]');
const logo = (page: Page, where: "header" | ".access-brand") => page.locator(`${where} img.brand-logo`);
const primary = (page: Page) => page.evaluate(() => document.documentElement.style.getPropertyValue("--primario-claro"));
const dialog = (page: Page) => page.getByRole("dialog", { name: "¿Salir sin guardar?" });

/** Both themes; the app follows the device while the choice is "Automático". */
async function shot(page: Page, step: string) {
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.screenshot({ path: `test-results/capturas/store-${step}-${theme}-${test.info().project.name}.png`, fullPage: true });
  }
}

async function noSidewaysScroll(page: Page, step: string) {
  const original = page.viewportSize()!;
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${step} at ${width}`).toBe(0);
    // Both projects set the same widths: one picture of each is enough.
    if (test.info().project.name === "escritorio") await page.screenshot({ path: `test-results/capturas/store-size-${step}-${width}-${test.info().project.name}.png` });
  }
  await page.setViewportSize(original);
}

async function save(page: Page) {
  await press(page, "Guardar");
  // An earlier notice may still be there: the button is what says that this save ended.
  await expect(page.getByRole("button", { name: "Guardar", exact: true })).toBeEnabled();
  await expect(page.getByRole("status", { name: "Avisos" })).toContainText("Cambios guardados");
}

async function unlock(page: Page) {
  await secret(page, "Contraseña").fill(PASSWORD);
  await press(page, "Entrar");
  await expect(page.locator("header")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
});

test("configuring the name and logo changes the whole app and survives reloading", async ({ page }) => {
  const problems = await watch(page);
  await page.goto("/");
  await createAccess(page);
  await expect(page).toHaveTitle("Gestor óptica");
  await shot(page, "1-home-empty");
  await noSidewaysScroll(page, "home-empty");

  await press(page, "Ir a Configuración");
  await expect(heading(page, "Configuración")).toBeFocused();
  await press(page, "Guardar");
  await expect(field(page, "Nombre")).toHaveAccessibleDescription("Escribe el nombre de tu óptica");

  await picker(page).setInputFiles({ name: "notas.txt", mimeType: "text/plain", buffer: Buffer.from("no es una imagen") });
  await expect(page.getByText("Sube una imagen PNG, JPG, WebP o SVG", { exact: true })).toBeVisible();
  await picker(page).setInputFiles({ name: "rota.png", mimeType: "image/png", buffer: Buffer.from("tampoco") });
  await expect(page.getByText("No se pudo leer la imagen")).toBeVisible();

  await field(page, "Nombre").fill(NAME);
  await picker(page).setInputFiles(COLOR_LOGO);
  await expect(page.getByText("Tomamos los colores de tu logo. Puedes cambiarlos.")).toBeVisible();
  // Nothing outside the preview changes before saving.
  await expect(logo(page, "header")).toHaveCount(0);
  expect(await primary(page)).toBe("#0E2A56");
  await save(page);
  await expect(logo(page, "header")).toHaveAttribute("alt", NAME);
  await expect(logo(page, "header")).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(page).toHaveTitle(NAME);
  expect(await primary(page)).not.toBe("#0E2A56");
  // The browser bar follows the header.
  const bar = await page.locator("header").evaluate((e) => getComputedStyle(e).backgroundColor);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", bar);
  await shot(page, "2-settings");
  await noSidewaysScroll(page, "settings");

  await press(page, "‹ Volver");
  await expect(page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" })).toBeVisible();
  await shot(page, "3-home");
  await noSidewaysScroll(page, "home");

  await page.reload();
  await expect(logo(page, ".access-brand")).toHaveAttribute("alt", NAME);
  await expect(page).toHaveTitle(NAME);
  await shot(page, "4-lens");
  await noSidewaysScroll(page, "lens");
  await unlock(page);
  await expect(logo(page, "header")).toBeVisible();

  // Without the logo the name takes its place.
  await press(page, "Configuración");
  await press(page, "Quitar logo");
  await save(page);
  await press(page, "Bloquear");
  await expect(page.locator(".access-brand")).toHaveText(NAME);
  expect(problems).toEqual([]);
});

test("the store's WhatsApp is optional, survives reloading and can be cleared", async ({ page }) => {
  await page.goto("/");
  await createAccess(page);
  await press(page, "Configuración");
  const phone = field(page, "WhatsApp de la óptica (opcional)");
  const hint = "10 dígitos. Aquí te llegan los registros de tus pacientes.";
  const wrong = "El teléfono debe tener 10 dígitos";

  // Both errors show at once, and the first one gets the focus.
  await phone.fill("449555");
  await press(page, "Guardar");
  await expect(field(page, "Nombre")).toHaveAccessibleDescription("Escribe el nombre de tu óptica");
  await expect(field(page, "Nombre")).toBeFocused();
  await expect(phone).toHaveAccessibleDescription(`${hint} ${wrong}`);
  // Correcting one field leaves the other error in place.
  await field(page, "Nombre").fill(NAME);
  await expect(phone).toHaveAccessibleDescription(`${hint} ${wrong}`);
  await press(page, "Guardar");
  await expect(phone).toBeFocused();
  await shot(page, "7-phone-error");

  await phone.fill("449 555 0101");
  await save(page);
  await expect(phone).toHaveValue("4495550101");
  await noSidewaysScroll(page, "phone");
  await page.reload();
  await unlock(page);
  await press(page, "Configuración");
  await expect(phone).toHaveValue("4495550101");

  // The same number typed another way is not a change to lose.
  await phone.fill("449-555-0101");
  await page.goBack();
  await expect(dialog(page)).toBeHidden();
  await press(page, "Configuración");
  await phone.fill("");
  await page.goBack();
  await expect(dialog(page)).toBeVisible();
  await press(page, "Seguir editando");
  await save(page);
  await page.reload();
  await unlock(page);
  await press(page, "Configuración");
  await expect(phone).toHaveValue("");
});

test("unsaved changes are asked about before leaving, also with the back button", async ({ page }) => {
  await page.goto("/");
  await createAccess(page);
  const home = page.getByRole("heading", { name: "Configura tu óptica" });

  // Without changes, back simply goes home.
  await press(page, "Configuración");
  await page.goBack();
  await expect(home).toBeVisible();

  await press(page, "Configuración");
  await field(page, "Nombre").fill("Sin guardar");
  await page.goBack();
  await expect(dialog(page)).toBeVisible();
  await press(page, "Seguir editando");
  await expect(field(page, "Nombre")).toHaveValue("Sin guardar");
  await expect(page).toHaveURL(/#configuracion$/);

  // It still asks the second time, and on every other way out.
  await page.goBack();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await press(page, "Bloquear");
  await expect(dialog(page)).toBeVisible();
  await press(page, "Seguir editando");
  await page.getByRole("link", { name: "Gestor óptica, inicio" }).click();
  await expect(dialog(page)).toBeVisible();
  await press(page, "Salir sin guardar");
  await expect(home).toBeVisible();
  await expect(page).not.toHaveURL(/#configuracion/);

  await press(page, "Configuración");
  await expect(field(page, "Nombre")).toHaveValue("");
  await field(page, "Nombre").fill("Otra sin guardar");
  await page.goBack();
  await press(page, "Salir sin guardar");
  await expect(home).toBeVisible();

  // Saved changes leave without asking.
  await press(page, "Configuración");
  await field(page, "Nombre").fill(NAME);
  await save(page);
  await page.goBack();
  await expect(page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" })).toBeVisible();
  await expect(dialog(page)).toBeHidden();
});

test("Configuración open while the same data arrives: nothing is overwritten and what was typed stays", async ({ page }) => {
  await captureDatabase(page);
  await page.goto("/");
  await createAccess(page);
  await press(page, "Configuración");
  await field(page, "Nombre").fill(NAME);
  await field(page, "WhatsApp de la óptica (opcional)").fill("4495550101");
  await save(page);
  await field(page, "Nombre").fill("Escrita Aquí");
  await write(page, "UPDATE setting SET value = 'Llegada de Fuera' WHERE key = 'store-name'");
  await press(page, "Guardar");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Estos datos cambiaron desde que abriste Configuración; no se guardó nada.");
  await expect(alert).toContainText("Nombre: Llegada de Fuera");
  await expect(field(page, "Nombre")).toHaveValue("Escrita Aquí");
  expect(await write(page, "SELECT value FROM setting WHERE key = 'store-name'", "values")).toEqual([["Llegada de Fuera"]]);
  await save(page);
  await expect(page).toHaveTitle("Escrita Aquí");
});

test("ready palettes, own colours and the theme of this device", async ({ page }) => {
  await page.goto("/");
  await createAccess(page);
  await press(page, "Configuración");
  await field(page, "Nombre").fill(NAME);
  await press(page, "Bosque");
  await expect(page.getByRole("button", { name: "Bosque" })).toHaveAttribute("aria-pressed", "true");
  await save(page);
  expect(await primary(page)).toBe("#1E4D3B");

  // A warm palette and a very light one, which is darkened and said so.
  for (const [name, main, accent] of [["warm", "#c2410c", "#b91c1c"], ["light", "#fff3b0", "#d9f99d"]] as const) {
    await page.getByLabel("Color principal").fill(main);
    await page.getByLabel("Color de acento").fill(accent);
    if (name === "light") await expect(page.getByText("Oscurecimos ese color para que se lea bien.")).toBeVisible();
    await save(page);
    if (name === "warm") expect(await primary(page)).toBe("#C2410C");
    else await expect.poll(() => primary(page)).not.toMatch(/#C2410C|#FFF3B0/);
    await shot(page, `5-${name}-settings`);
    await press(page, "Bloquear");
    await shot(page, `5-${name}-lens`);
    await unlock(page);
  }

  // The longest name, without spaces to break on, still fits the header and the lens.
  await field(page, "Nombre").fill("W".repeat(60));
  await save(page);
  await noSidewaysScroll(page, "long-name");
  await press(page, "Bloquear");
  await noSidewaysScroll(page, "long-name-lens");
  await unlock(page);

  await page.getByRole("combobox", { name: "Tema" }).click();
  await page.getByRole("option", { name: "Oscuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // It is not part of what gets saved.
  await press(page, "‹ Volver");
  await expect(dialog(page)).toBeHidden();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("a dark logo without background gets a light plate only on dark surfaces", async ({ page }) => {
  await page.goto("/");
  await createAccess(page);
  await press(page, "Configuración");
  await field(page, "Nombre").fill("Óptica Ficticia");
  await picker(page).setInputFiles(DARK_LOGO);
  await expect(page.getByText("Tu logo no tiene un color propio. Elige una paleta o tus colores.")).toBeVisible();
  await save(page);
  const plate = (where: "header" | ".access-brand") => logo(page, where).evaluate((e) => getComputedStyle(e).backgroundColor);
  await expect(logo(page, "header")).toHaveAttribute("data-tone", "dark");
  expect(await plate("header")).toBe("rgb(255, 255, 255)");
  await shot(page, "6-dark-logo-settings");
  await press(page, "Bloquear");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await plate(".access-brand")).toBe("rgb(255, 255, 255)");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await plate(".access-brand")).toBe("rgba(0, 0, 0, 0)");
  await shot(page, "6-dark-logo-lens");
});

test("the store's time zone decides which day is today, survives locking and can be cleared", async ({ page }) => {
  // 01:00 on the 15th for this device (Mexico City), 23:00 on the 14th in Baja California.
  await page.clock.setFixedTime("2026-01-15T07:00:00Z");
  await page.goto("/");
  await createAccess(page);
  await press(page, "Configuración");
  await field(page, "Nombre").fill(NAME);
  await save(page);
  const zone = page.getByRole("combobox", { name: "Zona horaria" });
  await expect(zone).toHaveText(/La de este dispositivo/);
  const choose = async (label: string) => {
    await zone.click();
    await page.getByRole("option", { name: label, exact: true }).click();
  };
  const examDate = async () => {
    await page.getByRole("link", { name: "Gestor óptica, inicio" }).or(page.getByRole("link", { name: `${NAME}, inicio` })).click();
    await toPatients(page);
    await page.getByRole("link", { name: /Persona Ficticia/ }).click();
    await press(page, "Nuevo examen");
    return page.getByLabel("Fecha del examen");
  };
  await press(page, "‹ Volver");
  await register(page, "Persona Ficticia", "4495550101");
  await expect(await examDate()).toHaveValue("2026-01-15");
  await press(page, "Cancelar");

  await press(page, "Configuración");
  await choose("Baja California");
  // It is a change like any other: leaving without saving is asked about.
  await page.goBack();
  await expect(dialog(page)).toBeVisible();
  await press(page, "Seguir editando");
  await save(page);
  await shot(page, "8-time-zone");
  await noSidewaysScroll(page, "time-zone");
  await expect(await examDate()).toHaveValue("2026-01-14");
  await press(page, "Cancelar");

  await press(page, "Bloquear");
  await unlock(page);
  await expect(await examDate()).toHaveValue("2026-01-14");
  await press(page, "Cancelar");
  await page.reload();
  await unlock(page);
  await press(page, "Configuración");
  await expect(zone).toHaveText(/Baja California/);

  await choose("La de este dispositivo");
  await save(page);
  await page.reload();
  await unlock(page);
  await press(page, "Configuración");
  await expect(zone).toHaveText(/La de este dispositivo/);
  await expect(await examDate()).toHaveValue("2026-01-15");
});
