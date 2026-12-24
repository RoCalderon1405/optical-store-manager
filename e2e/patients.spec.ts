/** Patient screens under the production headers. Fictional people only. */
import { expect, test, type Page } from "@playwright/test";
import { createAccess, field, heading, PASSWORD, press, secret, watch } from "./helpers";

const LONG = "Maximiliano Alejandro Ficticio de la Santísima Trinidad Villaseñor Echeverríaaaaaaaaaaaaaaaaaaaaaa";

const search = (page: Page) => page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" });
const person = (page: Page, name: string) => page.locator(".people a", { hasText: name });
const dialog = (page: Page) => page.getByRole("dialog", { name: "¿Salir sin guardar?" });
const notices = (page: Page) => page.getByRole("status", { name: "Avisos" });
const birth = (page: Page) => page.getByLabel("Fecha de nacimiento (opcional)");
const wide = (page: Page) => page.viewportSize()!.width >= 980;
/** Back to the list: on desktop it is always there. */
const toList = async (page: Page) => { if (!wide(page)) await press(page, "‹ Volver"); };

async function register(page: Page, name: string, phone: string) {
  await press(page, "Nuevo paciente");
  await expect(heading(page, "Nuevo paciente")).toBeFocused();
  await field(page, "Nombre completo").fill(name);
  await field(page, "Teléfono").fill(phone);
  await press(page, "Guardar paciente");
  await expect(heading(page, name)).toBeVisible();
}

async function unlock(page: Page) {
  await secret(page, "Contraseña").fill(PASSWORD);
  await press(page, "Entrar");
  await expect(page.locator("header")).toBeVisible();
}

/** Both themes; the app follows the device while the choice is "Automático". */
async function shot(page: Page, step: string) {
  await expect(notices(page)).not.toContainText("guardad", { timeout: 6000 });
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.screenshot({ path: `test-results/capturas/patients-${step}-${theme}-${test.info().project.name}.png` });
  }
}

async function noSidewaysScroll(page: Page, step: string) {
  const original = page.viewportSize()!;
  for (const [width, height] of [[1280, 800], [980, 700], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".results, .detail")].map((e) => e.clientWidth ? e.scrollWidth - e.clientWidth : 0));
    expect(Math.max(...overflow), `${step} at ${width}`).toBe(0);
    await page.screenshot({ path: `test-results/capturas/patients-size-${step}-${width}-${test.info().project.name}.png` });
  }
  await page.setViewportSize(original);
}

/** Writes straight to the database of the open app: what a merge from another device would leave. */
async function write(page: Page, sql: string) {
  await page.evaluate((statement) => {
    const worker = (window as unknown as { database: Worker }).database;
    return new Promise<void>((done, fail) => {
      worker.addEventListener("message", function reply(e) {
        if (e.data.id !== -1) return;
        worker.removeEventListener("message", reply);
        if (e.data.error) fail(new Error(e.data.error.message)); else done();
      });
      worker.postMessage({ id: -1, op: "query", args: [statement, [], "run"] });
    });
  }, sql);
}
const ID = "11111111-1111-4111-8111-111111111111";

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: unknown) {
      (window as unknown as { database: Worker }).database = this;
      return (send as (m: unknown) => void).call(this, message);
    } as typeof send;
  });
  await page.goto("/");
  await createAccess(page);
});

test("register, search, open and edit; it is kept after reloading and locking", async ({ page }) => {
  const problems = await watch(page);
  const addresses: string[] = [];
  page.on("framenavigated", (f) => addresses.push(decodeURIComponent(f.url())));
  await page.reload();
  await unlock(page);
  await expect(page.getByText("Todavía no hay pacientes.")).toBeVisible();
  await shot(page, "1-empty");
  await noSidewaysScroll(page, "empty");

  await register(page, "Zoé Ficticia Núñez", "449 555 0102");
  await expect(notices(page)).toContainText("Paciente guardado");
  await expect(page).toHaveURL(/#paciente\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Sin correo")).toBeVisible();
  await expect(page.getByText(/\d+ años?$/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Llamar al 4495550102" })).toHaveAttribute("href", "tel:+524495550102");
  // Back does not return to the form.
  await page.goBack();
  await expect(page).not.toHaveURL(/#/);
  await expect(search(page)).toBeVisible();

  await register(page, "Andrés Ficticio Peña", "4495550103");
  await toList(page);
  await expect(page.locator(".people b")).toHaveText(["Andrés Ficticio Peña", "Zoé Ficticia Núñez"]);
  await search(page).fill("nunez zoe");
  await expect(page.locator(".people b")).toHaveText(["Zoé Ficticia Núñez"]);
  await search(page).fill("555 0103");
  await expect(page.locator(".people b")).toHaveText(["Andrés Ficticio Peña"]);
  await search(page).press("Enter");
  await expect(heading(page, "Andrés Ficticio Peña")).toBeVisible();
  if (wide(page)) {
    await expect(search(page)).toBeFocused();
    await expect(person(page, "Andrés")).toHaveAttribute("aria-current", "true");
  } else await expect(heading(page, "Andrés Ficticio Peña")).toBeFocused();
  await shot(page, "2-record");
  await toList(page);
  await expect(search(page)).toHaveValue("555 0103");

  await press(page, "Ver a todos");
  await person(page, "Zoé").press("Enter");
  if (wide(page)) await expect(person(page, "Zoé")).toBeFocused();
  await press(page, "Editar");
  await expect(heading(page, "Editar paciente")).toBeFocused();
  await expect(page).toHaveURL(/\/editar$/);
  await field(page, "Correo (opcional)").fill("zoe@example.com");
  await birth(page).fill("1990-05-01");
  await press(page, "Guardar cambios");
  await expect(notices(page)).toContainText("Cambios guardados");
  await expect(heading(page, "Zoé Ficticia Núñez")).toBeFocused();
  // The stored day, not the one before.
  await expect(page.getByText("Nació el 1 de mayo de 1990")).toBeVisible();
  await expect(page.getByText(/^\d+ años$/)).toBeVisible();

  await page.reload();
  await unlock(page);
  await expect(heading(page, "Zoé Ficticia Núñez")).toBeFocused();
  await expect(page.getByText("zoe@example.com")).toBeVisible();
  await press(page, "Bloquear");
  await unlock(page);
  await expect(heading(page, "Zoé Ficticia Núñez")).toBeVisible();
  // Back does not return to the edit form.
  await page.goBack();
  await expect(heading(page, "Editar paciente")).toHaveCount(0);
  await page.goForward();
  await press(page, "Editar");
  await page.reload();
  await unlock(page);
  await expect(field(page, "Correo (opcional)")).toHaveValue("zoe@example.com");
  await press(page, "Cancelar");
  await expect(heading(page, "Zoé Ficticia Núñez")).toBeVisible();

  for (const address of addresses) expect(address).not.toMatch(/zo[eé]|andr|555|fictici|example\.com/i);
  await expect(page).toHaveTitle("Gestor óptica");
  expect(problems).toEqual([]);
});

test("errors, guardian of a minor, repeated phone, long names and unknown addresses", async ({ page }) => {
  const problems = await watch(page);
  await press(page, "Nuevo paciente");
  await press(page, "Guardar paciente");
  await expect(field(page, "Nombre completo")).toBeFocused();
  await expect(field(page, "Nombre completo")).toHaveAccessibleDescription("Escribe el nombre completo");
  await expect(field(page, "Teléfono")).toHaveAttribute("aria-invalid", "true");
  await expect(field(page, "Nombre de su mamá, papá o tutor")).toHaveCount(0);

  await field(page, "Nombre completo").fill("Niña Ficticia Sol");
  await field(page, "Teléfono").fill("4495550104");
  await birth(page).fill("2014-03-09");
  await press(page, "Guardar paciente");
  await expect(field(page, "Nombre de su mamá, papá o tutor")).toBeFocused();
  await expect(field(page, "Nombre de su mamá, papá o tutor")).toHaveAccessibleDescription(/Escribe el nombre de su mamá, papá o tutor/);
  await shot(page, "3-errors");

  // A date typed halfway is not silently dropped.
  await birth(page).fill("");
  await birth(page).focus();
  await page.keyboard.type("12");
  await press(page, "Guardar paciente");
  await expect(birth(page)).toHaveAttribute("aria-invalid", "true");
  await expect(heading(page, "Nuevo paciente")).toBeVisible();
  await birth(page).fill("2014-03-09");

  await field(page, "Nombre de su mamá, papá o tutor").fill("Mamá Ficticia");
  await field(page, "Teléfono del tutor (opcional)").fill("123");
  await press(page, "Guardar paciente");
  await expect(field(page, "Teléfono del tutor (opcional)")).toBeFocused();
  await field(page, "Teléfono del tutor (opcional)").fill("4495550199");
  await press(page, "Guardar paciente");
  await expect(heading(page, "Niña Ficticia Sol")).toBeFocused();
  await expect(page.getByText("Menor de edad. Tutor: Mamá Ficticia, 4495550199")).toBeVisible();
  await expect(page.getByText(/^12 años$/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Llamar al 4495550199" })).toHaveAttribute("href", "tel:+524495550199");
  await shot(page, "4-minor");

  await toList(page);
  await press(page, "Nuevo paciente");
  await field(page, "Nombre completo").fill(LONG);
  await field(page, "Teléfono").fill("449-555-0104");
  await expect(page.getByText("Ya está registrado con este teléfono: Niña Ficticia Sol")).toBeVisible();
  await shot(page, "5-twin");
  await page.getByRole("link", { name: "Niña Ficticia Sol" }).last().click();
  await expect(dialog(page)).toBeVisible();
  await press(page, "Seguir editando");
  await expect(field(page, "Nombre completo")).toHaveValue(LONG);
  await press(page, "Guardar paciente");
  await expect(heading(page, LONG)).toBeVisible();
  await noSidewaysScroll(page, "long-record");
  // Editing does not warn about one's own phone, but does about the other one.
  await press(page, "Editar");
  await expect(page.getByText(/Ya está registrado/)).toHaveCount(1);
  await noSidewaysScroll(page, "long-form");
  await page.getByRole("link", { name: "Niña Ficticia Sol" }).last().click();
  await expect(heading(page, "Niña Ficticia Sol")).toBeVisible();
  await toList(page);
  await noSidewaysScroll(page, "long-list");
  await shot(page, "6-list");

  await search(page).fill("Nadie Ficticio");
  await expect(page.getByText("Nadie coincide con “Nadie Ficticio”.")).toBeVisible();
  await shot(page, "7-no-match");
  await press(page, "Registrar paciente nuevo");
  await expect(field(page, "Nombre completo")).toHaveValue("Nadie Ficticio");
  // What was carried over is not a change: the search still has it.
  await page.goBack();
  await expect(dialog(page)).toBeHidden();
  await search(page).fill("449 000 0000");
  await press(page, "Registrar paciente nuevo");
  await expect(field(page, "Teléfono")).toHaveValue("449 000 0000");
  await expect(field(page, "Nombre completo")).toHaveValue("");

  const id = "00000000-0000-4000-8000-000000000000";
  for (const hash of [`#paciente/${id}`, `#paciente/${id}/editar`]) {
    // Only the fragment changes, so it takes a reload to start from the address.
    await page.goto(`/${hash}`);
    await page.reload();
    await unlock(page);
    await expect(heading(page, "No encontramos a ese paciente")).toBeFocused();
  }
  await press(page, "Ver pacientes");
  await expect(page).not.toHaveURL(/#/);
  await page.goto("/#paciente/no-es-un-id");
  await page.reload();
  await unlock(page);
  await expect(search(page)).toBeVisible();
  await expect(page).not.toHaveURL(/#/);
  expect(problems).toEqual([]);
});

test("what was typed is not lost: back, links, Cancelar, typed addresses and a failed save", async ({ page }) => {
  // The database worker rejects the next write when asked to.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: { id: number; args: unknown[] }) {
      const w = window as unknown as { failWrites?: boolean };
      if (w.failWrites && /^(insert|update)/i.test(String(message.args?.[0])))
        return void setTimeout(() => this.onmessage?.(new MessageEvent("message", { data: { id: message.id, error: { code: "failure", message: "simulado" } } })), 100);
      return (send as (m: unknown) => void).call(this, message);
    } as typeof send;
  });
  await page.reload();
  await unlock(page);
  await register(page, "Primera Persona Ficticia", "4495550105");
  // Home is what back has to return to, on both sizes.
  await page.goBack();

  await press(page, "Nuevo paciente");
  const name = field(page, "Nombre completo");
  await name.fill("Sin guardar");
  const keeps = async () => {
    await expect(dialog(page)).toBeVisible();
    await press(page, "Seguir editando");
    await expect(name).toHaveValue("Sin guardar");
    await expect(page).toHaveURL(/#paciente-nuevo$/);
  };
  await page.goBack();
  await keeps();
  await page.goBack();
  await keeps();
  await press(page, "Cancelar");
  await keeps();
  await page.getByRole("link", { name: "Gestor óptica, inicio" }).click();
  await keeps();
  await press(page, "Configuración");
  await keeps();
  await press(page, "Bloquear");
  await keeps();
  // The address edited by hand, several times, and then back again.
  for (const hash of ["#configuracion", "#paciente/00000000-0000-4000-8000-000000000000"]) {
    await page.evaluate((h) => { location.hash = h; }, hash);
    await keeps();
  }
  if (wide(page)) {
    await person(page, "Primera").click();
    await keeps();
  }
  await page.goBack();
  await expect(dialog(page)).toBeVisible();
  await press(page, "Salir sin guardar");
  await expect(search(page)).toBeVisible();
  await expect(page).not.toHaveURL(/#/);

  // Accepting a typed address goes there.
  await press(page, "Nuevo paciente");
  await name.fill("Sin guardar");
  await page.evaluate(() => { location.hash = "#configuracion"; });
  await press(page, "Salir sin guardar");
  await expect(heading(page, "Configuración")).toBeVisible();
  await press(page, "‹ Volver");

  // Saving fails: nothing changes, what was typed stays and it can be retried, once.
  await press(page, "Nuevo paciente");
  await expect(heading(page, "Nuevo paciente")).toBeVisible();
  await name.fill("Segunda Persona Ficticia");
  await field(page, "Teléfono").fill("4495550106");
  await page.evaluate(() => { (window as unknown as { failWrites: boolean }).failWrites = true; });
  await press(page, "Guardar paciente");
  await expect(page.getByText("No se pudo guardar y no se cambió nada. Vuelve a intentar.")).toBeVisible();
  await expect(name).toHaveValue("Segunda Persona Ficticia");
  await page.evaluate(() => { (window as unknown as { failWrites: boolean }).failWrites = false; });
  await page.getByRole("button", { name: "Guardar paciente" }).dblclick();
  await expect(heading(page, "Segunda Persona Ficticia")).toBeVisible();
  await toList(page);
  await expect(page.locator(".people b")).toHaveText(["Primera Persona Ficticia", "Segunda Persona Ficticia"]);
});

test("what another device left: a minor without guardian, and a change made while the form was open", async ({ page }) => {
  await write(page, `INSERT INTO patient (id, name, phone, birth_date) VALUES ('${ID}', 'Menor Fusionado Ficticio', '4495550107', '2015-01-01')`);
  await write(page, `INSERT INTO patient (id, name, phone, birth_date, guardian_name) VALUES ('22222222-2222-4222-8222-222222222222', 'Adulta Ficticia', '4495550108', '1980-12-31', 'Tutor Ficticio')`);
  await page.reload();
  await unlock(page);
  await person(page, "Adulta").click();
  await expect(page.getByText("Tutor: Tutor Ficticio")).toBeVisible();
  await expect(page.getByText("Menor de edad")).toHaveCount(0);
  await toList(page);

  await person(page, "Menor Fusionado").click();
  await expect(page.getByText(/falta el nombre de su mamá, papá o tutor/)).toBeVisible();
  await press(page, "Editar");
  await field(page, "Correo (opcional)").fill("menor@example.com");
  // The missing guardian is asked for in sight.
  await press(page, "Guardar cambios");
  await expect(field(page, "Nombre de su mamá, papá o tutor")).toBeFocused();
  await field(page, "Nombre de su mamá, papá o tutor").fill("Papá Ficticio");
  await write(page, `UPDATE patient SET phone = '4495550999' WHERE id = '${ID}'`);
  await press(page, "Guardar cambios");
  // Only what was edited is written: the phone that arrived meanwhile stays.
  await expect(page.getByText("4495550999")).not.toHaveCount(0);
  await expect(page.getByText("menor@example.com")).toBeVisible();
  await expect(page.getByText("Tutor: Papá Ficticio")).toBeVisible();
});

test("a long list: a hundred at a time, and going back keeps the search and the place", async ({ page }) => {
  await write(page, `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 150)
    INSERT INTO patient (id, name, phone) SELECT printf('%08d-0000-4000-8000-000000000000', i), printf('Persona Ficticia %03d', i), '4495550100' FROM n`);
  await page.reload();
  await unlock(page);
  await search(page).fill("ficticia");
  await expect(page.locator(".people li")).toHaveCount(100);
  await press(page, "Mostrar más");
  await expect(page.locator(".people li")).toHaveCount(150);
  await person(page, "Ficticia 120").scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => window.scrollY);
  for (const back of [() => toList(page), () => page.goBack()]) {
    await person(page, "Ficticia 120").click();
    await expect(heading(page, "Persona Ficticia 120")).toBeVisible();
    if (!wide(page)) expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await back();
    await expect(search(page)).toHaveValue("ficticia");
    await expect(person(page, "Ficticia 120")).toBeInViewport();
    if (wide(page)) continue;
    expect(place).toBeGreaterThan(500);
    await expect(person(page, "Ficticia 120")).toBeFocused();
    expect(Math.abs(await page.evaluate(() => window.scrollY) - place)).toBeLessThan(3);
  }
  // A new search starts again from the first hundred, and an address further down is still shown.
  await search(page).fill("persona");
  await expect(page.locator(".people li")).toHaveCount(100);
  await page.evaluate(() => { location.hash = "#paciente/00000140-0000-4000-8000-000000000000"; });
  await expect(heading(page, "Persona Ficticia 140")).toBeVisible();
  if (wide(page)) await expect(person(page, "Ficticia 140")).toHaveAttribute("aria-current", "true");
});
