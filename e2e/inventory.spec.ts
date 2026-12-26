/** Inventory screens under the production headers. Fictional products only. */
import { expect, test, type Page } from "@playwright/test";
import {
  captureDatabase, createAccess, field, heading, noSidewaysScroll as fits, press, screenshots, secondDevice, start, toBackup, toHome, unlock, watch, wide, write,
} from "./helpers";

const LONG = "Armazón Ficticio de Acetato Translúcido Edición Conmemorativa Extraordinariamenteeeeeeeeeeeeeeeeeeeeeeeee";
const ID = "11111111-1111-4111-8111-111111111111";

const shot = (page: Page, step: string) => screenshots(page, `inventory-${step}`);
const noSidewaysScroll = (page: Page, step: string) => fits(page, `inventory-size-${step}`);
const search = (page: Page) => page.getByRole("searchbox", { name: "Buscar productos" });
const item = (page: Page, name: string) => page.locator(".products a", { hasText: name });
const names = (page: Page) => page.locator(".products b:first-child:not(.product-figures b)");
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });
const notices = (page: Page) => page.getByRole("status", { name: "Avisos" });
const section = (page: Page, name: string) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name });
const count = (page: Page) => page.locator(".stock-count b");
const moves = (page: Page) => page.locator(".movements li");
const toProducts = async (page: Page) => { if (!wide(page)) await press(page, "‹ Volver"); };
const toInventory = async (page: Page) => {
  await section(page, "Inventario").click();
  await expect(search(page)).toBeVisible();
};

type Values = { sku?: string; category?: string; model?: string; cost?: string; price?: string; minimum?: string; initial?: string };
async function fill(page: Page, description: string, v: Values) {
  await field(page, "Descripción").fill(description);
  if (v.sku !== undefined) await page.getByLabel("SKU (opcional)").fill(v.sku);
  if (v.category !== undefined) await page.getByLabel("Categoría (opcional)").fill(v.category);
  if (v.model !== undefined) await field(page, "Modelo (opcional)").fill(v.model);
  if (v.cost !== undefined) await field(page, "Costo en pesos").fill(v.cost);
  await field(page, "Precio en pesos").fill(v.price ?? "500");
  if (v.minimum !== undefined) await field(page, "Existencia mínima").fill(v.minimum);
  if (v.initial !== undefined) await field(page, "Existencia inicial (opcional)").fill(v.initial);
}
async function newProduct(page: Page, description: string, v: Values = {}) {
  await press(page, "Nuevo producto");
  await expect(heading(page, "Nuevo producto")).toBeFocused();
  await fill(page, description, v);
  await press(page, "Guardar producto");
  await expect(heading(page, description)).toBeFocused();
}
const stored = (page: Page) => write(page, "SELECT kind, quantity, unit_cost, reason FROM stock_movement ORDER BY rowid", "values");

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await captureDatabase(page);
  await page.goto("/");
  await createAccess(page);
});

test("create, move and edit; money in cents, one movement per tap and the history", async ({ page }) => {
  const problems = await watch(page);
  const addresses: string[] = [];
  page.on("framenavigated", (f) => addresses.push(decodeURIComponent(f.url())));
  await page.reload();
  await unlock(page);
  await toInventory(page);
  await expect(page).toHaveURL(/#inventario$/);
  await expect(section(page, "Inventario")).toHaveAttribute("aria-current", "page");
  await expect(section(page, "Pacientes")).not.toHaveAttribute("aria-current");
  await expect(page.getByText("Todavía no hay productos.")).toBeVisible();
  await shot(page, "1-empty");
  await noSidewaysScroll(page, "empty");

  await press(page, "Nuevo producto");
  await expect(page).toHaveURL(/#producto-nuevo$/);
  await press(page, "Guardar producto");
  await expect(field(page, "Descripción")).toBeFocused();
  await expect(field(page, "Descripción")).toHaveAccessibleDescription("Escribe la descripción");
  // The price may be left empty.
  await expect(field(page, "Precio en pesos")).toHaveAccessibleDescription(/Déjalo vacío si no lo sabes.*1,250\.50/);
  await expect(field(page, "Precio en pesos")).not.toHaveAttribute("aria-invalid", "true");
  for (const name of ["Costo en pesos", "Precio en pesos"]) await expect(field(page, name)).toHaveAttribute("inputmode", "decimal");
  for (const name of ["Existencia mínima", "Existencia inicial (opcional)"]) await expect(field(page, name)).toHaveAttribute("inputmode", "numeric");
  await fill(page, "Armazón Ficticio Azul", { sku: "AR-01", category: "Armazón", model: "F-100", price: "1,5", cost: "10.555", initial: "1.5" });
  await press(page, "Guardar producto");
  await expect(field(page, "Costo en pesos")).toBeFocused();
  await expect(field(page, "Costo en pesos")).toHaveAttribute("aria-invalid", "true");
  await expect(field(page, "Precio en pesos")).toHaveAttribute("aria-invalid", "true");
  await expect(field(page, "Existencia inicial (opcional)")).toHaveAttribute("aria-invalid", "true");
  await shot(page, "2-form-errors");
  await field(page, "Costo en pesos").fill("");
  await field(page, "Precio en pesos").fill("1,250.50");
  await field(page, "Existencia inicial (opcional)").fill("3");
  await field(page, "Existencia mínima").fill("1");
  await press(page, "Guardar producto");
  await expect(heading(page, "Armazón Ficticio Azul")).toBeFocused();
  await expect(notices(page)).toContainText("Producto guardado");
  await expect(page).toHaveURL(/#producto\/[0-9a-f-]{36}$/);
  await expect(section(page, "Inventario")).toHaveAttribute("aria-current", "page");
  await expect(count(page)).toHaveText("3");
  await expect(page.locator(".stock dl")).toContainText("$1,250.50");
  await expect(page.locator(".stock dl")).toContainText("Sin dato");
  await expect(moves(page)).toHaveText([/Existencia inicial.*\+3/]);
  expect(await write(page, "SELECT json_extract(data, '$.cost'), json_extract(data, '$.price') FROM product", "values")).toEqual([[null, 125050]]);
  // Back does not return to the form.
  await page.goBack();
  await expect(page).toHaveURL(/#inventario$/);
  await page.goForward();
  await expect(heading(page, "Armazón Ficticio Azul")).toBeVisible();

  // Entry, with a cost other than the product's, tapped twice.
  await press(page, "Entrada");
  await expect(page).toHaveURL(/\/movimiento$/);
  await expect(heading(page, "Registrar movimiento")).toBeFocused();
  await expect(field(page, "¿Cuántos entran?")).toHaveAttribute("inputmode", "numeric");
  await press(page, "Guardar entrada");
  await expect(field(page, "¿Cuántos entran?")).toBeFocused();
  await field(page, "¿Cuántos entran?").fill("2");
  await field(page, "Costo por pieza en pesos (opcional)").fill("600");
  await expect(page.getByText(/El costo del producto \(sin dato\) no cambia solo/)).toBeVisible();
  await shot(page, "3-entry");
  await page.getByRole("button", { name: "Guardar entrada" }).dblclick();
  await expect(heading(page, "Armazón Ficticio Azul")).toBeFocused();
  await expect(count(page)).toHaveText("5");
  await expect(moves(page)).toHaveText([/Entrada.*Costo unitario: \$600\.00.*\+2/, /Existencia inicial/]);

  // An exit larger than the stock: cancel, then confirm.
  await press(page, "Salida");
  await field(page, "¿Cuántos salen?").fill("7");
  await press(page, "Guardar salida");
  await expect(field(page, "Motivo")).toBeFocused();
  await field(page, "Motivo").fill("Muestra ficticia");
  await press(page, "Guardar salida");
  const over = dialog(page, "¿Sacar más de lo que hay?");
  await expect(over).toContainText("Hay 5 en existencia y vas a sacar 7. Quedará en −2.");
  await shot(page, "4-confirm");
  await over.getByRole("button", { name: "Cancelar" }).click();
  await expect(over).toBeHidden();
  await expect(field(page, "¿Cuántos salen?")).toHaveValue("7");
  expect(await stored(page)).toHaveLength(2);
  await press(page, "Guardar salida");
  await over.getByRole("button", { name: "Registrar salida" }).dblclick();
  await expect(count(page)).toHaveText("-2");
  await expect(page.locator(".stock-count")).toContainText("Existencia negativa");
  await expect(moves(page).first()).toContainText("−7");
  expect(await stored(page)).toHaveLength(3);
  await shot(page, "5-product");
  await noSidewaysScroll(page, "product");

  // Count: the difference is shown, and with none nothing is written.
  await press(page, "Ajuste");
  await field(page, "¿Cuántos hay?").fill("4");
  await expect(page.getByText("Se registrará una diferencia de +6.")).toBeVisible();
  await field(page, "Motivo").fill("Conteo ficticio");
  await shot(page, "6-adjust");
  await noSidewaysScroll(page, "movement");
  await press(page, "Guardar ajuste");
  await expect(count(page)).toHaveText("4");
  await press(page, "Ajuste");
  await field(page, "¿Cuántos hay?").fill("4");
  await expect(page.getByText("Sin diferencia: no se registrará nada.")).toBeVisible();
  await field(page, "Motivo").fill("Conteo ficticio");
  await press(page, "Guardar ajuste");
  await expect(notices(page)).toContainText("No había diferencia: no se registró nada.");
  await expect(heading(page, "Armazón Ficticio Azul")).toBeVisible();
  expect(await stored(page)).toEqual([
    ["Inicial", 3, null, ""], ["Entrada", 2, 60000, ""], ["Salida", -7, null, "Muestra ficticia"], ["Ajuste", 6, null, "Conteo ficticio"],
  ]);

  // Editing, with the initial stock no longer asked.
  await press(page, "Editar");
  await expect(heading(page, "Editar producto")).toBeFocused();
  await expect(field(page, "Precio en pesos")).toHaveValue("1250.50");
  await expect(field(page, "Costo en pesos")).toHaveValue("");
  await expect(field(page, "Existencia inicial (opcional)")).toHaveCount(0);
  await field(page, "Costo en pesos").fill("600");
  await press(page, "Guardar cambios");
  await expect(notices(page)).toContainText("Cambios guardados");
  await expect(page.locator(".stock dl")).toContainText("$600.00");
  await page.reload();
  await unlock(page);
  await expect(heading(page, "Armazón Ficticio Azul")).toBeFocused();
  await expect(count(page)).toHaveText("4");

  // Deactivating hides it from the list without deleting it.
  await press(page, "Editar");
  await page.getByRole("checkbox", { name: /^Activo/ }).uncheck();
  await press(page, "Guardar cambios");
  await expect(page.getByText("Está desactivado: no aparece en la lista.")).toBeVisible();
  await toProducts(page);
  await expect(page.locator(".products li")).toHaveCount(0);
  await expect(page.getByText("No hay productos activos.")).toBeVisible();
  await page.getByRole("button", { name: /^Desactivados/ }).click();
  await expect(item(page, "Azul")).toContainText("Desactivado");

  await section(page, "Pacientes").click();
  await expect(section(page, "Pacientes")).toHaveAttribute("aria-current", "page");
  await expect(page).not.toHaveURL(/#/);
  // Between sections, back and forward.
  await toInventory(page);
  await page.goBack();
  await expect(section(page, "Pacientes")).toHaveAttribute("aria-current", "page");
  await page.goForward();
  await expect(search(page)).toBeVisible();

  for (const address of addresses) expect(address).not.toMatch(/fictici|armaz|AR-01/i);
  expect(problems).toEqual([]);
});

test("search, low stock, repeated SKU, categories and long texts", async ({ page }) => {
  const problems = await watch(page);
  await page.reload();
  await unlock(page);
  await toInventory(page);
  await newProduct(page, "Armazón Ficticio Rojo", { sku: "AR-02", category: "Armazón", model: "F-200", price: "900", minimum: "2", initial: "1" });
  await toProducts(page);
  await newProduct(page, "Solución Ficticia 120 ml", { category: "Accesorios", price: "85.50", initial: "12" });
  await toProducts(page);

  await press(page, "Nuevo producto");
  // Categories already used are offered.
  await expect(page.locator("#product-categories option")).toHaveCount(2);
  await fill(page, LONG, { sku: " ar-02 " });
  await press(page, "Guardar producto");
  await expect(page.getByLabel("SKU (opcional)")).toBeFocused();
  await expect(page.getByLabel("SKU (opcional)")).toHaveAccessibleDescription(/Ya hay un producto con ese SKU; no se guardó nada\./);
  await shot(page, "7-repeated-sku");
  await page.getByLabel("SKU (opcional)").fill("AR-03-ficticio-con-una-clave-larguísima-sin-espacios");
  await press(page, "Guardar producto");
  await expect(heading(page, LONG)).toBeVisible();
  await noSidewaysScroll(page, "long-product");
  await press(page, "Editar");
  await noSidewaysScroll(page, "long-form");
  await press(page, "Cancelar");
  await toProducts(page);

  await expect(names(page)).toHaveText([LONG, "Armazón Ficticio Rojo", "Solución Ficticia 120 ml"]);
  await search(page).fill("f-200 rojo");
  await expect(names(page)).toHaveText(["Armazón Ficticio Rojo"]);
  await search(page).press("Enter");
  await expect(heading(page, "Armazón Ficticio Rojo")).toBeVisible();
  await toProducts(page);
  await expect(search(page)).toHaveValue("f-200 rojo");
  await search(page).fill("nada ficticio");
  await expect(page.getByText("Ningún producto coincide con “nada ficticio”.")).toBeVisible();
  await press(page, "Ver todos");

  const low = page.getByRole("button", { name: /^Existencia baja/ });
  await expect(low).toHaveText("Existencia baja 1");
  await low.click();
  await expect(low).toHaveAttribute("aria-pressed", "true");
  await expect(names(page)).toHaveText(["Armazón Ficticio Rojo"]);
  await expect(item(page, "Rojo")).toContainText("Existencia baja");
  await shot(page, "8-low");
  await low.click();
  await expect(page.locator(".products li")).toHaveCount(3);

  // What a merge can leave: a repeated SKU, an unreadable product and a negative stock.
  await write(page, `INSERT INTO product VALUES ('${ID}', '{"sku":"AR-02","category":"","description":"Armazón Ficticio Gemelo","model":"","cost":null,"price":100,"minimum":0,"active":true}')`);
  await write(page, `INSERT INTO product VALUES ('damaged', '{}')`);
  await write(page, `INSERT INTO stock_movement VALUES ('m', '${ID}', -1, 'Salida', '2026-01-02', NULL, 'ficticio')`);
  await page.reload();
  await unlock(page);
  // The page is the product last opened or the list; the list in either case after this.
  await toInventory(page);
  await expect(page.getByText("No se pudo leer un producto. No se borró: sigue guardado.")).toBeVisible();
  await expect(page.getByText(/SKU AR-02: /)).toContainText("Armazón Ficticio Gemelo");
  await expect(item(page, "Gemelo")).toContainText("Existencia negativa");
  await shot(page, "9-list");
  await noSidewaysScroll(page, "list");
  // Every section fits in the header of the narrowest phone, with room for the three to come.
  const original = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    const nav = document.querySelector(".shell nav")!;
    for (const name of ["Ventas", "Agenda", "Dinero"]) nav.append(Object.assign(document.createElement("button"), { textContent: name }));
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  expect(new Set(await page.locator(".shell nav button").evaluateAll((all) => all.map((b) => b.getBoundingClientRect().top))).size).toBe(1);
  await page.screenshot({ path: `test-results/capturas/inventory-header-five-320-${test.info().project.name}.png` });
  await page.setViewportSize(original);

  for (const hash of ["#producto/00000000-0000-4000-8000-000000000000", "#producto/00000000-0000-4000-8000-000000000000/movimiento"]) {
    await page.goto(`/${hash}`);
    await page.reload();
    await unlock(page);
    await expect(heading(page, "No encontramos ese producto")).toBeFocused();
  }
  await press(page, "Ver productos");
  await expect(page).toHaveURL(/#inventario$/);
  expect(problems).toEqual([]);
});

test("what was typed is not lost: leaving, a failed save and a product changed while editing", async ({ page }) => {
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
  await toInventory(page);
  await newProduct(page, "Estuche Ficticio", { price: "50", initial: "2" });

  const leaving = dialog(page, "¿Salir sin guardar?");
  const keeps = async (input: string, value: string) => {
    await expect(leaving).toBeVisible();
    await press(page, "Seguir editando");
    await expect(field(page, input)).toHaveValue(value);
  };
  await press(page, "Salida");
  await field(page, "¿Cuántos salen?").fill("1");
  await field(page, "Motivo").fill("Ficticio");
  await page.goBack();
  await keeps("¿Cuántos salen?", "1");
  await press(page, "Cancelar");
  await keeps("¿Cuántos salen?", "1");
  await section(page, "Pacientes").click();
  await keeps("¿Cuántos salen?", "1");

  const fail = (failWrites: boolean) => page.evaluate((v) => { (window as unknown as { failWrites: boolean }).failWrites = v; }, failWrites);
  await fail(true);
  await press(page, "Guardar salida");
  await expect(page.getByText("No se pudo guardar y no se cambió nada. Vuelve a intentar.")).toBeVisible();
  await expect(field(page, "Motivo")).toHaveValue("Ficticio");
  await fail(false);
  expect(await stored(page)).toHaveLength(1);
  await section(page, "Inventario").click();
  await press(page, "Salir sin guardar");
  await expect(page).toHaveURL(/#inventario$/);

  await item(page, "Estuche").click();
  await press(page, "Editar");
  await field(page, "Precio en pesos").fill("75");
  await write(page, `UPDATE product SET data = json_set(data, '$.price', 6000, '$.description', 'Estuche Ficticio Fusionado')`);
  await press(page, "Guardar cambios");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Este producto cambió desde que lo abriste; no se guardó nada.");
  await expect(alert).toContainText("Descripción: Estuche Ficticio Fusionado");
  await expect(alert).toContainText("Precio: $60.00");
  await expect(field(page, "Precio en pesos")).toHaveValue("75");
  // What was not touched is brought up to date, so that saving does not undo it.
  await expect(field(page, "Descripción")).toHaveValue("Estuche Ficticio Fusionado");
  await alert.scrollIntoViewIfNeeded();
  await shot(page, "10-stale");
  await press(page, "Guardar cambios");
  await expect(heading(page, "Estuche Ficticio Fusionado")).toBeVisible();
  expect(await write(page, "SELECT json_extract(data, '$.price') FROM product", "values")).toEqual([[7500]]);
});

test("a long list draws a hundred at a time", async ({ page }) => {
  await write(page, `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
    INSERT INTO product SELECT printf('%08d-0000-4000-8000-000000000000', i),
      json_object('sku', printf('P-%04d', i), 'category', 'Ficticia', 'description', printf('Producto Ficticio %04d', i), 'model', '', 'cost', NULL, 'price', 100, 'minimum', 0, 'active', json('true')) FROM n`);
  await page.reload();
  await unlock(page);
  await toInventory(page);
  await expect(page.locator(".products li")).toHaveCount(100);
  await press(page, "Mostrar más");
  await expect(page.locator(".products li")).toHaveCount(200);
  await search(page).fill("p-1999");
  await expect(names(page)).toHaveText(["Producto Ficticio 1999"]);
});

test("a product changed on both devices is chosen reading both", async ({ page, browser }) => {
  const problems = await watch(page);
  await start(page);
  await unlock(page);
  await toInventory(page);
  await newProduct(page, "Armazón Ficticio Azul", { sku: "AR-01", category: "Armazón", price: "900", initial: "2" });
  const saveFile = async (device: Page) => {
    await toBackup(device);
    const [download] = await Promise.all([device.waitForEvent("download"), press(device, "Guardar archivo")]);
    const { readFile } = await import("node:fs/promises");
    return readFile(await download.path());
  };
  const reprice = async (device: Page, price: string) => {
    await item(device, "Azul").click();
    await press(device, "Editar");
    await field(device, "Precio en pesos").fill(price);
    await press(device, "Guardar cambios");
    await expect(heading(device, "Armazón Ficticio Azul")).toBeVisible();
  };
  const other = await secondDevice(browser, await saveFile(page));
  await toHome(other);
  await toInventory(other);
  await reprice(other, "950");
  const file = await saveFile(other);
  await toHome(page);
  await toInventory(page);
  await reprice(page, "1,000");

  await toBackup(page);
  await page.getByLabel("Elegir archivo").setInputFiles({ name: "respaldo.gop", mimeType: "application/octet-stream", buffer: file });
  await expect(page.getByRole("heading", { name: "Elige con cuál te quedas" })).toBeFocused();
  await expect(page.getByRole("radio", { name: "En este dispositivo" })).toHaveAccessibleDescription(/\$1,000\.00/);
  await expect(page.getByRole("radio", { name: "En el archivo" })).toHaveAccessibleDescription(/\$950\.00/);
  await shot(page, "11-conflict");
  await page.screenshot({ path: `test-results/capturas/inventory-11-conflict-full-${test.info().project.name}.png`, fullPage: true });
  await noSidewaysScroll(page, "conflict");
  await page.getByRole("radio", { name: "En el archivo" }).check();
  await press(page, "Unir");
  await expect(page.getByText("Listo: se unieron los datos del archivo.")).toBeFocused();
  await toHome(page);
  await toInventory(page);
  await expect(item(page, "Azul")).toContainText("$950.00");
  await other.context().close();
  expect(problems).toEqual([]);
});

test("a product without price says so, and a price of zero is shown as money", async ({ page }) => {
  await toInventory(page);
  await newProduct(page, "Mica Ficticia", { price: "" });
  await expect(page.locator(".stock dl")).toContainText("Sin precio");
  await expect(page.locator(".stock dl")).not.toContainText("$0.00");
  expect(await write(page, "SELECT json_extract(data, '$.price') FROM product", "values")).toEqual([[null]]);
  await shot(page, "no-price");
  await toProducts(page);
  await expect(item(page, "Mica Ficticia")).toContainText("Sin precio");
  await expect(item(page, "Mica Ficticia")).not.toContainText("$");
  await noSidewaysScroll(page, "no-price");

  await item(page, "Mica Ficticia").click();
  await press(page, "Editar");
  await expect(field(page, "Precio en pesos")).toHaveValue("");
  await field(page, "Precio en pesos").fill("0");
  await press(page, "Guardar cambios");
  await expect(page.locator(".stock dl")).toContainText("$0.00");
});
