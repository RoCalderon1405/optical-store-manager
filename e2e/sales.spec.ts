/** Sales screens under the production headers. Fictional people and products only. */
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import {
  createAccess, field, heading, noSidewaysScroll, press, register, screenshots, secondDevice, start, toBackup, toHome, toList, unlock, watch, write,
} from "./helpers";

const NAME = "Zoé Ficticia Núñez";
const FRAME = "11111111-1111-4111-8111-111111111111";
const NO_PRICE = "22222222-2222-4222-8222-222222222222";

const shot = (page: Page, step: string) => screenshots(page, `sales-${step}`);
const fits = (page: Page, step: string) => noSidewaysScroll(page, `sales-size-${step}`);
const section = (page: Page, name: string) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name });
const search = (page: Page) => page.getByRole("searchbox", { name: "Buscar ventas" });
const rows = (page: Page) => page.locator(".sales .sale-rows li");
const line = (page: Page, i: number) => page.getByRole("listitem", { name: `Artículo ${i}`, exact: true });
const state = (page: Page) => page.locator(".sale-state");
const count = async (page: Page, table: string) => (await write(page, `SELECT count(*) FROM ${table}`, "values"))[0]![0];
const sold = async (page: Page) => (await write(page, "SELECT id FROM sale", "values")).length;
/** Pieces of the frame there are, as the inventory says. */
const stock = async (page: Page) => {
  await section(page, "Inventario").click();
  const text = await page.locator(".products a", { hasText: "Armazón Ficticio Azul" }).locator(".product-figures > span").textContent();
  await section(page, "Ventas").click();
  return Number(text!.replace("Existencia: ", ""));
};
const toSales = async (page: Page) => {
  await section(page, "Ventas").click();
  await expect(search(page)).toBeVisible();
};
const addProduct = async (page: Page, name: string) => {
  await page.getByRole("searchbox", { name: "Buscar en el inventario" }).fill(name);
  await page.getByRole("list", { name: "Productos encontrados" }).getByRole("button", { name }).click();
};
const newSale = async (page: Page) => {
  await press(page, "Nueva venta");
  await expect(heading(page, "Nueva venta")).toBeFocused();
};
const method = async (page: Page, name: string) => {
  await page.getByRole("combobox", { name: "Forma de pago" }).click();
  await page.getByRole("option", { name }).click();
};
/** A sale of one frame, paid as said; ends on its record. */
async function sell(page: Page, paid?: string) {
  await newSale(page);
  await addProduct(page, "Armazón Ficticio Azul");
  if (paid) await field(page, "Cantidad en pesos").fill(paid);
  await press(page, "Guardar venta");
  await expect(page.getByRole("heading", { level: 1, name: /^Venta \d{6}-/ })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await start(page);
  await createAccess(page);
  const product = (id: string, description: string, sku: string, price: number | null) => write(page, `INSERT INTO product VALUES ('${id}',
    '{"sku":"${sku}","category":"","description":"${description}","model":"","cost":15000,"price":${price},"minimum":0,"active":true}')`);
  await product(FRAME, "Armazón Ficticio Azul", "AR-01", 50000);
  await product(NO_PRICE, "Estuche Ficticio", "ES-01", null);
  await write(page, `INSERT INTO stock_movement VALUES ('m1', '${FRAME}', 5, 'Inicial', '2026-01-02', NULL, ''), ('m2', '${NO_PRICE}', 2, 'Inicial', '2026-01-02', NULL, '')`);
  await page.reload();
  await unlock(page);
});

test("sell, charge, deliver, return, refund, guarantee and cancel", async ({ page }) => {
  test.slow();
  const problems = await watch(page);
  const addresses: string[] = [];
  page.on("framenavigated", (f) => addresses.push(decodeURIComponent(f.url())));
  await page.reload();
  await unlock(page);
  await register(page, NAME, "4495550102");
  await toList(page);
  await toSales(page);
  await expect(page).toHaveURL(/#ventas$/);
  await expect(section(page, "Ventas")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Todavía no hay ventas.")).toBeVisible();
  await shot(page, "1-empty");

  await newSale(page);
  await expect(page).toHaveURL(/#venta-nueva$/);
  await press(page, "Guardar venta");
  await expect(page.getByText("Agrega al menos un artículo")).toBeVisible();
  await page.getByRole("searchbox", { name: "Buscar paciente" }).fill("zoe");
  await page.getByRole("list", { name: "Pacientes encontrados" }).getByRole("button").click();
  await page.getByRole("searchbox", { name: "Buscar en el inventario" }).fill("ficti");
  await expect(page.getByRole("list", { name: "Productos encontrados" })).toContainText("Existencia: 5 · $500.00");
  await expect(page.getByRole("list", { name: "Productos encontrados" })).toContainText("Existencia: 2 · Sin precio");
  // Enter adds what was found first; it does not save.
  await page.getByRole("searchbox", { name: "Buscar en el inventario" }).fill("AR-01");
  await page.getByRole("searchbox", { name: "Buscar en el inventario" }).press("Enter");
  await expect(line(page, 1)).toContainText("Armazón Ficticio Azul");
  await addProduct(page, "Estuche Ficticio");
  await press(page, "Solo micas");
  await press(page, "Guardar venta");
  await expect(line(page, 2).getByRole("textbox", { name: "Precio c/u" })).toBeFocused();
  await expect(line(page, 2).getByRole("textbox", { name: "Precio c/u" })).toHaveAccessibleDescription("Escribe el precio");
  await expect(line(page, 3).getByRole("textbox", { name: "Precio c/u" })).toHaveAccessibleDescription("Escribe el precio");
  await shot(page, "2-errors");
  expect(await sold(page)).toBe(0);
  await press(page, "Quitar Estuche Ficticio");
  await line(page, 2).getByRole("textbox", { name: "Precio c/u" }).fill("300");
  await line(page, 1).getByRole("textbox", { name: "Cantidad" }).fill("9");
  await field(page, "Descuento en pesos (opcional)").fill("2000000");
  await press(page, "Guardar venta");
  await expect(field(page, "Descuento en pesos (opcional)")).toHaveAccessibleDescription("El descuento no puede ser mayor que el total");
  await field(page, "Descuento en pesos (opcional)").fill("100");
  await expect(page.locator(".sale-total b")).toHaveText("$4,700.00");

  // Not enough stock: said at its line, and the same form is corrected.
  await press(page, "Guardar venta");
  await expect(line(page, 1).getByRole("textbox", { name: "Cantidad" })).toHaveAccessibleDescription("No alcanza: solo hay 5 en existencia.");
  await expect(line(page, 1).getByRole("textbox", { name: "Cantidad" })).toBeFocused();
  await shot(page, "3-no-stock");
  expect(await sold(page)).toBe(0);
  await line(page, 1).getByRole("textbox", { name: "Cantidad" }).fill("2");
  await expect(page.locator(".sale-total b")).toHaveText("$1,200.00");

  await page.getByText("Datos del pedido (opcional)").click();
  await field(page, "Laboratorio").fill("Laboratorio Ficticio");
  await field(page, "Mica").fill("Monofocal");
  await page.getByLabel("Fecha prometida").fill("2099-01-10");
  await field(page, "Cantidad en pesos").fill("5000");
  await press(page, "Guardar venta");
  await expect(field(page, "Cantidad en pesos")).toHaveAccessibleDescription("Es más que el total: $1,200.00");
  await press(page, "Paga todo");
  await expect(field(page, "Cantidad en pesos")).toHaveValue("1200");
  await field(page, "Cantidad en pesos").fill("500");
  await expect(page.getByText("Queda a deber $700.00")).toBeVisible();
  await press(page, "Agregar fecha de pago");
  await page.getByLabel("Fecha del pago 1").fill("2099-02-01");
  await field(page, "Cantidad del pago 1").fill("800");
  await press(page, "Guardar venta");
  await expect(field(page, "Cantidad del pago 1")).toHaveAccessibleDescription(/suman más de lo que se debe/);
  await field(page, "Cantidad del pago 1").fill("700");
  await shot(page, "4-new");
  await fits(page, "new");
  await page.getByRole("button", { name: "Guardar venta" }).dblclick();
  await expect(page.getByRole("heading", { level: 1, name: /^Venta \d{6}-/ })).toBeFocused();
  await expect(page).toHaveURL(/#venta\/[0-9a-f-]{36}$/);
  const saleUrl = page.url();
  expect([await sold(page), await count(page, "payment")]).toEqual([1, 1]);
  await expect(state(page)).toContainText("Solicitado");
  await expect(state(page)).toContainText("Debe $700.00");
  await expect(page.locator(".sale-record")).toContainText("Laboratorio Ficticio");
  await expect(page.locator(".sale-record")).toContainText("1 de febrero de 2099");
  await expect(page.getByRole("link", { name: NAME, exact: true })).toBeVisible();
  await shot(page, "5-record");
  await fits(page, "record");
  expect(await stock(page)).toBe(3);
  await page.goto(saleUrl);
  await page.reload();
  await unlock(page);

  // One tap advances one step, also tapped twice.
  await page.getByRole("button", { name: "Marcar en proceso" }).dblclick();
  await expect(state(page)).toContainText("En proceso");
  await expect(page.getByRole("button", { name: "Marcar como listo" })).toBeEnabled();
  await expect(state(page)).toContainText("En proceso");

  // Pay off.
  await press(page, "Registrar pago");
  await expect(page).toHaveURL(/\/pago$/);
  await expect(field(page, "Cantidad en pesos")).toHaveValue("700");
  await field(page, "Cantidad en pesos").fill("701");
  await press(page, "Guardar pago");
  await expect(field(page, "Cantidad en pesos")).toHaveAccessibleDescription("Es más de lo que se debe: $700.00");
  await field(page, "Cantidad en pesos").fill("700");
  await method(page, "Transferencia");
  await shot(page, "6-payment");
  await page.getByRole("button", { name: "Guardar pago" }).dblclick();
  await expect(state(page)).toContainText("Pagada");
  expect(await count(page, "payment")).toBe(2);
  await expect(page.getByRole("button", { name: "Registrar pago" })).toHaveCount(0);
  // Back does not return to the form.
  await page.goBack();
  await expect(page).not.toHaveURL(/\/pago$/);
  await page.goForward();

  // Return one frame, then refund it.
  await press(page, "Devolución");
  const back = page.getByRole("textbox", { name: "¿Cuántos regresan de Armazón Ficticio Azul?" });
  await back.fill("3");
  await press(page, "Guardar devolución");
  await expect(back).toHaveAccessibleDescription(/Solo quedan 2 por devolver/);
  await back.fill("1");
  await expect(field(page, "Abono en pesos")).toHaveValue("500");
  await press(page, "Guardar devolución");
  await expect(field(page, "Motivo")).toHaveAccessibleDescription("Escribe el motivo");
  await field(page, "Motivo").fill("No le quedó");
  await shot(page, "7-return");
  await page.getByRole("button", { name: "Guardar devolución" }).dblclick();
  await expect(state(page)).toContainText("A favor $500.00");
  expect(await count(page, "sale_return")).toBe(1);
  await press(page, "Reembolso");
  await expect(field(page, "Cantidad en pesos")).toHaveValue("500");
  await page.getByRole("button", { name: "Guardar reembolso" }).dblclick();
  await expect(state(page)).toContainText("Pagada");
  expect(await count(page, "payment")).toBe(3);
  await shot(page, "8-returned");
  expect(await stock(page)).toBe(4);
  await rows(page).first().getByRole("link").click();

  // Warranty: without price, takes stock and is linked both ways.
  await press(page, "Garantía");
  await expect(heading(page, "Garantía")).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Precio c/u" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Primer pago (opcional)" })).toHaveCount(0);
  await press(page, "Agregar: Armazón Ficticio Azul");
  await shot(page, "9-warranty");
  await page.getByRole("button", { name: "Guardar garantía" }).dblclick();
  await expect(page.getByText(/Es garantía de la venta \d{6}-/)).toBeVisible();
  await expect(state(page)).toContainText("Pagada");
  expect(await sold(page)).toBe(2);
  await page.getByRole("link", { name: /^venta \d{6}-/ }).click();
  await expect(page.getByRole("heading", { name: "Garantías" })).toBeVisible();

  // Cancel: what goes back to stock and what is left to refund.
  expect(await stock(page)).toBe(3);
  await page.goto(saleUrl);
  await page.reload();
  await unlock(page);
  await press(page, "Cancelar venta");
  await expect(page.getByText("Quedará por reembolsar: $700.00")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Armazón Ficticio Azul/ })).toBeChecked();
  await shot(page, "10-cancel");
  await press(page, "Cancelar venta");
  const dialog = page.getByRole("dialog", { name: "¿Cancelar la venta?" });
  await expect(dialog).toContainText("No se puede deshacer.");
  await dialog.getByRole("button", { name: "Sí, cancelar" }).dblclick();
  await expect(state(page)).toContainText("Cancelado");
  await expect(state(page)).toContainText("Cancelada · A favor $700.00");
  for (const name of ["Registrar pago", "Cambiar avance", "Garantía", "Cancelar venta", "Devolución"])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reembolso", exact: true })).toBeVisible();
  expect(await stock(page)).toBe(4);

  // The patient record shows their sales and starts one with them.
  await section(page, "Pacientes").click();
  await page.locator(".people a", { hasText: NAME }).click();
  const theirs = page.getByRole("region", { name: "Ventas" });
  await expect(theirs.locator(".sale-rows li")).toHaveCount(2);
  await expect(theirs).toContainText("Cancelada · A favor $700.00");
  await theirs.scrollIntoViewIfNeeded();
  await shot(page, "11-patient");
  await fits(page, "patient");
  await theirs.getByRole("button", { name: "Nueva venta" }).click();
  await expect(page).toHaveURL(/#venta-nueva\/[0-9a-f-]{36}$/);
  await expect(page.locator(".picked")).toContainText(NAME);
  await addProduct(page, "Armazón Ficticio Azul");
  await press(page, "Guardar venta");
  await expect(state(page)).toContainText("Debe $500.00");
  // Back returns to the patient, not to the form.
  await page.goBack();
  await expect(heading(page, NAME)).toBeVisible();

  // The list: balances, search and filters.
  await toSales(page);
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByRole("button", { name: /^Con adeudo/ })).toHaveText("Con adeudo 1");
  await expect(page.getByRole("button", { name: /^Vencidas/ })).toHaveText("Vencidas 0");
  await expect(page.getByRole("button", { name: /^Por entregar/ })).toHaveText("Por entregar 2");
  await shot(page, "12-list");
  await fits(page, "list");
  await page.getByRole("button", { name: /^Con adeudo/ }).click();
  await expect(rows(page)).toHaveText([/Debe \$500\.00/]);
  await page.getByRole("button", { name: /^Vencidas/ }).click();
  await expect(page.getByText("No hay ventas vencidas.")).toBeVisible();
  await press(page, "Ver todas");
  await search(page).fill("449 555 0102");
  await expect(rows(page)).toHaveCount(3);
  await search(page).fill("nadie");
  await expect(page.getByText("Ninguna venta coincide con “nadie”.")).toBeVisible();

  for (const address of addresses) expect(address).not.toMatch(/fictici|zo[eé]|449\s?555/i);
  expect(problems).toEqual([]);
});

test("the fees of Configuración apply to the next charge", async ({ page }) => {
  test.slow();
  await press(page, "Configuración");
  const card = field(page, "Tarjeta de crédito (%)");
  await expect(page.getByText("Solo se aplica a los cobros que registres desde ahora.")).toBeVisible();
  await card.fill("101");
  await press(page, "Guardar comisiones");
  await expect(card).toHaveAccessibleDescription("No puede pasar de 100 %");
  await card.fill("3.505");
  await press(page, "Guardar comisiones");
  await expect(card).toHaveAccessibleDescription("Escribe una comisión válida");
  await card.fill("3.5");
  // Leaving without saving is asked about.
  await section(page, "Ventas").click();
  await expect(page.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(page, "Seguir editando");
  await press(page, "Guardar comisiones");
  await expect(card).toHaveValue("3.50");
  await card.scrollIntoViewIfNeeded();
  await shot(page, "13-fees");
  await fits(page, "fees");

  // Changed elsewhere meanwhile: nothing is saved and it says what is there.
  await write(page, `UPDATE setting SET value = '{"Tarjeta de crédito":400}' WHERE key = 'payment-fees'`);
  await expect(field(page, "Efectivo (%)")).toHaveCount(0);
  await field(page, "Tarjeta de débito (%)").fill("1");
  await press(page, "Guardar comisiones");
  await expect(page.getByRole("alert")).toContainText("Las comisiones cambiaron desde que las abriste; no se guardó nada.");
  await expect(page.getByRole("alert")).toContainText("Tarjeta de crédito: 4 %");
  await field(page, "Tarjeta de crédito (%)").fill("3.5");
  await field(page, "Tarjeta de débito (%)").fill("");
  await press(page, "Guardar comisiones");
  await expect(field(page, "Tarjeta de crédito (%)")).toHaveValue("3.50");

  await toSales(page);
  await newSale(page);
  await addProduct(page, "Armazón Ficticio Azul");
  await press(page, "Paga todo");
  await method(page, "Tarjeta de crédito");
  await press(page, "Guardar venta");
  await expect(page.locator(".sale-record")).toContainText("Comisión: $17.50");
  expect(await write(page, "SELECT fee FROM payment", "values")).toEqual([[1750]]);
});

test("what was typed is not lost: leaving, a failed save, a stale progress and what a merge can leave", async ({ page }) => {
  test.slow();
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
  await toSales(page);

  await newSale(page);
  await addProduct(page, "Armazón Ficticio Azul");
  const leaving = page.getByRole("dialog", { name: "¿Salir sin guardar?" });
  await section(page, "Inventario").click();
  await expect(leaving).toBeVisible();
  await press(page, "Seguir editando");
  await page.goBack();
  await expect(leaving).toBeVisible();
  await press(page, "Seguir editando");
  await expect(line(page, 1)).toBeVisible();

  const fail = (failWrites: boolean) => page.evaluate((v) => { (window as unknown as { failWrites: boolean }).failWrites = v; }, failWrites);
  await fail(true);
  await press(page, "Guardar venta");
  await expect(page.getByText("No se pudo guardar y no se cambió nada. Vuelve a intentar.")).toBeVisible();
  await fail(false);
  expect(await sold(page)).toBe(0);
  // The same form, corrected, saves once.
  await line(page, 1).getByRole("textbox", { name: "Precio c/u" }).fill("450");
  await press(page, "Guardar venta");
  await expect(state(page)).toContainText("Debe $450.00");
  expect(await sold(page)).toBe(1);

  await press(page, "Cambiar avance");
  await field(page, "Laboratorio").fill("Laboratorio Propio");
  await press(page, "Cancelar");
  await expect(leaving).toBeVisible();
  await press(page, "Seguir editando");
  await write(page, `UPDATE sale_progress SET data = json_set(data, '$.status', 'Listo', '$.lens', 'Bifocal')`);
  await press(page, "Guardar cambios");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Esta venta cambió desde que la abriste; no se guardó nada.");
  await expect(alert).toContainText("Bifocal");
  await expect(field(page, "Laboratorio")).toHaveValue("Laboratorio Propio");
  // What was not touched is brought up to date, so that saving does not undo it.
  await expect(field(page, "Mica")).toHaveValue("Bifocal");
  await alert.scrollIntoViewIfNeeded();
  await shot(page, "14-stale");
  await press(page, "Guardar cambios");
  await expect(state(page)).toContainText("Listo");
  expect(await write(page, "SELECT json_extract(data, '$.laboratory'), json_extract(data, '$.lens') FROM sale_progress", "values")).toEqual([["Laboratorio Propio", "Bifocal"]]);

  // An overdue date, a refund recorded on two devices and a sale that cannot be read.
  await write(page, `UPDATE sale_progress SET data = json_set(data, '$.dueDates', json('[{"date":"2026-01-05","cents":10000}]'))`);
  await write(page, "INSERT INTO payment (id, patient_id, cents, date, sale_id, method) SELECT 'refund', NULL, -100, '2026-01-06', id, 'Efectivo' FROM sale");
  await write(page, "INSERT INTO sale VALUES ('damaged', NULL, '2026-01-01', '{}')");
  await write(page, "INSERT INTO sale_progress VALUES ('damaged', 'null')");
  const url = page.url();
  await page.reload();
  await unlock(page);
  await expect(page).toHaveURL(url);
  await expect(page.getByText("Se devolvió más de lo que se pagó: revisa los pagos.")).toBeVisible();
  await expect(page.getByText("Tiene $101.00 atrasado.").or(page.getByText("Tiene $100.00 atrasado."))).toBeVisible();
  await shot(page, "15-overdue");
  await press(page, "Registrar pago");
  await page.getByRole("button", { name: /^Cobrar solo lo atrasado/ }).click();
  await expect(field(page, "Cantidad en pesos")).not.toHaveValue("451");
  await page.goBack();
  await leaving.getByRole("button", { name: "Salir sin guardar" }).click();
  await expect(state(page)).toBeVisible();
  await toList(page);
  await expect(page.getByText("No se pudo leer una venta. No se borró: sigue guardada.")).toBeVisible();
  await expect(rows(page)).toContainText(["Vencida"]);

  await page.setViewportSize({ width: 320, height: 568 });
  // Narrow now, whatever the project: the list is its own page.
  await toSales(page);
  await newSale(page);
  await press(page, "Otro");
  await press(page, "Agregar fecha de pago");
  await shot(page, "16-320");
  await fits(page, "new-empty-320");
  // Addresses of a sale that is not there.
  await page.goto("/#venta/00000000-0000-4000-8000-000000000000/pago");
  // The new sale on screen was not saved.
  await leaving.getByRole("button", { name: "Salir sin guardar" }).click();
  await expect(heading(page, "No podemos mostrar esa venta")).toBeVisible();
});

test("a sale's progress changed on both devices is chosen reading both", async ({ page, browser }) => {
  test.slow();
  const problems = await watch(page);
  await page.reload();
  await unlock(page);
  await register(page, NAME, "4495550102");
  await toList(page);
  await toSales(page);
  await sell(page, "100");
  const saveFile = async (device: Page) => {
    await toBackup(device);
    const [download] = await Promise.all([device.waitForEvent("download"), press(device, "Guardar archivo")]);
    return readFile(await download.path());
  };
  const laboratory = async (device: Page, name: string) => {
    await toSales(device);
    await rows(device).first().getByRole("link").click();
    await press(device, "Cambiar avance");
    await field(device, "Laboratorio").fill(name);
    await press(device, "Guardar cambios");
    await expect(device.locator(".sale-record")).toContainText(name);
  };
  const other = await secondDevice(browser, await saveFile(page));
  await toHome(other);
  await laboratory(other, "Laboratorio del Otro");
  const file = await saveFile(other);
  await toHome(page);
  await laboratory(page, "Laboratorio de Aquí");

  await toBackup(page);
  await page.getByLabel("Elegir archivo").setInputFiles({ name: "respaldo.gop", mimeType: "application/octet-stream", buffer: file });
  await expect(page.getByRole("heading", { name: "Elige con cuál te quedas" })).toBeFocused();
  await expect(page.getByRole("group", { name: /Avance de una venta \(folio \d{6}-/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: "En este dispositivo" })).toHaveAccessibleDescription(/Laboratorio de Aquí/);
  await expect(page.getByRole("radio", { name: "En el archivo" })).toHaveAccessibleDescription(/Laboratorio del Otro/);
  await shot(page, "17-conflict");
  await page.screenshot({ path: `test-results/capturas/sales-17-conflict-full-${test.info().project.name}.png`, fullPage: true });
  await fits(page, "conflict");
  await page.getByRole("radio", { name: "En el archivo" }).check();
  await press(page, "Unir");
  await expect(page.getByText("Listo: se unieron los datos del archivo.")).toBeFocused();
  await toHome(page);
  await toSales(page);
  await rows(page).first().getByRole("link").click();
  await expect(page.locator(".sale-record")).toContainText("Laboratorio del Otro");
  await other.context().close();
  expect(problems).toEqual([]);
});

test("a stale cancellation, unreadable returns, a list of more than 100 and retrying a failed read", async ({ page }) => {
  await toSales(page);
  await sell(page, "100");

  await press(page, "Cancelar venta");
  const dialog = page.getByRole("dialog", { name: "¿Cancelar la venta?" });
  await press(page, "Cancelar venta");
  // What a merge from another device would leave while the person decides.
  await write(page, "UPDATE sale_progress SET data = json_set(data, '$.status', 'Listo')");
  await dialog.getByRole("button", { name: "Sí, cancelar" }).click();
  await expect(page.getByRole("alert")).toHaveText("La venta cambió desde que abriste esta página; no se canceló. Revisa y confirma otra vez.");
  expect(await write(page, "SELECT json_extract(data, '$.cancelled') FROM sale_progress", "values")).toEqual([[null]]);
  // Confirming again cancels, without undoing what arrived.
  await press(page, "Cancelar venta");
  await dialog.getByRole("button", { name: "Sí, cancelar" }).click();
  await expect(state(page)).toContainText("Cancelad");
  expect(await write(page, "SELECT json_extract(data, '$.status') FROM sale_progress", "values")).toEqual([["Listo"]]);

  await write(page, "INSERT INTO sale_return SELECT 'damaged', id, date, 0, '{}', '' FROM sale");
  await page.reload();
  await unlock(page);
  await expect(page.getByRole("alert")).toContainText("No se pudo leer alguna devolución de esta venta.");

  // 150 more, copies of the one sold.
  await write(page, `INSERT INTO sale WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 150)
    SELECT 'copy' || i, NULL, date, data FROM sale, n`);
  await write(page, "INSERT INTO sale_progress SELECT s.id, p.data FROM sale s, sale_progress p WHERE s.id LIKE 'copy%'");
  await section(page, "Inventario").click();
  await expect(page.locator(".products a").first()).toBeVisible();
  await write(page, "ALTER TABLE sale_return RENAME TO moved_away");
  await section(page, "Ventas").click();
  await expect(page.getByRole("alert")).toHaveText("No se pudieron leer las ventas.");
  await write(page, "ALTER TABLE moved_away RENAME TO sale_return");
  await press(page, "Reintentar");
  await expect(rows(page)).toHaveCount(100);
  await press(page, "Mostrar más");
  await expect(rows(page)).toHaveCount(151);
});

test("a return that looks repeated is shown in the list and answered in the sale", async ({ page }) => {
  await toSales(page);
  await newSale(page);
  await addProduct(page, "Armazón Ficticio Azul");
  await line(page, 1).getByRole("textbox", { name: "Cantidad" }).fill("3");
  await press(page, "Guardar venta");
  await expect(state(page)).toContainText("Debe");
  // What a merge from two devices would leave.
  await write(page, `INSERT INTO sale_return SELECT v.i, s.id, s.date, 50000, '[{"productId":"${FRAME}","quantity":1}]', 'Motivo ficticio'
    FROM sale s, (SELECT '1' AS i UNION ALL SELECT '2' UNION ALL SELECT '3') v`);
  await page.reload();
  await unlock(page);
  await expect(page.getByText("Puede que una devolución esté registrada dos veces.")).toBeVisible();
  await shot(page, "17-repeated");
  await page.getByRole("button", { name: "Son dos distintas" }).last().scrollIntoViewIfNeeded();
  await shot(page, "18-repeated-answer");
  await fits(page, "repeated");
  await toList(page);
  await expect(page.getByText("Puede haber una devolución registrada dos veces.")).toBeVisible();
  await page.getByRole("link", { name: /^venta / }).click();

  await page.getByRole("button", { name: "Anular la repetida" }).first().click();
  await page.getByRole("button", { name: "Sí, anular" }).click();
  await expect(page.getByText("Anulada: estaba repetida")).toBeVisible();
  await press(page, "Son dos distintas");
  await expect(page.getByRole("button", { name: "Son dos distintas" })).toHaveCount(0);
  await expect(page.getByText("Puede que una devolución esté registrada dos veces.")).toHaveCount(0);
  await expect(page.locator(".amounts").first()).toContainText("$1,000.00");
});

test("a charge typed wrong is voided and recorded again with its date", async ({ page }) => {
  await toSales(page);
  await sell(page, "500");
  await press(page, "Anular pago");
  const dialog = page.getByRole("dialog", { name: "¿Anular este pago?" });
  await expect(dialog).toContainText("$500.00 · Efectivo");
  await press(page, "Volver");
  await expect(dialog).toHaveCount(0);
  await press(page, "Anular pago");
  await shot(page, "19-void");
  await dialog.getByRole("button", { name: "Sí, anular" }).click();
  await expect(page.getByText("Anulado: no cuenta")).toBeVisible();
  await expect(page.getByRole("button", { name: "Anular pago" })).toHaveCount(0);
  expect(await count(page, "payment")).toBe(2);

  await press(page, "Registrar pago");
  await page.getByLabel("Fecha de pago", { exact: true }).fill("");
  await press(page, "Guardar pago");
  await expect(page.getByLabel("Fecha de pago", { exact: true })).toHaveAccessibleDescription("Escribe la fecha de pago");
  await page.getByLabel("Fecha de pago", { exact: true }).fill("2099-01-01");
  await press(page, "Guardar pago");
  await expect(page.getByLabel("Fecha de pago", { exact: true })).toHaveAccessibleDescription("La fecha no puede ser futura");
  await page.getByLabel("Fecha de pago", { exact: true }).fill("2026-01-02");
  await page.getByRole("textbox", { name: "Cantidad en pesos" }).fill("50");
  await shot(page, "20-again");
  await press(page, "Guardar pago");
  await expect(page.getByText("2 de enero de 2026")).toBeVisible();
  expect((await write(page, "SELECT cents, date FROM payment ORDER BY rowid DESC LIMIT 1", "values"))[0]).toEqual([5000, "2026-01-02"]);
});
