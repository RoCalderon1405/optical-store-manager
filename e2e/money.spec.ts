/** Expenses and fixed expenses, under the production headers. Fictional data only. */
import { expect, test, type Page } from "@playwright/test";
import { createAccess, field, heading, noSidewaysScroll, press, screenshots, start, toList, unlock, watch, write } from "./helpers";

/** The pointer left over a notice would keep it on screen. */
const shot = async (page: Page, step: string) => { await page.mouse.move(0, 0); await screenshots(page, `money-${step}`); };
const fits = (page: Page, step: string) => noSidewaysScroll(page, `money-size-${step}`);
const section = (page: Page, name: string) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name });
const view = (page: Page, name: string) => page.getByRole("navigation", { name: "Dinero" }).getByRole("button", { name, exact: true });
const rows = (page: Page) => page.locator(".money .money-rows li");
const record = (page: Page) => page.locator(".money-record");
/** A text field with suggestions. */
const category = (page: Page) => page.getByRole("combobox", { name: "Categoría (opcional)" });
const label = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const box = (page: Page, name: string) => page.getByRole("checkbox", { name });
const leaving = (page: Page) => page.getByRole("dialog", { name: "¿Salir sin guardar?" });
const stored = async (page: Page, table = "expense") =>
  (await write(page, `SELECT data FROM ${table} ORDER BY rowid`, "values")).map((r) => JSON.parse(r[0] as string) as Record<string, unknown>);
/** As the app sees it: the tests run in this time zone. */
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const yesterday = () => new Date(Date.parse(today()) - 86_400_000).toISOString().slice(0, 10);

const toMoney = async (page: Page) => {
  await section(page, "Dinero").click();
  await expect(view(page, "Gastos")).toHaveAttribute("aria-current", "page");
};
const newExpense = async (page: Page) => {
  await press(page, "Nuevo gasto");
  await expect(heading(page, "Nuevo gasto")).toBeFocused();
};
async function expense(page: Page, description: string, amount: string, paid = true) {
  await newExpense(page);
  await field(page, "Descripción").fill(description);
  await field(page, "Cantidad en pesos").fill(amount);
  if (!paid) await box(page, "Ya está pagado").uncheck();
  await press(page, "Guardar gasto");
  await expect(heading(page, description)).toBeFocused();
}

test.beforeEach(async ({ page }) => {
  await start(page);
  await createAccess(page);
});

test("record an expense, pay it, correct it, void and restore it", async ({ page }) => {
  test.slow();
  const problems = await watch(page);
  const addresses: string[] = [];
  page.on("framenavigated", (f) => addresses.push(decodeURIComponent(f.url())));
  await page.reload();
  await unlock(page);

  // Five sections fit a 360px phone, each easy to tap.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 740 });
  for (const name of ["Agenda", "Pacientes", "Ventas", "Inventario", "Dinero"]) {
    const button = (await section(page, name).boundingBox())!;
    expect(Math.min(button.width, button.height), name).toBeGreaterThanOrEqual(44);
    expect(button.x + button.width, name).toBeLessThanOrEqual(360);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.setViewportSize(size);

  await toMoney(page);
  await expect(page).toHaveURL(/#dinero$/);
  await expect(section(page, "Dinero")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Todavía no hay gastos.")).toBeVisible();
  // The switch between the views comes first in the list, on a phone too.
  const top = async (role: "navigation" | "searchbox", name: string) => (await page.getByRole(role, { name }).boundingBox())!.y;
  expect(await top("navigation", "Dinero")).toBeLessThan(await top("searchbox", "Buscar gastos"));
  await shot(page, "1-empty");

  // Each problem at its field, the first one focused, nothing stored.
  await press(page, "Registrar el primero");
  await expect(heading(page, "Nuevo gasto")).toBeFocused();
  await expect(label(page, "Fecha del gasto")).toHaveValue(today());
  await press(page, "Guardar gasto");
  await expect(field(page, "Descripción")).toBeFocused();
  await expect(field(page, "Descripción")).toHaveAccessibleDescription("Escribe la descripción");
  await expect(field(page, "Cantidad en pesos")).toHaveAccessibleDescription("Escribe una cantidad válida");
  await shot(page, "2-errors");
  await field(page, "Descripción").fill("Luz ficticia");
  await field(page, "Cantidad en pesos").fill("0");
  await press(page, "Guardar gasto");
  await expect(field(page, "Cantidad en pesos")).toHaveAccessibleDescription("La cantidad debe ser mayor que cero");
  await field(page, "Cantidad en pesos").fill("1,250.50");
  await label(page, "Fecha del gasto").fill("2099-01-01");
  await press(page, "Guardar gasto");
  await expect(label(page, "Fecha del gasto")).toHaveAccessibleDescription("Un gasto pagado no puede tener fecha futura");
  await label(page, "Fecha del gasto").fill(today());
  await label(page, "Fecha de pago").fill("");
  await press(page, "Guardar gasto");
  await expect(label(page, "Fecha de pago")).toHaveAccessibleDescription("Escribe la fecha de pago");
  expect(await stored(page)).toEqual([]);

  // Unpaid, and a double tap stores one.
  await box(page, "Ya está pagado").uncheck();
  await category(page).fill("Servicios");
  await field(page, "Proveedor (opcional)").fill("Proveedor Ficticio");
  await expect(box(page, "Afecta el resultado del mes")).toBeChecked();
  await expect(box(page, "Afecta el resultado del mes")).toHaveAccessibleDescription(/se restaría dos veces/);
  await shot(page, "3-new");
  await fits(page, "new");
  await page.getByRole("button", { name: "Guardar gasto" }).dblclick();
  await expect(heading(page, "Luz ficticia")).toBeFocused();
  await expect(page).toHaveURL(/#dinero\/gasto\/[0-9a-f-]{36}$/);
  expect(await stored(page)).toMatchObject([{ amount: 125050, paidDate: "", affectsResult: true, voided: false }]);
  await expect(record(page).locator(".money-state")).toHaveText("Por pagar");
  await shot(page, "4-record");
  await fits(page, "record");
  // Back does not return to the form.
  await page.goBack();
  await expect(page).toHaveURL(/#dinero$/);
  await expect(rows(page)).toHaveText([/Luz ficticia.*Servicios.*Proveedor Ficticio.*\$1,250\.50.*Por pagar/]);

  await newExpense(page);
  await expect(page.locator("#expense-categories option")).toHaveAttribute("value", "Servicios");
  await press(page, "Cancelar");
  await expense(page, "Agua ficticia", "100");
  await toList(page);
  await expect(page.locator(".money-total")).toHaveText("Por pagar$1,250.50");
  await shot(page, "5-list");
  await fits(page, "list");
  await page.getByRole("searchbox", { name: "Buscar gastos" }).fill("proveedor fic");
  await expect(rows(page)).toHaveText([/Luz ficticia/]);
  await page.getByRole("searchbox", { name: "Buscar gastos" }).fill("nada");
  await expect(page.getByText("Ningún gasto coincide con “nada”.")).toBeVisible();
  await page.getByRole("searchbox", { name: "Buscar gastos" }).fill("");
  await page.getByRole("button", { name: /^Por pagar/ }).click();
  await expect(rows(page)).toHaveText([/Luz ficticia/]);

  // Mark as paid, with its date and method.
  await rows(page).getByRole("link").click();
  await press(page, "Marcar como pagado");
  const pay = page.getByRole("dialog", { name: "Marcar como pagado" });
  await expect(pay.getByLabel("Fecha de pago")).toHaveValue(today());
  await pay.getByLabel("Fecha de pago").fill("2099-01-01");
  await pay.getByRole("button", { name: "Guardar pago" }).click();
  await expect(pay.getByLabel("Fecha de pago")).toHaveAccessibleDescription("La fecha de pago no puede ser futura");
  await pay.getByLabel("Fecha de pago").fill(today());
  await pay.getByRole("combobox", { name: "Forma de pago" }).click();
  await page.getByRole("option", { name: "Transferencia" }).click();
  await shot(page, "6-pay");
  await pay.getByRole("button", { name: "Guardar pago" }).dblclick();
  await expect(pay).toHaveCount(0);
  await expect(record(page).locator(".money-state")).toHaveText("Pagado");
  await expect(page.getByRole("button", { name: "Marcar como pagado" })).toHaveCount(0);
  expect((await stored(page))[0]).toMatchObject({ paidDate: today(), method: "Transferencia" });

  // Edit.
  await press(page, "Editar");
  await expect(heading(page, "Editar gasto")).toBeFocused();
  await expect(field(page, "Cantidad en pesos")).toHaveValue("1250.50");
  await field(page, "Cantidad en pesos").fill("1300");
  await box(page, "Afecta el resultado del mes").uncheck();
  await press(page, "Guardar cambios");
  await expect(record(page)).toContainText("$1,300.00");
  expect((await stored(page))[0]).toMatchObject({ amount: 130000, affectsResult: false, paidDate: today() });

  // Void with confirmation, and restore.
  await press(page, "Anular gasto");
  const voiding = page.getByRole("dialog", { name: "¿Anular el gasto?" });
  await expect(voiding).toContainText("Dejará de contar");
  await expect(voiding).toContainText("Seguirá en la lista");
  await shot(page, "7-void");
  await voiding.getByRole("button", { name: "Volver" }).click();
  expect((await stored(page))[0]).toMatchObject({ voided: false });
  await press(page, "Anular gasto");
  await voiding.getByRole("button", { name: "Sí, anular" }).dblclick();
  await expect(record(page).locator(".money-state")).toHaveText("Anulado");
  await toList(page);
  await press(page, "Todos");
  await expect(rows(page)).toHaveText([/Agua ficticia/]);
  await page.getByRole("button", { name: /^Anulados/ }).click();
  await expect(rows(page)).toHaveText([/Luz ficticia.*Anulado/]);
  await rows(page).getByRole("link").click();
  await press(page, "Restaurar gasto");
  await expect(record(page).locator(".money-state")).toHaveText("Pagado");
  expect((await stored(page))[0]).toMatchObject({ voided: false });
  expect(await stored(page)).toHaveLength(2);

  for (const address of addresses) expect(address).not.toMatch(/fictici/i);
  expect(problems).toEqual([]);
});

test("a fixed expense: create, change its amount, pay it and end it", async ({ page }) => {
  test.slow();
  const problems = await watch(page);
  await page.reload();
  await unlock(page);
  await toMoney(page);
  await view(page, "Gastos fijos").click();
  await expect(page).toHaveURL(/#dinero\/fijos$/);
  await expect(view(page, "Gastos fijos")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Todavía no hay gastos fijos")).toBeVisible();
  await shot(page, "8-fixed-empty");

  await press(page, "Nuevo gasto fijo");
  await expect(heading(page, "Nuevo gasto fijo")).toBeFocused();
  await label(page, "Primer día").fill("2026-01-01");
  await label(page, "Último día (opcional)").fill("2025-12-31");
  await field(page, "Descripción").fill("Renta ficticia");
  await field(page, "Cantidad al mes en pesos").fill("3000");
  await press(page, "Guardar gasto fijo");
  await expect(label(page, "Último día (opcional)")).toHaveAccessibleDescription(/El último día no puede ser anterior al primero/);
  await label(page, "Último día (opcional)").fill("");
  await page.getByRole("button", { name: "Guardar gasto fijo" }).dblclick();
  await expect(heading(page, "Renta ficticia")).toBeFocused();
  await expect(record(page)).toContainText("$3,000.00 al mes");
  await expect(record(page)).toContainText("Ya cuenta día por día en el resultado del mes");
  expect(await stored(page, "fixed_expense")).toHaveLength(1);
  await shot(page, "9-fixed-record");
  await fits(page, "fixed-record");

  // The new amount closes the old one and opens another.
  await press(page, "Cambiar monto");
  await expect(heading(page, "Cambiar monto")).toBeFocused();
  await expect(page.getByText("conservan el monto de antes")).toBeVisible();
  await field(page, "Nuevo monto al mes en pesos").fill("3500");
  await label(page, "Desde qué día").fill("2026-01-01");
  await press(page, "Guardar monto");
  await expect(label(page, "Desde qué día")).toHaveAccessibleDescription(/Debe ser después del primer día/);
  await label(page, "Desde qué día").fill(today());
  await shot(page, "10-amount");
  await page.getByRole("button", { name: "Guardar monto" }).dblclick();
  await expect(record(page)).toContainText("$3,500.00 al mes");
  expect(await stored(page, "fixed_expense")).toMatchObject([
    { amount: 300000, firstDay: "2026-01-01", lastDay: yesterday() }, { amount: 350000, firstDay: today(), lastDay: "" },
  ]);
  await toList(page);
  await expect(page.locator(".money-total")).toHaveText("Al mes, vigentes hoy$3,500.00");
  await expect(page.getByRole("heading", { name: "Terminados" })).toBeVisible();
  await expect(rows(page)).toHaveText([/Renta ficticia.*\$3,500\.00/, /Terminó el.*\$3,000\.00/]);
  await shot(page, "11-fixed-list");
  await fits(page, "fixed-list");

  // Its payment counts only in cash: the option is off and locked.
  await rows(page).first().getByRole("link").click();
  await press(page, "Registrar pago");
  await expect(heading(page, "Registrar pago")).toBeFocused();
  await expect(field(page, "Descripción")).toHaveValue("Renta ficticia");
  await expect(field(page, "Cantidad en pesos")).toHaveValue("3500");
  await expect(label(page, "Fecha de pago")).toHaveValue(today());
  await expect(box(page, "Afecta el resultado del mes")).not.toBeChecked();
  await expect(box(page, "Afecta el resultado del mes")).toBeDisabled();
  await expect(box(page, "Afecta el resultado del mes")).toHaveAccessibleDescription(/ya cuenta día por día/);
  await shot(page, "12-fixed-pay");
  await page.getByRole("button", { name: "Guardar gasto" }).dblclick();
  await expect(record(page).locator(".money-state")).toHaveText("Pagado");
  const payments = await stored(page);
  expect(payments).toMatchObject([{ amount: 350000, affectsResult: false, paidDate: today() }]);
  expect(payments[0]!.fixedId).toBeTruthy();
  // Still locked when correcting it.
  await press(page, "Editar");
  await expect(box(page, "Afecta el resultado del mes")).toBeDisabled();
  await press(page, "Cancelar");

  // Ending it: its last day.
  await toList(page);
  await view(page, "Gastos fijos").click();
  await rows(page).first().getByRole("link").click();
  await press(page, "Editar o terminar");
  await expect(field(page, "Cantidad al mes en pesos")).toHaveCount(0);
  await label(page, "Último día (opcional)").fill(today());
  await press(page, "Guardar cambios");
  await expect(record(page)).toContainText("Último día");
  expect((await stored(page, "fixed_expense"))[1]).toMatchObject({ amount: 350000, lastDay: today() });
  expect(problems).toEqual([]);
});

test("the payment date follows the expense date until it is typed by hand", async ({ page }) => {
  await toMoney(page);
  await newExpense(page);
  const date = label(page, "Fecha del gasto");
  const paid = label(page, "Fecha de pago");
  await date.fill("2026-01-05");
  await expect(paid).toHaveValue("2026-01-05");
  // Never into the future.
  await date.fill("2099-01-01");
  await expect(paid).toHaveValue(today());
  await date.fill("2026-01-06");
  await paid.fill("2026-01-20");
  await date.fill("2026-01-07");
  await expect(paid).toHaveValue("2026-01-20");
  await field(page, "Descripción").fill("Gas ficticio");
  await field(page, "Cantidad en pesos").fill("50");
  await press(page, "Guardar gasto");
  await expect(heading(page, "Gas ficticio")).toBeFocused();
  expect(await stored(page)).toMatchObject([{ date: "2026-01-07", paidDate: "2026-01-20" }]);

  // Correcting a stored one moves only what is typed.
  await press(page, "Editar");
  await date.fill("2026-01-02");
  await expect(paid).toHaveValue("2026-01-20");
  await press(page, "Guardar cambios");
  await expect(heading(page, "Gas ficticio")).toBeFocused();
  expect(await stored(page)).toMatchObject([{ date: "2026-01-02", paidDate: "2026-01-20" }]);
});

test("what was typed is not lost: leaving, stale data and an unreadable row", async ({ page }) => {
  test.slow();
  await toMoney(page);
  await newExpense(page);
  await field(page, "Descripción").fill("Aseo ficticio");
  await section(page, "Inventario").click();
  await expect(leaving(page)).toBeVisible();
  await press(page, "Seguir editando");
  await page.goBack();
  await expect(leaving(page)).toBeVisible();
  await press(page, "Seguir editando");
  await expect(field(page, "Descripción")).toHaveValue("Aseo ficticio");
  await press(page, "Cancelar");
  await leaving(page).getByRole("button", { name: "Salir sin guardar" }).click();
  await expect(page.getByText("Todavía no hay gastos.")).toBeVisible();

  await expense(page, "Aseo ficticio", "200", false);
  await press(page, "Editar");
  await field(page, "Descripción").fill("Limpieza ficticia");
  await write(page, "UPDATE expense SET data = json_set(data, '$.supplier', 'Proveedor del Otro')");
  await press(page, "Guardar cambios");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Este gasto cambió desde que lo abriste; no se guardó nada.");
  await expect(alert).toContainText("Proveedor del Otro");
  await expect(field(page, "Descripción")).toHaveValue("Limpieza ficticia");
  await expect(field(page, "Proveedor (opcional)")).toHaveValue("Proveedor del Otro");
  await alert.scrollIntoViewIfNeeded();
  await shot(page, "13-stale");
  await press(page, "Guardar cambios");
  await expect(heading(page, "Limpieza ficticia")).toBeFocused();
  expect(await stored(page)).toMatchObject([{ description: "Limpieza ficticia", supplier: "Proveedor del Otro" }]);

  // The same from the record's buttons.
  await write(page, "UPDATE expense SET data = json_set(data, '$.category', 'Otra')");
  await press(page, "Anular gasto");
  await page.getByRole("button", { name: "Sí, anular" }).click();
  await expect(page.getByRole("alert")).toContainText("Este gasto cambió; no se guardó nada.");
  await expect(record(page)).toContainText("Otra");
  expect((await stored(page))[0]).toMatchObject({ voided: false });

  await write(page, "INSERT INTO expense VALUES ('damaged', '{}')");
  await write(page, "INSERT INTO fixed_expense VALUES ('damaged', '{}')");
  await page.reload();
  await unlock(page);
  await toList(page);
  await expect(page.getByRole("alert")).toContainText("No se pudo leer un gasto. No se borró: sigue guardado");
  await expect(rows(page)).toHaveCount(1);
  await shot(page, "14-unreadable");
  await view(page, "Gastos fijos").click();
  await expect(page.getByRole("alert")).toContainText("No se pudo leer un gasto fijo.");
  // An address of one that is not there.
  await page.goto("/#dinero/gasto/00000000-0000-4000-8000-000000000000");
  await expect(heading(page, "No podemos mostrar ese gasto")).toBeVisible();
});

test("a list of more than 100 expenses and retrying a failed read", async ({ page }) => {
  await write(page, `INSERT INTO expense WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 150)
    SELECT 'e' || i, json_object('date', '2026-01-02', 'category', '', 'description', 'Gasto ficticio ' || i, 'supplier', '', 'amount', 100,
      'method', 'Efectivo', 'paidDate', '2026-01-02', 'affectsResult', json('true'), 'fixedId', NULL, 'voided', json('false')) FROM n`);
  await write(page, "ALTER TABLE fixed_expense RENAME TO moved_away");
  await section(page, "Dinero").click();
  await expect(page.getByRole("alert")).toHaveText("No se pudieron leer los gastos.");
  await write(page, "ALTER TABLE moved_away RENAME TO fixed_expense");
  await press(page, "Reintentar");
  await expect(rows(page)).toHaveCount(100);
  await press(page, "Mostrar más");
  await expect(rows(page)).toHaveCount(150);
});

test("a fixed expense recorded twice in a month is pointed out until one is voided", async ({ page }) => {
  await write(page, `INSERT INTO fixed_expense VALUES ('rent', '{"category":"","description":"Renta ficticia","amount":100,"firstDay":"2026-01-01","lastDay":""}')`);
  await write(page, `INSERT INTO expense SELECT v.i, json_object('date', '2026-01-02', 'category', '', 'description', 'Renta ficticia', 'supplier', '', 'amount', 100,
    'method', 'Efectivo', 'paidDate', '2026-01-02', 'affectsResult', json('false'), 'fixedId', 'rent', 'voided', json('false')) FROM (SELECT '33333333-3333-4333-8333-333333333333' AS i UNION ALL SELECT '44444444-4444-4444-8444-444444444444') v`);
  await toMoney(page);
  const notice = page.getByText("Hay un gasto fijo registrado más de una vez en el mismo mes.");
  await expect(notice).toBeVisible();
  await shot(page, "15-twice");
  await notice.getByRole("link").first().click();
  await press(page, "Anular gasto");
  await page.getByRole("button", { name: "Sí, anular" }).click();
  await expect(record(page)).toContainText("Anulado");
  await toList(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(notice).toHaveCount(0);
});

test("a fixed expense changed under its forms is not overwritten", async ({ page }) => {
  await write(page, `INSERT INTO fixed_expense VALUES ('11111111-1111-4111-8111-111111111111', '{"category":"","description":"Renta ficticia","amount":300000,"firstDay":"2026-01-01","lastDay":""}')`);
  await toMoney(page);
  await view(page, "Gastos fijos").click();
  await rows(page).getByRole("link").click();
  const alert = page.getByRole("alert");

  await press(page, "Editar o terminar");
  await field(page, "Descripción").fill("Local ficticio");
  await write(page, "UPDATE fixed_expense SET data = json_set(data, '$.category', 'Del Otro')");
  await press(page, "Guardar cambios");
  await expect(alert).toContainText("Este gasto fijo cambió desde que lo abriste; no se guardó nada.");
  await expect(alert).toContainText("Del Otro");
  await expect(field(page, "Descripción")).toHaveValue("Local ficticio");
  await expect(category(page)).toHaveValue("Del Otro");
  expect(await stored(page, "fixed_expense")).toMatchObject([{ description: "Renta ficticia", category: "Del Otro" }]);
  await press(page, "Guardar cambios");
  await expect(heading(page, "Local ficticio")).toBeFocused();
  expect(await stored(page, "fixed_expense")).toMatchObject([{ description: "Local ficticio", category: "Del Otro" }]);

  await press(page, "Cambiar monto");
  await field(page, "Nuevo monto al mes en pesos").fill("3500");
  await write(page, "UPDATE fixed_expense SET data = json_set(data, '$.amount', 320000)");
  await press(page, "Guardar monto");
  await expect(alert).toContainText("no se guardó nada.");
  await expect(alert).toContainText("$3,200.00");
  await expect(field(page, "Nuevo monto al mes en pesos")).toHaveValue("3500");
  expect(await stored(page, "fixed_expense")).toMatchObject([{ amount: 320000, lastDay: "" }]);
  await press(page, "Guardar monto");
  await expect(record(page)).toContainText("$3,500.00 al mes");
  expect(await stored(page, "fixed_expense")).toMatchObject([{ amount: 320000, lastDay: yesterday() }, { amount: 350000, firstDay: today() }]);
});
