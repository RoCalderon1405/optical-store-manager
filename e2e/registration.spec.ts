/** Registration by WhatsApp under the production headers. Fictional store and people; wa.me is never reached. */
import { type BrowserContext, expect, test, type Page } from "@playwright/test";
import { createAccess, field, heading, noSidewaysScroll, press, screenshots, toList, watch, wide } from "./helpers";

const STORE = "Óptica Horizonte";
const STORE_PHONE = "4495550101";
const birth = (page: Page) => page.getByLabel("Fecha de nacimiento (opcional)");
const sendLink = (page: Page) => page.getByRole("link", { name: "Enviar enlace al paciente" });
const pasteDialog = (page: Page) => page.getByRole("dialog", { name: "Pegar registro" });
const message = (...lines: string[]) => [`Registro para ${STORE}`, ...lines].join("\n");

/** Nothing leaves the computer: whatever is not the local server is answered here. */
const offline = (context: BrowserContext) =>
  context.route((url) => url.hostname !== "localhost", (route) => route.fulfill({ contentType: "text/html", body: "interceptado" }));

async function configure(page: Page) {
  await press(page, "Configuración");
  await field(page, "Nombre").fill(STORE);
  await field(page, "WhatsApp de la óptica (opcional)").fill(STORE_PHONE);
  await press(page, "Bosque");
  await press(page, "Guardar");
  await expect(page.getByRole("status", { name: "Avisos" })).toContainText("Cambios guardados");
  await press(page, "‹ Volver");
}

/** The registration link, as it travels inside the message to the patient. */
async function storeLink(page: Page) {
  const url = new URL((await sendLink(page).getAttribute("href"))!);
  return url.searchParams.get("text")!.match(/http\S+/)![0];
}

async function paste(page: Page, text: string) {
  await press(page, "Pegar registro");
  await field(page, "Mensaje de WhatsApp").fill(text);
  await press(page, "Usar estos datos");
}

test.beforeEach(async ({ page, context }) => {
  await offline(context);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await createAccess(page);
});

test("from the link to the saved record, an adult and then a minor", async ({ page, context, browser }) => {
  const problems = await watch(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await configure(page);
  await press(page, "Nuevo paciente");
  const link = await storeLink(page);
  expect(link).toContain("/registro#name=");
  // Without a phone WhatsApp asks for the chat; with a valid one it goes to it.
  await expect(sendLink(page)).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=Hola/);
  await field(page, "Teléfono").fill("449 555 0102");
  await expect(sendLink(page)).toHaveAttribute("href", /^https:\/\/wa\.me\/524495550102\?text=/);
  await field(page, "Teléfono").fill("");
  await press(page, "Copiar enlace");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await screenshots(page, "registration-1-new");
  await noSidewaysScroll(page, "registration-new");

  // The patient's phone: a context with nothing of the store.
  const patientContext = await browser.newContext();
  await offline(patientContext);
  const patient = await patientContext.newPage();
  const patientProblems = await watch(patient);
  const requests: string[] = [];
  const scripts: Promise<string>[] = [];
  patientContext.on("request", (r) => requests.push(`${r.url()} ${r.headers().referer ?? ""}`));
  patient.on("response", (r) => { if (r.url().endsWith(".js")) scripts.push(r.text()); });
  await patient.emulateMedia({ colorScheme: "light" });
  await patient.goto(link);
  await expect(heading(patient, STORE)).toBeVisible();
  // Served at that address, with the fragment kept, the store's colour and its title.
  expect(patient.url()).toBe(link);
  await expect(patient).toHaveTitle("Registro");
  expect(await patient.evaluate(() => document.documentElement.style.getPropertyValue("--primario-claro"))).toBe("#1E4D3B");
  await expect(field(patient, "Nombre completo")).toHaveAttribute("autocomplete", "name");
  await expect(field(patient, "Teléfono")).toHaveAttribute("autocomplete", "tel");
  await expect(birth(patient)).toHaveAttribute("autocomplete", "bday");
  await screenshots(patient, "registration-2-public");
  await noSidewaysScroll(patient, "registration-public");

  await press(patient, "Enviar por WhatsApp");
  await expect(field(patient, "Nombre completo")).toBeFocused();
  await expect(field(patient, "Nombre completo")).toHaveAccessibleDescription("Escribe el nombre completo");
  await expect(field(patient, "Teléfono")).toHaveAttribute("aria-invalid", "true");
  await field(patient, "Nombre completo").fill("Zoé Ficticia Núñez");
  await field(patient, "Teléfono").fill("449 555 0102");
  await field(patient, "Correo (opcional)").fill("malo");
  await press(patient, "Enviar por WhatsApp");
  await expect(field(patient, "Correo (opcional)")).toBeFocused();
  await screenshots(patient, "registration-3-errors");
  expect(patientContext.pages()).toHaveLength(1);
  await field(patient, "Correo (opcional)").fill("zoe@example.com");
  await birth(patient).fill("1990-05-01");

  /** Presses the button and returns the text of the tab it opens. */
  const sent = async () => {
    const [tab] = await Promise.all([patientContext.waitForEvent("page"), press(patient, "Enviar por WhatsApp")]);
    await tab.waitForURL(/wa\.me/);
    const url = new URL(tab.url());
    expect(url.pathname).toBe(`/52${STORE_PHONE}`);
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    await tab.close();
    return url.searchParams.get("text")!;
  };
  // Until now, nothing about the person or the link has travelled.
  for (const request of requests) expect(decodeURIComponent(request)).not.toMatch(/Zo|555|Horizonte|name=|example\.com/i);
  const adult = await sent();
  await expect(patient.getByRole("heading", { name: "Falta un paso" })).toBeFocused();
  await expect(patient.getByText("Tus datos todavía no se han enviado.")).toBeVisible();
  await expect(patient.getByRole("link", { name: "Abrir WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/524495550101\?text=/);
  await patientContext.grantPermissions(["clipboard-read", "clipboard-write"]);
  await press(patient, "Copiar mensaje");
  await expect(patient.getByText("Mensaje copiado")).toBeVisible();
  expect((await patient.evaluate(() => navigator.clipboard.readText())).replaceAll("\r", "")).toBe(adult);
  await expect(patient.getByText("envíalo por WhatsApp al 449 555 0101.")).toBeVisible();
  await screenshots(patient, "registration-4-sent");
  await noSidewaysScroll(patient, "registration-sent");
  await press(patient, "Corregir mis datos");
  await expect(field(patient, "Nombre completo")).toHaveValue("Zoé Ficticia Núñez");
  await expect(birth(patient)).toHaveValue("1990-05-01");

  // A minor.
  await field(patient, "Nombre completo").fill("Niña Ficticia Sol");
  await birth(patient).fill("2015-03-09");
  await press(patient, "Enviar por WhatsApp");
  await expect(field(patient, "Nombre de su mamá, papá o tutor")).toBeFocused();
  await field(patient, "Nombre de su mamá, papá o tutor").fill("Mamá Ficticia");
  await field(patient, "Teléfono del tutor (opcional)").fill("4495550199");
  await screenshots(patient, "registration-5-minor");
  const minor = await sent();

  // No database, worker or storage, and none of their code was even downloaded.
  expect(patient.workers()).toHaveLength(0);
  expect(await patient.evaluate(async () => {
    const names: string[] = [];
    for await (const name of (await navigator.storage.getDirectory() as unknown as { keys: () => AsyncIterable<string> }).keys()) names.push(name);
    return [...names, ...(await indexedDB.databases()).map((d) => d.name), ...Object.keys(localStorage), ...Object.keys(sessionStorage)];
  })).toEqual([]);
  const code = (await Promise.all(scripts)).join("\n");
  expect(code).not.toBe("");
  expect(code).not.toMatch(/sqlite|new Worker|Crea tu acceso|código de recuperación|PBKDF2|Guardar paciente/);
  for (const request of requests.filter((r) => r.startsWith("http://localhost"))) {
    expect(request).not.toMatch(/sqlite|worker|wasm/);
    expect(decodeURIComponent(request)).not.toMatch(/Zo|Sol|555|Horizonte|name=|example\.com/);
  }
  expect(patientProblems).toEqual([]);
  await patientContext.close();

  // Back in the store.
  await paste(page, `[10:32, 23/12/2026] Zoé: ${adult}`);
  await expect(pasteDialog(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Pegar registro" })).toBeFocused();
  await expect(page.getByText("Datos pegados. Revísalos")).toBeVisible();
  await expect(field(page, "Nombre completo")).toHaveValue("Zoé Ficticia Núñez");
  await expect(field(page, "Teléfono")).toHaveValue("4495550102");
  await expect(field(page, "Correo (opcional)")).toHaveValue("zoe@example.com");
  await expect(birth(page)).toHaveValue("1990-05-01");
  await screenshots(page, "registration-6-pasted");
  // Nothing was saved yet, and leaving asks.
  await page.goBack();
  await expect(page.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(page, "Seguir editando");
  await press(page, "Guardar paciente");
  await expect(heading(page, "Zoé Ficticia Núñez")).toBeVisible();
  await expect(page.getByText("zoe@example.com")).toBeVisible();
  await expect(page.getByText("Nació el 1 de mayo de 1990")).toBeVisible();
  // Editing offers neither.
  await press(page, "Editar");
  await expect(heading(page, "Editar paciente")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pegar registro" })).toHaveCount(0);
  await press(page, "Cancelar");

  await toList(page);
  await press(page, "Nuevo paciente");
  await paste(page, minor);
  await expect(field(page, "Nombre de su mamá, papá o tutor")).toHaveValue("Mamá Ficticia");
  await press(page, "Guardar paciente");
  await expect(heading(page, "Niña Ficticia Sol")).toBeVisible();
  await expect(page.getByText("Menor de edad. Tutor: Mamá Ficticia, 449 555 0199")).toBeVisible();
  expect(problems).toEqual([]);
});

test("pasting: wrong text, two people, replacing what was typed and unreadable dates", async ({ page }) => {
  const problems = await watch(page);
  const one = message("Nombre: Ana Ruiz Ficticia", "Teléfono: 4495550103");
  await press(page, "Nuevo paciente");
  await press(page, "Pegar registro");
  await expect(pasteDialog(page).getByText("Se reemplazará")).toHaveCount(0);
  await press(page, "Usar estos datos");
  await expect(pasteDialog(page).getByRole("alert")).toHaveText("No encontramos un registro en ese texto. Copia el mensaje completo.");
  await field(page, "Mensaje de WhatsApp").fill("Hola, ¿a qué hora abren?");
  await press(page, "Usar estos datos");
  await expect(pasteDialog(page).getByRole("alert")).toContainText("No encontramos un registro");
  await field(page, "Mensaje de WhatsApp").fill(`${one}\n${message("Nombre: Beto Ficticio", "Teléfono: 4495550104")}`);
  await press(page, "Usar estos datos");
  await expect(pasteDialog(page).getByRole("alert")).toHaveText("Hay más de un registro. Pega uno a la vez.");
  await screenshots(page, "registration-7-several");
  await press(page, "Cancelar");
  await expect(field(page, "Nombre completo")).toHaveValue("");
  // The dialog did not submit the form behind it.
  await expect(field(page, "Nombre completo")).not.toHaveAttribute("aria-invalid", "true");

  // Another person's data is replaced whole, errors and a half typed date included.
  await field(page, "Nombre completo").fill("Otra Persona Ficticia");
  await field(page, "Correo (opcional)").fill("otra@example.com");
  await birth(page).fill("2014-03-09");
  await field(page, "Nombre de su mamá, papá o tutor").fill("Tutor Anterior");
  await birth(page).fill("");
  await birth(page).focus();
  await page.keyboard.type("12");
  await press(page, "Guardar paciente");
  await press(page, "Pegar registro");
  await expect(pasteDialog(page).getByText("Se reemplazará lo que ya escribiste en el formulario.")).toBeVisible();
  await field(page, "Mensaje de WhatsApp").fill(one);
  await press(page, "Usar estos datos");
  await expect(field(page, "Nombre completo")).toHaveValue("Ana Ruiz Ficticia");
  await expect(field(page, "Correo (opcional)")).toHaveValue("");
  await expect(birth(page)).toHaveValue("");
  await expect(field(page, "Nombre de su mamá, papá o tutor")).toHaveCount(0);
  await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
  await press(page, "Guardar paciente");
  await expect(heading(page, "Ana Ruiz Ficticia")).toBeVisible();

  // Same phone, a guardian without being a minor, a date that cannot be read and markup as text.
  await toList(page);
  await press(page, "Nuevo paciente");
  await paste(page, message("Nombre: <img src=x onerror=alert(1)>", "Teléfono: 4495550103", "Fecha de nacimiento: 09/03/2015", "Tutor: Papá Ficticio"));
  const warning = "No se pudo leer la fecha de nacimiento «09/03/2015»: escríbela aquí.";
  await expect(page.getByRole("alert").filter({ hasText: warning })).toBeVisible();
  await expect(birth(page)).toHaveAccessibleDescription(warning);
  await expect(birth(page)).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("region", { name: "¿Que lo llene el paciente?" }).getByRole("status")).toHaveText("Datos pegados. Revísalos y toca «Guardar paciente».");
  await expect(field(page, "Nombre completo")).toHaveValue("<img src=x onerror=alert(1)>");
  await expect(field(page, "Nombre de su mamá, papá o tutor")).toHaveValue("Papá Ficticio");
  await expect(page.getByText("Ya está registrado con este teléfono: Ana Ruiz Ficticia")).toBeVisible();
  await expect(page.locator(".patient-form img")).toHaveCount(0);
  await screenshots(page, "registration-8-unread-date");
  await birth(page).scrollIntoViewIfNeeded();
  await screenshots(page, "registration-8b-warning");
  await noSidewaysScroll(page, "registration-pasted");
  await page.setViewportSize({ width: 320, height: 568 });
  await birth(page).scrollIntoViewIfNeeded();
  await screenshots(page, "registration-8c-warning-320");
  // Another paste takes it away, and so does writing a valid date.
  await paste(page, one);
  await expect(page.getByText(warning)).toHaveCount(0);
  await paste(page, message("Nombre: Ana Sin Fecha Ficticia", "Teléfono: 4495550105", "Fecha de nacimiento: 09/03/2015"));
  await expect(page.getByText(warning)).toBeVisible();
  await birth(page).fill("1990-03-09");
  await expect(page.getByText(warning)).toHaveCount(0);
  await expect(birth(page)).toHaveAccessibleDescription("");
  // It never stops saving: the date is optional.
  await paste(page, message("Nombre: Ana Sin Fecha Ficticia", "Teléfono: 4495550105", "Fecha de nacimiento: 09/03/2015"));
  await expect(page.getByText(warning)).toBeVisible();
  await press(page, "Guardar paciente");
  await expect(heading(page, "Ana Sin Fecha Ficticia")).toBeVisible();
  expect(problems).toEqual([]);
});

test("a store not set up is sent to Configuración by one button, asking before losing what was typed", async ({ page }) => {
  const setup = page.getByRole("button", { name: "Ir a Configuración" });
  const explanation = page.getByText("Para enviar el enlace de registro, pon el nombre y el WhatsApp");
  await press(page, "Nuevo paciente");
  await expect(explanation).toBeVisible();
  // Without a name: the notice of the list on desktop, the block on a phone, where the list is hidden.
  await expect(setup).toHaveCount(1);
  await expect(page.locator(wide(page) ? ".setup-notice" : ".registration-tools").getByRole("button", { name: "Ir a Configuración" })).toBeVisible();
  await expect(sendLink(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pegar registro" })).toBeVisible();
  await screenshots(page, "registration-9-not-set-up");

  // With a name and no WhatsApp the notice is gone, and the block has the button.
  await setup.click();
  await field(page, "Nombre").fill(STORE);
  await press(page, "Guardar");
  await expect(page.getByRole("status", { name: "Avisos" })).toContainText("Cambios guardados");
  // Back to the form it was opened from.
  await press(page, "‹ Volver");
  await expect(heading(page, "Nuevo paciente")).toBeVisible();
  await expect(explanation).toBeVisible();
  await expect(setup).toHaveCount(1);
  await expect(page.locator(".registration-tools").getByRole("button", { name: "Ir a Configuración" })).toBeVisible();
  await screenshots(page, "registration-9b-no-whatsapp");
  await page.setViewportSize({ width: 320, height: 568 });
  await screenshots(page, "registration-9c-no-whatsapp-320");
  await field(page, "Nombre completo").fill("Ana Ruiz Ficticia");
  await setup.click();
  await expect(page.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(page, "Seguir editando");
  await expect(field(page, "Nombre completo")).toHaveValue("Ana Ruiz Ficticia");
  await setup.click();
  await press(page, "Salir sin guardar");
  await expect(heading(page, "Configuración")).toBeVisible();
});

test("a link that is incomplete shows what to do, and a good one in the same tab the form", async ({ page }) => {
  const problems = await watch(page);
  for (const hash of ["", "#name=Óptica&phone=123"]) {
    await page.goto(`/registro${hash}`);
    await expect(heading(page, "Este enlace no sirve")).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
  }
  await screenshots(page, "registration-10-bad-link");
  await page.evaluate(() => { location.hash = "name=Óptica Ficticia&phone=4495550101"; });
  await expect(heading(page, "Óptica Ficticia")).toBeVisible();
  await expect(field(page, "Nombre completo")).toBeVisible();
  expect(problems).toEqual([]);
});
