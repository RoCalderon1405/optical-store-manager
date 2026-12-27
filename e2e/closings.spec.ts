/** Caja and Cierres, under the production headers. Fictional data only. */
import { expect, test, type Page } from "@playwright/test";
import { createAccess, field, heading, noSidewaysScroll, press, screenshots, start, unlock, watch, write } from "./helpers";

/** A Wednesday: the week is December 21 to 27. Fixed, so the figures below can be worked out by hand. */
const NOW = new Date("2026-12-23T18:00:00.000Z");
const FRAME = "11111111-1111-4111-8111-111111111111";
const CASE = "22222222-2222-4222-8222-222222222222";

const shot = async (page: Page, step: string) => { await page.mouse.move(0, 0); await screenshots(page, `closings-${step}`); };
/** The whole page, for what does not fit in one screen. */
const whole = async (page: Page, step: string) => {
  await page.screenshot({ path: `test-results/capturas/closings-${step}-full-${test.info().project.name}.png`, fullPage: true });
};
const fits = (page: Page, step: string) => noSidewaysScroll(page, `closings-size-${step}`);
const view = (page: Page, name: string) => page.getByRole("navigation", { name: "Dinero" }).getByRole("button", { name, exact: true });
const headline = (page: Page) => page.getByRole("region", { name: "Efectivo en la caja" });
const expected = (page: Page) => headline(page).locator("b");
const totals = (page: Page) => page.getByRole("region", { name: "Totales" });
const net = (page: Page) => totals(page).locator(".closings-figure").first();
const profit = (page: Page) => totals(page).locator(".closings-figure").last();
const history = (page: Page) => page.locator(".closings-history li");
const leaving = (page: Page) => page.getByRole("dialog", { name: "¿Salir sin guardar?" });
const block = (page: Page, name: "Caja" | "Resultado") => page.getByRole("region", { name, exact: true });
const period = (page: Page) => page.locator(".closings-period");
const next = (page: Page) => page.getByRole("button", { name: "Siguiente ›" });
const movements = (page: Page) => write(page, "SELECT date, cents, reason FROM cash_movement ORDER BY rowid", "values");
const counts = (page: Page) => write(page, "SELECT counted, expected, note FROM cash_count ORDER BY rowid", "values");
/** A count of an earlier day, so that today's have something to differ from. */
const earlierCount = (page: Page) => write(page, `INSERT INTO cash_count VALUES ('${crypto.randomUUID()}', '2026-12-22', '2026-12-22T18:00:00.000Z', 0, 0, '')`);
const paidExpense = (amount: number, date: string) => `INSERT INTO expense VALUES ('${crypto.randomUUID()}',
  '{"date":"${date}","category":"","description":"Gasto ficticio","supplier":"","amount":${amount},"method":"Efectivo","paidDate":"${date}","affectsResult":true,"fixedId":null,"voided":false}')`;

const toDrawer = async (page: Page) => {
  await page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name: "Dinero" }).click();
  await view(page, "Caja").click();
  await expect(heading(page, "Caja")).toBeFocused();
};
/** A line of a list of amounts, by its exact label. */
const amount = (scope: ReturnType<typeof block>, label: string) => scope.locator("dl > div").filter({ has: scope.page().getByText(label, { exact: true }) }).locator("dd");

async function movement(page: Page, direction: "Meter" | "Sacar", pesos: string, reason: string) {
  await press(page, "Meter o sacar dinero");
  await expect(heading(page, "Meter o sacar dinero")).toBeFocused();
  await page.getByRole("radio", { name: `${direction} dinero` }).check();
  await field(page, "Cantidad en pesos").fill(pesos);
  await field(page, "Motivo").fill(reason);
  await press(page, "Guardar movimiento");
  await expect(heading(page, "Caja")).toBeFocused();
}
async function count(page: Page, pesos: string, words: string, minutes: number) {
  // Later than the one before: the moment orders the counts of one day.
  await page.clock.setFixedTime(new Date(NOW.getTime() + minutes * 60_000));
  await press(page, "Contar la caja");
  await expect(heading(page, "Contar la caja")).toBeFocused();
  await field(page, "Efectivo contado en pesos").fill(pesos);
  await press(page, "Guardar conteo");
  await expect(heading(page, "Caja")).toBeFocused();
  await expect(page.getByRole("region", { name: "Último conteo" })).toContainText(words);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await start(page);
  await createAccess(page);
});

test("the drawer: money in and out, saved once, and counting it", async ({ page }) => {
  test.slow();
  const problems = await watch(page);
  await page.reload();
  await unlock(page);
  await toDrawer(page);
  await expect(page).toHaveURL(/#dinero\/caja$/);
  await expect(view(page, "Caja")).toHaveAttribute("aria-current", "page");
  await expect(expected(page)).toHaveText("$0.00");
  await expect(page.getByText("Todavía no hay movimientos ni conteos.")).toBeVisible();
  await expect(page.getByText("Todavía no has contado la caja.")).toBeVisible();

  // Four views in 320px, none cut.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 640 });
  for (const name of ["Gastos", "Gastos fijos", "Caja", "Cierres"]) {
    expect(await view(page, name).evaluate((b) => b.scrollWidth - b.clientWidth), name).toBeLessThanOrEqual(0);
    const at = (await view(page, name).boundingBox())!;
    expect(at.x + at.width, name).toBeLessThanOrEqual(320);
  }
  await page.setViewportSize(size);

  // Each problem at its field; nothing stored.
  await press(page, "Meter o sacar dinero");
  await expect(page).toHaveURL(/#dinero\/caja\/movimiento$/);
  await expect(page.getByText("Las ventas y los gastos ya se cuentan solos")).toBeVisible();
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await press(page, "Guardar movimiento");
  await expect(page.getByText("Elige si metes o sacas dinero")).toBeVisible();
  await expect(field(page, "Cantidad en pesos")).toHaveAccessibleDescription("Escribe una cantidad válida");
  await expect(field(page, "Motivo")).toHaveAccessibleDescription("Escribe el motivo");
  await shot(page, "1-movement-errors");
  await page.getByRole("radio", { name: "Meter dinero" }).check();
  await field(page, "Cantidad en pesos").fill("0");
  await field(page, "Motivo").fill("   ");
  await page.getByLabel("Fecha", { exact: true }).fill("2026-12-24");
  await press(page, "Guardar movimiento");
  await expect(field(page, "Cantidad en pesos")).toHaveAccessibleDescription("La cantidad no puede ser cero");
  await expect(page.getByLabel("Fecha", { exact: true })).toHaveAccessibleDescription("La fecha no puede ser futura");
  await expect(field(page, "Motivo")).toHaveAccessibleDescription("Escribe el motivo");
  expect(await movements(page)).toEqual([]);

  // Leaving asks first.
  await page.goBack();
  await expect(leaving(page)).toBeVisible();
  await press(page, "Seguir editando");

  // A double tap stores one, and back does not return to the form.
  await page.getByLabel("Fecha", { exact: true }).fill("2026-12-23");
  await field(page, "Cantidad en pesos").fill("1,000");
  await field(page, "Motivo").fill("Fondo ficticio");
  await fits(page, "movement");
  await page.getByRole("button", { name: "Guardar movimiento" }).dblclick();
  await expect(heading(page, "Caja")).toBeFocused();
  await expect(expected(page)).toHaveText("$1,000.00");
  expect(await movements(page)).toEqual([["2026-12-23", 100000, "Fondo ficticio"]]);
  await page.goBack();
  await expect(page).not.toHaveURL(/movimiento/);
  await page.goForward();
  await movement(page, "Sacar", "300", "Cambio ficticio");
  await expect(expected(page)).toHaveText("$700.00");
  await expect(history(page)).toHaveText([/Salió: Cambio ficticio.*-\$300\.00/, /Entró: Fondo ficticio.*\+\$1,000\.00/]);

  // Counting: the expected amount is neither shown nor suggested.
  await earlierCount(page);
  await press(page, "Contar la caja");
  await expect(page).toHaveURL(/#dinero\/caja\/conteo$/);
  await expect(field(page, "Efectivo contado en pesos")).toHaveValue("");
  await expect(page.locator("main")).not.toContainText("700");
  await press(page, "Guardar conteo");
  await expect(field(page, "Efectivo contado en pesos")).toHaveAccessibleDescription("Escribe una cantidad válida");
  await field(page, "Efectivo contado en pesos").fill("-1");
  await press(page, "Guardar conteo");
  await expect(field(page, "Efectivo contado en pesos")).toHaveAccessibleDescription("Escribe una cantidad válida");
  await shot(page, "2-count");
  await fits(page, "count");
  await field(page, "Efectivo contado en pesos").fill("750");
  await field(page, "Nota (opcional)").fill("Nota ficticia");
  await page.getByRole("button", { name: "Guardar conteo" }).dblclick();
  const last = page.getByRole("region", { name: "Último conteo" });
  await expect(last).toContainText("23 de diciembre de 2026");
  await expect(amount(last, "Contado")).toHaveText("$750.00");
  await expect(amount(last, "Debía haber")).toHaveText("$700.00");
  await expect(amount(last, "Diferencia")).toHaveText("Sobran $50.00");
  await expect(headline(page)).toHaveText("Contaste hoy$750.00Sobran $50.00");
  expect(await counts(page)).toEqual([[0, 0, ""], [75000, 70000, "Nota ficticia"]]);

  await count(page, "650", "Faltan $50.00", 1);
  await count(page, "700", "Cuadra", 2);
  await count(page, "0", "Faltan $700.00", 3);
  expect(await counts(page)).toHaveLength(5);
  await expect(history(page)).toHaveCount(7);
  await expect(history(page).first()).toContainText("Faltan $700.00");
  // Append-only: nothing to edit or delete.
  await expect(history(page).getByRole("button")).toHaveCount(0);
  await expect(page.getByText("no se edita ni se borra")).toBeVisible();
  await shot(page, "3-drawer");
  await whole(page, "3-drawer");
  await fits(page, "drawer");
  expect(problems).toEqual([]);
});

test("the first count is the starting point, and what is recorded after counting is warned of", async ({ page }) => {
  test.slow();
  await toDrawer(page);
  await press(page, "Contar la caja");
  await field(page, "Efectivo contado en pesos").fill("1000");
  await press(page, "Guardar conteo");
  await expect(page.getByText("Conteo guardado. Punto de partida")).toBeVisible();
  await expect(headline(page)).toHaveText("Contaste hoy$1,000.00Punto de partida");
  // A second one the same day has no earlier day either.
  await count(page, "900", "Punto de partida", 1);
  const last = page.getByRole("region", { name: "Último conteo" });
  await expect(amount(last, "Diferencia")).toHaveText("Punto de partida");
  await expect(last.locator(".alert")).toHaveCount(0);
  await expect(history(page)).toHaveText([/Conteo: Punto de partida.*\$900\.00/, /Conteo: Punto de partida.*\$1,000\.00/]);
  await expect(page.locator("main")).not.toContainText("Debía haber");
  await expect(page.locator("main")).not.toContainText("Sobran");
  await shot(page, "8-starting");

  await movement(page, "Meter", "500", "Fondo ficticio");
  await expect(expected(page)).toHaveText("$900.00");
  await expect(headline(page).getByRole("alert")).toHaveText(
    "Después de contar se registraron $500.00 más en efectivo. Si ese dinero entró después, vuelve a contar: mañana se parte de $900.00.");
  await shot(page, "9-after-count");
  await fits(page, "after-count");
  await movement(page, "Sacar", "800", "Cambio ficticio");
  await expect(headline(page).getByRole("alert")).toContainText("$300.00 menos en efectivo. Si ese dinero salió después");
  expect(await counts(page)).toEqual([[100000, 0, ""], [90000, 0, ""]]);

  // The next day starts from the last count.
  await page.clock.setFixedTime(new Date("2026-12-24T18:00:00.000Z"));
  await view(page, "Gastos").click();
  await view(page, "Caja").click();
  await expect(headline(page)).toHaveText(
    "Debe haber en la caja$900.00Después de contar se registraron $300.00 menos en efectivo con fecha del 23 de diciembre de 2026 o anterior. No están incluidos en lo que debe haber: vuelve a contar la caja.");
  await shot(page, "10-after-earlier-count");
  await fits(page, "after-earlier-count");
});

test("a form open while data changes, unreadable records and retrying a failed read", async ({ page }) => {
  await write(page, paidExpense(500, "2026-12-23"));
  await toDrawer(page);
  await expect(headline(page)).toContainText("Sale menos de cero");
  await write(page, "UPDATE expense SET data = json_set(data, '$.voided', json('true'))");
  await earlierCount(page);
  await press(page, "Contar la caja");
  await field(page, "Efectivo contado en pesos").fill("80");
  // What a merge from another device would leave.
  await write(page, paidExpense(2000, "2026-12-23"));
  await press(page, "Guardar conteo");
  await expect(page.getByRole("region", { name: "Último conteo" })).toContainText("Sobran $100.00");
  expect(await counts(page)).toEqual([[0, 0, ""], [8000, -2000, ""]]);

  await write(page, "INSERT INTO expense VALUES ('damaged', '{}')");
  await view(page, "Cierres").click();
  await expect(page.getByRole("alert")).toContainText("No se pudo leer: 1 gasto. No se borró nada");
  await view(page, "Caja").click();
  await expect(page.getByRole("alert")).toContainText("Hay un registro que no se puede leer");
  await expect(page.getByRole("alert")).toContainText("puede estar incompleto");
  await shot(page, "4-unreadable");

  await view(page, "Gastos").click();
  await write(page, "ALTER TABLE cash_movement RENAME TO moved_away");
  await view(page, "Caja").click();
  await expect(page.getByRole("alert")).toHaveText("No se pudo leer la caja.");
  await shot(page, "5-failed");
  await write(page, "ALTER TABLE moved_away RENAME TO cash_movement");
  await press(page, "Reintentar");
  await expect(expected(page)).toHaveText("$80.00");

  await view(page, "Gastos").click();
  await write(page, "ALTER TABLE fixed_expense RENAME TO moved_away");
  await view(page, "Cierres").click();
  await expect(page.getByRole("alert")).toHaveText("No se pudo calcular el cierre.");
  await write(page, "ALTER TABLE moved_away RENAME TO fixed_expense");
  await press(page, "Reintentar");
  await expect(block(page, "Caja")).toBeVisible();
});

test("closings: cash and result apart, week and month, and the period in the address", async ({ page }) => {
  test.slow();
  const problems = await watch(page);
  const product = (id: string, description: string, cost: number | null, price: number) => write(page, `INSERT INTO product VALUES ('${id}',
    '{"sku":"${description}","category":"","description":"${description}","model":"","cost":${cost},"price":${price},"minimum":0,"active":true}')`);
  await product(FRAME, "Armazón Ficticio", 15000, 50000);
  await product(CASE, "Estuche Ficticio", null, 10000);
  await write(page, `INSERT INTO stock_movement VALUES ('m1', '${FRAME}', 5, 'Inicial', '2026-01-02', NULL, ''), ('m2', '${CASE}', 2, 'Inicial', '2026-01-02', NULL, '')`);
  // Rent of $3,100 a month: $100 each day of December.
  await write(page, `INSERT INTO fixed_expense VALUES ('${crypto.randomUUID()}', '{"category":"","description":"Renta ficticia","amount":310000,"firstDay":"2026-01-01","lastDay":""}')`);
  await write(page, paidExpense(20000, "2026-12-22"));
  await write(page, paidExpense(5000, "2026-12-10"));
  await page.reload();
  await unlock(page);

  // A card fee of 2.5% and a sale of $600 paid with it: $15 of fee.
  await press(page, "Configuración");
  await field(page, "Tarjeta de débito (%)").fill("2.5");
  await press(page, "Guardar comisiones");
  await expect(page.getByText("Comisiones guardadas")).toBeVisible();
  await page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name: "Ventas" }).click();
  await press(page, "Nueva venta");
  for (const name of ["Armazón Ficticio", "Estuche Ficticio"]) {
    await page.getByRole("searchbox", { name: "Buscar en el inventario" }).fill(name);
    await page.getByRole("list", { name: "Productos encontrados" }).getByRole("button", { name }).click();
  }
  await press(page, "Paga todo");
  await page.getByRole("combobox", { name: "Forma de pago" }).click();
  await page.getByRole("option", { name: "Tarjeta de débito" }).click();
  await press(page, "Guardar venta");
  await expect(page.getByRole("heading", { level: 1, name: /^Venta \d{6}-/ })).toBeVisible();

  await page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name: "Dinero" }).click();
  await view(page, "Cierres").click();
  await expect(heading(page, "Cierres")).toBeFocused();
  await expect(page).toHaveURL(/#dinero\/cierres$/);
  await expect(period(page)).toHaveText("Del 21 al 27 de diciembre de 2026");
  await expect(page.getByText("Esta semana aún no termina")).toBeVisible();
  await expect(next(page)).toBeDisabled();

  // Cash: 600 - 15 of fee - 200 of the expense. Only the two methods used, then all of them.
  const cash = block(page, "Caja");
  await expect(cash.locator("h4")).toHaveText(["Efectivo", "Tarjeta de débito", "Todas las formas de pago"]);
  await expect(amount(cash, "Cobrado")).toHaveText(["$0.00", "+$600.00", "+$600.00"]);
  await expect(amount(cash, "Reembolsado")).toHaveText(Array(3).fill("$0.00"));
  await expect(amount(cash, "Comisiones")).toHaveText(["$0.00", "-$15.00", "-$15.00"]);
  await expect(amount(cash, "Gastos pagados")).toHaveText(["-$200.00", "$0.00", "-$200.00"]);
  await expect(amount(cash, "Neto")).toHaveText(["-$200.00", "$585.00", "$385.00"]);
  await expect(net(page)).toContainText("Neto de caja $385.00");

  // Result: 600 - 150 of cost - 15 - 200 - 3 days of rent.
  const result = block(page, "Resultado");
  await expect(result.locator("dl > div")).toHaveText([
    "Ventas+$600.00", "Devoluciones$0.00", "Cancelaciones$0.00", "Costo de productos vendidos-$150.00", "Costo recuperado por productos devueltos$0.00",
    "Laboratorio$0.00", "Comisiones-$15.00", "Gastos-$200.00", "Gastos fijos, la parte de estos días-$300.00",
  ]);
  await expect(profit(page)).toContainText("Pérdida -$65.00");
  await expect(totals(page).getByRole("alert")).toContainText("1 concepto vendido no tiene costo guardado");
  await shot(page, "6-week");
  await whole(page, "6-week");
  await fits(page, "week");

  await press(page, "‹ Anterior");
  await expect(page).toHaveURL(/#dinero\/cierres\/semana\/2026-12-14$/);
  await expect(period(page)).toHaveText("Del 14 al 20 de diciembre de 2026");
  await expect(page.getByText("aún no termina")).toHaveCount(0);
  await expect(profit(page)).toContainText("Pérdida -$700.00");
  await expect(net(page)).toContainText("Neto de caja $0.00");
  // No activity: one sentence and the totals.
  await expect(cash.getByText("No hubo cobros ni gastos pagados en este periodo.")).toBeVisible();
  await expect(cash.locator("h4")).toHaveText(["Todas las formas de pago"]);
  await press(page, "‹ Anterior");
  await expect(net(page)).toContainText("-$50.00");
  await expect(net(page)).toContainText("Salió más dinero del que entró");
  await expect(profit(page)).toContainText("Pérdida -$750.00");
  // A single method: its lines are not repeated.
  await expect(cash.getByText("Todo fue con una sola forma de pago: Efectivo.")).toBeVisible();
  await expect(cash.locator("h4")).toHaveText(["Todas las formas de pago"]);

  // Reload and Back keep the period.
  await page.reload();
  await unlock(page);
  await expect(period(page)).toHaveText("Del 7 al 13 de diciembre de 2026");
  await page.goBack();
  await expect(period(page)).toHaveText("Del 14 al 20 de diciembre de 2026");
  await next(page).click();
  await expect(period(page)).toHaveText("Del 21 al 27 de diciembre de 2026");
  await expect(next(page)).toBeDisabled();

  await press(page, "Mes");
  await expect(page).toHaveURL(/#dinero\/cierres\/mes\/2026-12$/);
  await expect(period(page)).toHaveText("Diciembre de 2026");
  await expect(page.getByText("Este mes aún no termina")).toBeVisible();
  await expect(next(page)).toBeDisabled();
  await expect(net(page)).toContainText("Neto de caja $335.00");
  await expect(amount(result, "Gastos")).toHaveText("-$250.00");
  await expect(amount(result, "Gastos fijos, la parte de estos días")).toHaveText("-$2,300.00");
  await expect(profit(page)).toContainText("Pérdida -$2,115.00");
  await shot(page, "7-month");
  await press(page, "‹ Anterior");
  await expect(period(page)).toHaveText("Noviembre de 2026");
  await expect(profit(page)).toContainText("Pérdida -$3,100.00");
  await press(page, "Semana");
  await expect(period(page)).toHaveText("Del 30 de noviembre al 6 de diciembre de 2026");

  // No period that has not started, and no impossible date.
  await page.goto("/#dinero/cierres/mes/2027-03");
  await expect(period(page)).toHaveText("Diciembre de 2026");
  await expect(page).toHaveURL(/#dinero\/cierres\/mes\/2026-12$/);
  await page.goto("/#dinero/cierres/semana/2026-02-30");
  await expect(period(page)).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" })).toBeVisible();
  expect(problems).toEqual([]);
});
