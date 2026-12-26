/** The PDFs of a sale, under the production headers. Fictional people and products only. */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createAccess, field, heading, noSidewaysScroll, press, register, screenshots, start, toList, unlock, watch, write } from "./helpers";

const NAME = "Zoé Ficticia Núñez";
const FRAME = "11111111-1111-4111-8111-111111111111";
const eye = (sphere: string, cylinder = "", axis = "", addition = "") => ({ sphere, cylinder, axis, addition, acuity: "" });
const exam = (date: string, sphere: string, voided?: true) =>
  JSON.stringify({ date, right: eye(sphere, "-0.75", "170", "+1.50"), left: eye("+3.75"), pupillaryDistance: "62.5", notes: "", voided });

// The trace recorder fetches the logo from a blob: address, which the CSP rightly blocks.
test.use({ trace: "off" });

const record = (page: Page) => page.locator(".sale-record");
const note = (page: Page) => page.getByRole("group", { name: "Nota de venta" });
const order = (page: Page) => page.getByRole("group", { name: "Orden de laboratorio" });
const choice = (page: Page) => page.getByRole("combobox", { name: "Receta para la orden" });
const hint = (page: Page) => page.getByText("Este PDF lleva la receta y sale de la app sin cifrar.");

/** The file a button downloads: its name, bytes and drawn text. */
async function saved(page: Page, group: ReturnType<typeof note>) {
  const [download] = await Promise.all([page.waitForEvent("download"), group.getByRole("button", { name: "Guardar PDF" }).click()]);
  const bytes = await readFile(await download.path());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  // Kept beside the screenshots, to look at them.
  await download.saveAs(`test-results/capturas/pdf-${test.info().project.name}-${download.suggestedFilename()}`);
  const text = [...bytes.toString("latin1").matchAll(/<([0-9a-f]*)> Tj/g)]
    .map((m) => new TextDecoder("windows-1252").decode(Buffer.from(m[1]!, "hex"))).join("\n");
  return { name: download.suggestedFilename(), text, bytes };
}

async function sellWithPatient(page: Page) {
  await register(page, NAME, "4495550102");
  await page.getByRole("region", { name: "Ventas" }).getByRole("button", { name: "Nueva venta" }).click();
  await page.getByRole("searchbox", { name: "Buscar en el inventario" }).fill("Armazón");
  await page.getByRole("list", { name: "Productos encontrados" }).getByRole("button").click();
  await page.getByText("Datos del pedido (opcional)").click();
  await field(page, "Laboratorio").fill("Laboratorio Ficticio del Centro");
  await field(page, "Mica").fill("Progresiva de policarbonato");
  await page.getByLabel("Fecha prometida").fill("2099-01-10");
  await field(page, "Cantidad en pesos").fill("200");
  await press(page, "Agregar fecha de pago");
  await page.getByLabel("Fecha del pago 1").fill("2099-02-01");
  await field(page, "Cantidad del pago 1").fill("300");
  await press(page, "Guardar venta");
  await expect(page.getByRole("heading", { level: 1, name: /^Venta \d{6}-/ })).toBeVisible();
  return (await write(page, "SELECT id FROM patient", "values"))[0]![0] as string;
}
const addExam = (page: Page, patient: string, id: string, data: string) =>
  write(page, `INSERT INTO exam (id, patient_id, data) VALUES ('${id}', '${patient}', '${data}')`);
/** Reads again what was written straight to the database. */
const reopen = async (page: Page) => {
  await page.reload();
  await unlock(page);
  await expect(page.getByRole("heading", { name: "Documentos" })).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  await start(page);
  await createAccess(page);
  await write(page, `INSERT INTO product VALUES ('${FRAME}', '{"sku":"AR-01","category":"","description":"Armazón Ficticio Azul","model":"","cost":15000,"price":50000,"minimum":0,"active":true}')`);
  await write(page, `INSERT INTO stock_movement VALUES ('m1', '${FRAME}', 5, 'Inicial', '2026-01-02', NULL, '')`);
  await page.reload();
  await unlock(page);
});

test("the note and the order are downloaded, with the chosen exam", async ({ page, context }) => {
  test.slow();
  const problems = await watch(page);
  await page.reload();
  await unlock(page);
  await press(page, "Configuración");
  await field(page, "Nombre").fill("Óptica Ficticia Peña");
  await field(page, "WhatsApp de la óptica (opcional)").fill("4491112233");
  await page.locator('input[type="file"]').setInputFiles("disenos/public/logos/horizonte-color.svg");
  await expect(page.getByText("Tomamos los colores de tu logo. Puedes cambiarlos.")).toBeVisible();
  await press(page, "Guardar");
  await expect(page.locator("header img.brand-logo")).toBeVisible();
  await page.getByRole("link", { name: /, inicio$/ }).click();

  const patient = await sellWithPatient(page);
  await addExam(page, patient, "e-old", exam("2025-03-04", "-1.00"));
  await addExam(page, patient, "e-new", exam("2026-03-04", "-2.25"));
  await addExam(page, patient, "e-void", exam("2026-05-05", "-9.00", true));
  await reopen(page);
  await expect(choice(page)).toContainText("Examen del 4 de marzo de 2026");
  await expect(hint(page)).toHaveCount(1);
  await expect(record(page)).toContainText("OD: -2.25 / -0.75 / 170° / +1.50 · OI: +3.75 / — / — / — · DP: 62.5 mm");
  await page.getByRole("heading", { name: "Documentos" }).scrollIntoViewIfNeeded();
  await screenshots(page, "documents-1-section");
  await noSidewaysScroll(page, "documents-size-record");

  // Nothing is written, and no connection is needed.
  const rows = () => write(page, "SELECT (SELECT count(*) FROM sale) + (SELECT count(*) FROM payment) + (SELECT total(number) FROM version)", "values");
  const before = await rows();
  await context.setOffline(true);
  const sale = await saved(page, note(page));
  expect(sale.name).toMatch(/^nota-\d{6}-[0-9A-V]{4}\.pdf$/);
  for (const value of ["Óptica Ficticia Peña", "449 111 2233", NAME, "Armazón Ficticio Azul", "$500.00", "$200.00", "Saldo", "$300.00", "No es un comprobante fiscal."]) expect(sale.text).toContain(value);
  for (const value of ["Laboratorio", "Progresiva", "-2.25", "4495550102", "$150.00"]) expect(sale.text).not.toContain(value);
  expect(sale.bytes.includes("/DCTDecode")).toBe(true);

  const lab = await saved(page, order(page));
  expect(lab.name).toBe(sale.name.replace("nota", "orden"));
  for (const value of [NAME, "Examen del 4 de marzo de 2026", "-2.25", "170°", "+1.50", "62.5 mm", "Laboratorio Ficticio del Centro"]) expect(lab.text).toContain(value);
  for (const value of ["$", "4495550102", "-9.00", "-1.00"]) expect(lab.text).not.toContain(value);

  await choice(page).click();
  await expect(page.getByRole("option")).toHaveText([/4 de marzo de 2026/, /4 de marzo de 2025/, "Sin receta"].map((t) => new RegExp(t)));
  await page.getByRole("option", { name: "Examen del 4 de marzo de 2025" }).click();
  expect((await saved(page, order(page))).text).toContain("-1.00");
  await choice(page).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("option", { name: "Sin receta" }).click();
  await expect(hint(page)).toHaveCount(0);
  const without = (await saved(page, order(page))).text;
  expect(without).toContain("Sin receta");
  expect(without).not.toContain("Esfera");
  expect(await rows()).toEqual(before);
  await context.setOffline(false);

  // A newer exam that cannot be read: none is chosen for the person.
  await addExam(page, patient, "e-bad", '{"date":"2026-09-09"}');
  await reopen(page);
  await expect(page.getByText("No se pudo leer algún examen de este paciente")).toBeVisible();
  await expect(choice(page)).toContainText("Elige la receta");
  await order(page).getByRole("button", { name: "Guardar PDF" }).click();
  await expect(page.getByText("Elige qué receta va en la orden, o «Sin receta».")).toBeVisible();
  await page.getByRole("heading", { name: "Documentos" }).scrollIntoViewIfNeeded();
  await screenshots(page, "documents-2-unreadable");
  await choice(page).click();
  await page.getByRole("option", { name: "Examen del 4 de marzo de 2026" }).click();
  expect((await saved(page, order(page))).text).toContain("-2.25");

  // A failure says so and leaves the sale as it was.
  await page.evaluate(() => { URL.createObjectURL = () => { throw new Error("simulado"); }; });
  await note(page).getByRole("button", { name: "Guardar PDF" }).click();
  await expect(page.getByText("No se pudo generar el PDF. La venta no cambió.")).toBeVisible();
  expect(problems).toEqual([]);
});

test("without patient or exams the order says so, and a cancelled sale has none", async ({ page }) => {
  test.slow();
  await press(page, "Configuración"); // no store configured: the documents still come out
  await page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name: "Ventas" }).click();
  await press(page, "Nueva venta");
  await press(page, "Solo micas");
  await page.getByRole("textbox", { name: "Precio c/u" }).fill("100");
  await press(page, "Guardar venta");
  await expect(record(page)).toContainText("Venta sin paciente: la orden sale sin receta.");
  await expect(hint(page)).toHaveCount(0);
  const lab = (await saved(page, order(page))).text;
  expect(lab).toContain("Sin receta");
  expect((await saved(page, note(page))).text).not.toContain("Paciente");

  await press(page, "Cancelar venta");
  await press(page, "Cancelar venta");
  await page.getByRole("dialog").getByRole("button", { name: "Sí, cancelar" }).click();
  await expect(page.getByRole("heading", { name: "Documentos" })).toBeVisible();
  await expect(order(page)).toHaveCount(0);
  expect((await saved(page, note(page))).text).toContain("CANCELADA");

  await toList(page);
  await page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name: "Pacientes" }).click();
  await register(page, NAME, "4495550102");
  await page.getByRole("region", { name: "Ventas" }).getByRole("button", { name: "Nueva venta" }).click();
  await press(page, "Solo micas");
  await page.getByRole("textbox", { name: "Precio c/u" }).fill("100");
  await press(page, "Guardar venta");
  await expect(heading(page, "Nueva venta")).toHaveCount(0);
  await expect(record(page)).toContainText("El paciente no tiene exámenes: la orden sale sin receta.");
});

test("sharing hands over only the file, and closing the sheet is not an error", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    const w = window as unknown as { shared: unknown[]; refuse?: string };
    w.shared = [];
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: ShareData) => {
        // What a browser asks: called from the tap itself.
        const active = navigator.userActivation.isActive;
        w.shared.push({ keys: Object.keys(data), name: data.files![0]!.name, type: data.files![0]!.type, active, start: await data.files![0]!.slice(0, 5).text() });
        if (w.refuse) throw new DOMException("simulado", w.refuse);
      },
    });
  });
  await page.reload();
  await unlock(page);
  await sellWithPatient(page);
  const shared = () => page.evaluate(() => (window as unknown as { shared: unknown[] }).shared);
  const refuse = (name: string) => page.evaluate((n) => { (window as unknown as { refuse: string }).refuse = n; }, name);
  await note(page).getByRole("button", { name: "Compartir" }).click();
  await expect.poll(shared).toEqual([{ keys: ["files"], name: expect.stringMatching(/^nota-\d{6}-\w{4}\.pdf$/), type: "application/pdf", active: true, start: "%PDF-" }]);
  await refuse("AbortError");
  await order(page).getByRole("button", { name: "Compartir" }).click();
  await expect.poll(async () => (await shared()).length).toBe(2);
  await expect(page.getByText("No se pudo compartir.")).toHaveCount(0);
  await refuse("NotAllowedError");
  await order(page).getByRole("button", { name: "Compartir" }).click();
  await expect(page.getByText("No se pudo compartir. Usa «Guardar PDF».")).toBeVisible();

  // The new sale at 320 px: the date of a payment is read whole.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name: "Ventas" }).click();
  await press(page, "Nueva venta");
  await press(page, "Solo micas");
  await press(page, "Agregar fecha de pago");
  const date = page.getByLabel("Fecha del pago 1");
  await date.scrollIntoViewIfNeeded();
  expect((await date.boundingBox())!.width).toBeGreaterThan(200);
  await screenshots(page, "documents-3-due-320");
});
