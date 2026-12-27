/** Inicio, under the production headers. Fictional data only. */
import { expect, test, type Page } from "@playwright/test";
import { createAccess, field, heading, noSidewaysScroll, press, screenshots, start, toBackup, unlock, watch, wide, write } from "./helpers";

/** A Wednesday: the week is December 21 to 27. Fixed, so the figures below are worked out by hand. */
const NOW = new Date("2026-12-23T18:00:00.000Z");
const HOME = "¿Quién está enfrente?";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const section = (page: Page, name: string) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name, exact: true });
const brand = (page: Page) => page.getByRole("link", { name: /, inicio$/ });
const jobs = (page: Page) => page.getByRole("region", { name: "Por entregar" });
const money = (page: Page) => page.getByRole("region", { name: "Caja" });
const stock = (page: Page) => page.getByRole("region", { name: "Stock bajo" });
const figure = (page: Page, label: string) => money(page).locator("li", { hasText: label }).locator("b");
const atHome = async (page: Page) => {
  await expect(heading(page, HOME)).toBeFocused();
  await expect(page).not.toHaveURL(/#/);
  await expect(brand(page)).toHaveAttribute("aria-current", "page");
};

/** A sale of one line, written as a merge would leave it. */
async function sale(page: Page, n: number, patient: number | null, date: string, price: number, progress: Record<string, unknown> = {}) {
  await write(page, `INSERT INTO sale VALUES ('${id(n)}', ${patient === null ? "NULL" : `'${id(patient)}'`}, '${date}',
    '{"lines":[{"productId":null,"description":"Mica ficticia","quantity":1,"unitPrice":${price},"unitCost":1000}],"discount":0,"note":"","warrantyOf":null}')`);
  await write(page, `INSERT INTO sale_progress VALUES ('${id(n)}', '${JSON.stringify({
    status: "Solicitado", laboratory: "", laboratoryCost: null, lens: "", treatments: "", promisedDate: "", dueDates: [], duePaid: 0, note: "", cancelled: null, ...progress,
  })}')`);
}
const payment = (page: Page, n: number, saleId: number, cents: number, date: string) =>
  write(page, `INSERT INTO payment (id, patient_id, cents, date, sale_id, method, fee) VALUES ('${id(n)}', NULL, ${cents}, '${date}', '${id(saleId)}', 'Efectivo', 0)`);

async function seed(page: Page) {
  await write(page, `INSERT INTO patient (id, name, phone) VALUES ('${id(1)}', 'Ana Ficticia', '4495550101'), ('${id(2)}', 'Beto Ficticio', '4495550102')`);
  // $800, promised for the 20th; $300 of it were due on the 15th. $50 paid on Monday: $250 overdue, $750 owed.
  await sale(page, 101, 1, "2026-12-10", 80000, { promisedDate: "2026-12-20", dueDates: [{ date: "2026-12-15", cents: 30000 }] });
  await payment(page, 201, 101, 5000, "2026-12-21");
  // $500 today, paid whole; promised today.
  await sale(page, 102, 2, "2026-12-23", 50000, { promisedDate: "2026-12-23", status: "Listo" });
  await payment(page, 202, 102, 50000, "2026-12-23");
  // Seven more to deliver, $10 each, unpaid: the last one has no date.
  for (const [i, day] of ["24", "26", "28", "29", "30", "31"].entries()) await sale(page, 103 + i, null, "2026-12-11", 1000, { promisedDate: `2026-12-${day}` });
  await sale(page, 109, null, "2026-12-11", 1000);
  // Neither delivered nor cancelled ones are to deliver.
  await sale(page, 110, 1, "2026-12-01", 20000, { status: "Entregado" });
  await payment(page, 203, 110, 20000, "2026-12-01");
  await sale(page, 111, 1, "2026-12-22", 40000, { cancelled: { date: "2026-12-22", restock: [] } });
  await write(page, `INSERT INTO product VALUES ('${id(301)}', '{"sku":"AR-01","category":"","description":"Armazón Ficticio","model":"","cost":1000,"price":50000,"minimum":3,"active":true}'),
    ('${id(302)}', '{"sku":"ES-01","category":"","description":"Estuche Ficticio","model":"","cost":100,"price":1000,"minimum":2,"active":true}')`);
  await write(page, `INSERT INTO stock_movement VALUES ('m1', '${id(301)}', 1, 'Inicial', '2026-01-02', NULL, ''), ('m2', '${id(302)}', 9, 'Inicial', '2026-01-02', NULL, '')`);
  await write(page, `INSERT INTO expense VALUES ('${id(401)}', '{"date":"2026-12-22","category":"","description":"Gasto ficticio","supplier":"","amount":200000,"method":"Efectivo","paidDate":"2026-12-22","affectsResult":true,"fixedId":null,"voided":false}')`);
}
const reopen = async (page: Page) => {
  await page.reload();
  await unlock(page);
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await start(page);
  await createAccess(page);
  await brand(page).click();
  await atHome(page);
});

test("a new store: short sentences instead of zeros, the quick actions and the search", async ({ page }) => {
  const problems = await watch(page);
  await reopen(page);
  await atHome(page);
  await expect(jobs(page)).toContainText("cuando registres una venta");
  await expect(money(page)).toContainText("Cuando vendas o anotes un gasto");
  await expect(money(page)).not.toContainText("$");
  await expect(stock(page)).toContainText("Registra tus productos en Inventario");
  await expect(page.getByRole("link", { name: "Todavía no hay un respaldo de este dispositivo." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Configura tu óptica" })).toBeVisible();
  await screenshots(page, "dashboard-empty");
  await noSidewaysScroll(page, "dashboard-empty");

  await press(page, "Nueva venta");
  await expect(page).toHaveURL(/#venta-nueva$/);
  await page.goBack();
  await atHome(page);
  await press(page, "Nuevo paciente");
  await expect(heading(page, "Nuevo paciente")).toBeFocused();
  // Cancelling returns to where it was.
  await press(page, "Cancelar");
  await atHome(page);
  await page.getByRole("link", { name: /respaldo de este dispositivo/ }).click();
  await expect(heading(page, "Respaldo")).toBeFocused();
  await press(page, "‹ Volver");
  await atHome(page);

  // What was typed reaches Pacientes, never the address, and only once.
  await page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" }).fill("Zoe Ficticia");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#pacientes$/);
  await expect(page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" })).toHaveValue("Zoe Ficticia");
  await expect(section(page, "Pacientes")).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await atHome(page);
  await section(page, "Pacientes").click();
  await expect(page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" })).toHaveValue("");

  await page.goto("/#nada");
  await atHome(page);
  expect(problems).toEqual([]);
});

test("figures worked out by hand; each one leads to its place and Back returns", async ({ page }) => {
  test.slow();
  const problems = await watch(page);
  await seed(page);
  await reopen(page);
  await atHome(page);

  await expect(jobs(page).locator("li b")).toHaveText(["Atrasado", "Hoy", "24 dic", "26 dic", "28 dic", "29 dic"]);
  await expect(jobs(page).locator("li").first()).toContainText("Ana FicticiaSolicitado");
  await expect(jobs(page).locator("li").nth(1)).toContainText("Beto FicticioListo");
  await expect(jobs(page).getByRole("link", { name: "Ver todos (9)" })).toBeVisible();
  await expect(figure(page, "Cobrado hoy")).toHaveText("$500.00");
  await expect(figure(page, "En la semana")).toHaveText("$550.00");
  await expect(figure(page, "Por cobrar")).toHaveText("$820.00");
  await expect(figure(page, "Vencido")).toHaveText("$250.00");
  // Sales 800+500+70+200+400, less 400 cancelled, less 11 costs of $10 (also the cancelled one: nothing goes back) and 2,000 of expense.
  await expect(figure(page, "Resultado de diciembre")).toHaveText("-$540.00");
  await expect(money(page).getByRole("link", { name: /Resultado de diciembre/ })).toContainText("Pérdida");
  await expect(stock(page).locator("li")).toHaveText(["Armazón Ficticio Quedan 1mínimo 3"]);
  await screenshots(page, "dashboard-data");
  await page.screenshot({ path: `test-results/capturas/dashboard-data-full-${test.info().project.name}.png`, fullPage: true });
  await noSidewaysScroll(page, "dashboard-data");

  const goes = async (link: ReturnType<typeof page.locator>, url: RegExp, check: () => Promise<unknown>) => {
    await link.click();
    await expect(page).toHaveURL(url);
    await check();
    await page.goBack();
    await atHome(page);
  };
  await goes(jobs(page).getByRole("link", { name: /Ana Ficticia/ }), new RegExp(`#venta/${id(101)}$`), () => expect(page.getByRole("heading", { level: 1, name: /^Venta / })).toBeVisible());
  const filtered = (name: RegExp, rows: number) => async () => {
    await expect(page.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".sale-rows li")).toHaveCount(rows);
  };
  await goes(jobs(page).getByRole("link", { name: "Ver todos (9)" }), /#ventas\/por-entregar$/, filtered(/^Por entregar 9$/, 9));
  await goes(money(page).getByRole("link", { name: /Por cobrar/ }), /#ventas\/con-adeudo$/, filtered(/^Con adeudo/, 8));
  await goes(money(page).getByRole("link", { name: /Vencido/ }), /#ventas\/vencidas$/, filtered(/^Vencidas/, 1));
  await goes(money(page).getByRole("link", { name: /Cobrado hoy/ }), /#dinero\/cierres$/, () => expect(page.locator(".closings-period")).toHaveText("Del 21 al 27 de diciembre de 2026"));
  await goes(money(page).getByRole("link", { name: /Resultado/ }), /#dinero\/cierres\/mes\/2026-12$/, () => expect(page.locator(".closings-figure").last()).toContainText("-$540.00"));
  await goes(stock(page).getByRole("link", { name: /Armazón/ }), new RegExp(`#producto/${id(301)}$`), () => expect(heading(page, "Armazón Ficticio")).toBeVisible());
  await goes(stock(page).getByRole("link", { name: "Ver en Inventario (1)" }), /#inventario\/bajos$/, async () => {
    await expect(page.getByRole("button", { name: "Existencia baja 1" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".products li")).toHaveCount(1);
  });

  // The filter is the address: turning it off and on moves with it, and a sale returns to it.
  await money(page).getByRole("link", { name: /Vencido/ }).click();
  await page.getByRole("button", { name: /^Vencidas/ }).click();
  await expect(page).toHaveURL(/#ventas$/);
  await expect(page.locator(".sale-rows li")).toHaveCount(11);
  await page.getByRole("button", { name: /^Con adeudo/ }).click();
  await expect(page).toHaveURL(/#ventas\/con-adeudo$/);
  await page.locator(".sale-rows a").first().click();
  await expect(page).toHaveURL(/#venta\//);
  if (!wide(page)) await press(page, "‹ Volver");
  else await page.goBack();
  await expect(page).toHaveURL(/#ventas\/con-adeudo$/);
  await expect(page.locator(".sale-rows li")).toHaveCount(8);
  await page.goBack();
  await atHome(page);

  // Configuración returns to where it was.
  await press(page, "Configuración");
  await press(page, "‹ Volver");
  await atHome(page);
  await toBackup(page);
  await press(page, "‹ Volver");
  await press(page, "‹ Volver");
  await atHome(page);

  await section(page, "Ventas").click();
  await brand(page).click();
  await atHome(page);
  expect(problems).toEqual([]);
});

test("a failed read with Reintentar, unreadable records and what changed while away", async ({ page }) => {
  await write(page, "ALTER TABLE fixed_expense RENAME TO moved_away");
  await section(page, "Pacientes").click();
  await brand(page).click();
  await expect(page.getByRole("alert")).toHaveText("No se pudo leer el resumen.");
  // The actions do not depend on the read.
  await expect(page.getByRole("button", { name: "Nueva venta" })).toBeVisible();
  await screenshots(page, "dashboard-failed");
  await write(page, "ALTER TABLE moved_away RENAME TO fixed_expense");
  await press(page, "Reintentar");
  await expect(money(page)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);

  await write(page, "INSERT INTO expense VALUES ('damaged', '{}')");
  await section(page, "Pacientes").click();
  await brand(page).click();
  await expect(page.getByRole("alert")).toContainText("las cifras de esta pantalla pueden estar incompletas");
  await screenshots(page, "dashboard-unreadable");

  await press(page, "Nuevo paciente");
  await field(page, "Nombre completo").fill("Zoe Ficticia");
  await page.goBack();
  await expect(page.getByRole("dialog", { name: "¿Salir sin guardar?" })).toBeVisible();
  await press(page, "Salir sin guardar");
  await atHome(page);
});
