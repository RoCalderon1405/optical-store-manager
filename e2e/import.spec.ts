/** Importing the store's Excel from the screen, under the production headers. Fictional files only. */
import { expect, test, type Page } from "@playwright/test";
import { fictionalFile, type Value, workbook, zip } from "../browser-tests/xlsx";
import { captureDatabase, createAccess, heading, noSidewaysScroll, press, screenshots, unlock, watch, wide, write } from "./helpers";

const DATA: Value[][] = [
  // 4: ready.
  ["F-1", "Armazón", "Armazón ficticio", "Azul", 32.4, 100, 2, null, null, null, null, 2],
  // 5: no price.
  ["F-2", "Accesorios", "Estuche ficticio", null, 10, null, 5, null, null, null, null, 5],
  // 6: no SKU, no cost, stock computed.
  [null, "Micas", "Mica ficticia de nombre muy largo con tratamiento antirreflejante y protección adicional", null, null, 200, 4, null, 1],
  // 7: only a note.
  [null, null, null, null, null, "cil hasta -2.00"],
  // 8 and 9: the same SKU twice.
  ["F-3", null, "Paño ficticio", null, 1, 5, 1, null, null, null, null, 1],
  ["f-3", null, "Otro paño ficticio", null, 1, 5, 1, null, null, null, null, 1],
  // 10: it does not add up.
  ["F-4", "Armazón", "Armazón ficticio rojo", null, 50, 90, 3, null, null, null, null, 1],
];
const FILE = fictionalFile(DATA);

const shot = (page: Page, step: string) => screenshots(page, `import-${step}`);
const fits = (page: Page, step: string) => noSidewaysScroll(page, `import-size-${step}`);
const choose = (page: Page, buffer: Buffer, label = "Elegir archivo") =>
  page.getByLabel(label).setInputFiles({ name: "inventario-ficticio.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
const group = (page: Page, name: string) => page.getByRole("region", { name });
const importButton = (page: Page) => page.getByRole("button", { name: /^Importar \d+ productos?$/ });
const section = (page: Page, name: string) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name });
const leaving = (page: Page) => page.getByRole("dialog", { name: "¿Salir sin guardar?" });
const toImport = async (page: Page) => {
  if (!wide(page) && (await page.getByRole("button", { name: "‹ Volver" }).isVisible())) await press(page, "‹ Volver");
  await press(page, "Importar Excel");
  await expect(heading(page, "Importar Excel")).toBeFocused();
};
const products = (page: Page) =>
  write(page, "SELECT json_extract(p.data, '$.description'), json_extract(p.data, '$.price'), coalesce((SELECT sum(quantity) FROM stock_movement m WHERE m.product_id = p.id), 0) FROM product p ORDER BY p.rowid", "values");

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await captureDatabase(page);
  await page.goto("/");
  await createAccess(page);
});

test("report, choose, confirm once, and the same file again adds nothing", async ({ page }) => {
  const problems = await watch(page);
  const addresses: string[] = [];
  page.on("framenavigated", (f) => addresses.push(decodeURIComponent(f.url())));
  await page.reload();
  await unlock(page);
  await section(page, "Inventario").click();
  await expect(page.getByText("Todavía no hay productos.")).toBeVisible();
  await shot(page, "1-empty");
  await toImport(page);
  await expect(page).toHaveURL(/#inventario\/importar$/);
  await expect(page.getByText(/Solo se lee la hoja «Inventario»/)).toBeVisible();
  await expect(page.getByText(/Importa en un solo dispositivo/)).toBeVisible();
  await shot(page, "2-choose");
  await fits(page, "choose");

  await choose(page, FILE);
  await expect(page.getByText("Todavía no se ha guardado nada.")).toBeVisible();
  await expect(heading(page, "Importar Excel")).toBeFocused();
  await expect(page.locator(".import-counts > div")).toHaveText(["Listos2", "Por revisar2", "No se pueden importar2", "Ya están en tu inventario0", "Ignoradas (notas)3"]);
  const ready = group(page, "Listos");
  await expect(ready).toContainText("1 entra sin precio; puedes ponerlo después en «Editar».");
  await expect(ready.getByRole("checkbox", { name: /Fila 4.*F-1.*Existencia: 2.*\$32\.40.*\$100\.00/ })).toBeChecked();
  await expect(ready.getByRole("checkbox", { name: /Fila 5.*Sin precio/ })).toBeChecked();
  const review = group(page, "Revisa antes de importar");
  const mica = review.getByRole("checkbox", { name: /Fila 6.*Mica.*Existencia: 3.*Sin costo.*Sin SKU/ });
  await expect(mica).not.toBeChecked();
  await expect(review.getByRole("checkbox", { name: /Fila 10.*La existencia no cuadra/ })).not.toBeChecked();
  const blocked = group(page, "No se pueden importar");
  await expect(blocked).toContainText("Corrígelos en Excel");
  await expect(blocked.locator("li")).toHaveText([/Fila 8.*Está repetido/, /Fila 9.*Está repetido/]);
  await expect(blocked.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByText("Es solo una nota")).toBeHidden();
  await page.getByText("Ignoradas (3)").click();
  await expect(page.getByText("Es solo una nota, sin producto: «cil hasta -2.00»")).toBeVisible();

  const all = review.getByRole("checkbox", { name: /^Seleccionar todos/ });
  await all.check();
  await expect(importButton(page)).toHaveText("Importar 4 productos");
  await all.uncheck();
  await mica.check();
  await expect(all).toHaveJSProperty("indeterminate", true);
  await expect(importButton(page)).toHaveText("Importar 3 productos");
  await page.getByText("Ignoradas (3)").click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator(".detail").evaluate((e) => e.scrollTo(0, 0));
  await shot(page, "3-report");
  await blocked.scrollIntoViewIfNeeded();
  await shot(page, "4-report-more");
  await fits(page, "report");
  expect(await products(page)).toEqual([]);

  // Leaving with the report open asks.
  await section(page, "Pacientes").click();
  await expect(leaving(page)).toBeVisible();
  await press(page, "Seguir editando");
  await page.goBack();
  await expect(leaving(page)).toBeVisible();
  await press(page, "Seguir editando");
  await expect(importButton(page)).toHaveText("Importar 3 productos");

  await importButton(page).dblclick();
  await expect(page.getByText("Se agregaron 3 productos.")).toBeFocused();
  expect(await products(page)).toEqual([["Armazón ficticio", 10000, 2], ["Estuche ficticio", null, 5], [expect.stringContaining("Mica"), 20000, 3]]);
  await shot(page, "5-done");
  await fits(page, "done");
  await press(page, "Ver el inventario");
  await expect(leaving(page)).toBeHidden();
  await expect(page).toHaveURL(/#inventario$/);
  await expect(page.locator(".products li")).toHaveCount(3);
  await shot(page, "6-list");
  await fits(page, "list");

  await toImport(page);
  await choose(page, FILE);
  await expect(group(page, "Ya están en tu inventario").locator("li")).toHaveText([/Fila 4/, /Fila 5/, /Fila 6/]);
  await expect(group(page, "Listos")).toHaveCount(0);
  await expect(importButton(page)).toHaveText("Importar 0 productos");
  await expect(importButton(page)).toBeDisabled();
  await expect(importButton(page)).toHaveAccessibleDescription("Marca al menos un producto para importar.");
  await group(page, "Ya están en tu inventario").scrollIntoViewIfNeeded();
  await shot(page, "7-again");
  await press(page, "Cancelar");
  await press(page, "Salir sin guardar");
  await expect(page).toHaveURL(/#inventario$/);
  expect(await products(page)).toHaveLength(3);

  for (const address of addresses) expect(address).not.toMatch(/fictici|armaz|F-1|xlsx/i);
  expect(problems).toEqual([]);
});

test("a wrong file says why, and then a good one is read", async ({ page }) => {
  await section(page, "Inventario").click();
  await toImport(page);
  const alert = page.getByRole("alert");
  const bad = Buffer.from("SKU,Descripción");
  await choose(page, bad);
  await expect(alert).toContainText("no es un Excel .xlsx");
  await choose(page, zip(workbook([], { sheet: "Otra ficticia" })));
  await expect(alert).toContainText("no tiene una hoja llamada «Inventario»");
  await shot(page, "8-error");
  // The same one again counts.
  await choose(page, bad);
  await expect(alert).toContainText("no es un Excel .xlsx");
  await choose(page, FILE);
  await expect(group(page, "Listos")).toBeVisible();
  await expect(alert).toHaveCount(0);
  await choose(page, bad, "Elegir otro archivo");
  await expect(alert).toContainText("no es un Excel .xlsx");
  // With no report open there is nothing to ask about.
  await press(page, "Cancelar");
  await expect(leaving(page)).toBeHidden();
  await expect(page).toHaveURL(/#inventario$/);
});

test("a long report draws a hundred, chooses all, and a failed import keeps it", async ({ page }) => {
  // The database worker rejects the next write when asked to.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: { id: number; args: unknown[] }) {
      const w = window as unknown as { failWrites?: boolean };
      if (w.failWrites && /^insert/i.test(String(message.args?.[0])))
        return void setTimeout(() => this.onmessage?.(new MessageEvent("message", { data: { id: message.id, error: { code: "failure", message: "simulado" } } })), 100);
      return (send as (m: unknown) => void).call(this, message);
    } as typeof send;
  });
  await page.reload();
  await unlock(page);
  await section(page, "Inventario").click();
  await toImport(page);
  await choose(page, fictionalFile(Array.from({ length: 150 }, (_, i): Value[] => [`P-${i}`, null, `Producto ficticio ${i}`, null, 1, 2, 1, null, null, null, null, 1])));
  const ready = group(page, "Listos");
  await expect(ready.locator("li")).toHaveCount(100);
  await expect(importButton(page)).toHaveText("Importar 150 productos");
  const all = ready.getByRole("checkbox", { name: /^Seleccionar todos/ });
  await all.uncheck();
  await expect(importButton(page)).toHaveText("Importar 0 productos");
  await all.check();
  await press(page, "Mostrar más");
  await expect(ready.locator("li")).toHaveCount(150);
  await ready.getByRole("checkbox", { name: /^Fila 4 / }).uncheck();

  const fail = (failWrites: boolean) => page.evaluate((v) => { (window as unknown as { failWrites: boolean }).failWrites = v; }, failWrites);
  await fail(true);
  await importButton(page).click();
  await expect(page.getByRole("alert")).toHaveText("No se pudo importar y no se guardó nada. Vuelve a intentar.");
  await expect(importButton(page)).toHaveText("Importar 149 productos");
  await shot(page, "9-failed");
  expect(await products(page)).toEqual([]);
  await fail(false);
  await importButton(page).click();
  await expect(page.getByText("Se agregaron 149 productos.")).toBeVisible();
  expect(await products(page)).toHaveLength(149);
});
