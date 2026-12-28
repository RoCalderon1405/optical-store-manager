/** An app left open over midnight, under the production headers. Fictional data only. */
import { expect, test, type Page } from "@playwright/test";
import { createAccess, field, heading, press, start, unlock, write } from "./helpers";

/** 23:50 of Wednesday December 23 in Mexico City. */
const NIGHT = new Date("2026-12-24T05:50:00.000Z");
const uuid = () => crypto.randomUUID();
const SALE = uuid();

const section = (page: Page, name: string) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name, exact: true });
const view = (page: Page, name: string) => page.getByRole("navigation", { name: "Dinero" }).getByRole("button", { name, exact: true });
const money = (page: Page) => page.getByRole("region", { name: "Caja" });
const figure = (page: Page, label: string) => money(page).locator("li", { hasText: label }).locator("b");

/** The clock runs and is moved by hand. $500 of an $800 sale paid in cash on the 23rd; the rest was due that day. */
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: NIGHT });
  await start(page);
  await createAccess(page);
  await write(page, `INSERT INTO sale VALUES ('${SALE}', NULL, '2026-12-23',
    '{"lines":[{"productId":null,"description":"Mica ficticia","quantity":1,"unitPrice":80000,"unitCost":1000}],"discount":0,"note":"","warrantyOf":null}')`);
  await write(page, `INSERT INTO sale_progress VALUES ('${SALE}', '${JSON.stringify({
    status: "Solicitado", laboratory: "", laboratoryCost: null, lens: "", treatments: "", promisedDate: "", dueDates: [{ date: "2026-12-23", cents: 80000 }], duePaid: 0, note: "", cancelled: null,
  })}')`);
  await write(page, `INSERT INTO payment (id, patient_id, cents, date, sale_id, method, fee) VALUES ('${uuid()}', NULL, 50000, '2026-12-23', '${SALE}', 'Efectivo', 0)`);
  await page.reload();
  await unlock(page);
});

test("Inicio passes to the new day without touching what is being typed or the scroll", async ({ page }) => {
  await page.getByRole("link", { name: /, inicio$/ }).click();
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 });
  await expect(figure(page, "Cobrado hoy")).toHaveText("$500.00");
  await expect(figure(page, "Vencido")).toHaveText("$0.00");
  const search = page.getByRole("searchbox", { name: "Buscar por nombre o teléfono" });
  await search.fill("Zutana");
  // Inside the figures: it is lost if they are taken off the page while they are read again.
  const owed = money(page).getByRole("link", { name: /Por cobrar/ });
  await owed.focus();
  await page.evaluate(() => window.scrollTo(0, 120));
  const at = await page.evaluate(() => window.scrollY);
  expect(at).toBeGreaterThan(0);
  await page.clock.fastForward("15:00");
  await expect(figure(page, "Cobrado hoy")).toHaveText("$0.00");
  await expect(figure(page, "Vencido")).toHaveText("$300.00");
  await expect(search).toHaveValue("Zutana");
  await expect(owed).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(at);
});

test("Caja, Cierres and the overdue sales pass to the new day", async ({ page }) => {
  await section(page, "Dinero").click();
  await view(page, "Caja").click();
  await press(page, "Contar la caja");
  await field(page, "Efectivo contado en pesos").fill("500");
  await press(page, "Guardar conteo");
  const drawer = page.getByRole("region", { name: "Efectivo en la caja" });
  await expect(drawer).toContainText("Contaste hoy");
  // Back to the page, without waiting for the timer.
  await page.clock.setSystemTime(new Date("2026-12-24T06:10:00.000Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(drawer).toContainText("Debe haber en la caja");

  await page.clock.setSystemTime(new Date("2026-12-28T05:50:00.000Z"));
  await view(page, "Cierres").click();
  await expect(heading(page, "Cierres")).toBeFocused();
  const period = page.locator(".closings-period");
  await expect(period).toHaveText("Del 21 al 27 de diciembre de 2026");
  const previous = page.getByRole("button", { name: "‹ Anterior" });
  await previous.focus();
  await page.clock.fastForward("15:00");
  await expect(period).toHaveText("Del 28 de diciembre de 2026 al 3 de enero de 2027");
  await expect(previous).toBeFocused();

  await page.clock.setSystemTime(new Date("2026-12-24T05:50:00.000Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.goto("/#ventas/vencidas");
  await page.reload();
  await unlock(page);
  await expect(page.getByRole("searchbox", { name: "Buscar ventas" })).toBeVisible();
  await expect(page.locator(`a[href="#venta/${SALE}"]`)).toHaveCount(0);
  await page.clock.fastForward("15:00");
  await expect(page.locator(`a[href="#venta/${SALE}"]`)).toHaveCount(1);
});

test("the agenda of today and the appointments of Inicio pass to the new day", async ({ page }) => {
  await write(page, `INSERT INTO appointment VALUES ('${uuid()}', '${JSON.stringify({
    patientId: "p", date: "2026-12-24", start: "10:00", minutes: 30, reason: "", status: "Programada", invite: false,
  })}')`);
  await section(page, "Agenda").click();
  await expect(page.getByText("No hay citas este día.")).toBeVisible();
  await page.clock.fastForward("15:00");
  await expect(page.locator(".agenda-period")).toHaveText("Hoy: jueves, 24 de diciembre de 2026");
  await expect(page.locator(".agenda-rows li")).toHaveCount(1);
  await page.clock.setSystemTime(NIGHT);
  await page.getByRole("link", { name: /, inicio$/ }).click();
  const today = page.getByRole("region", { name: "Citas de hoy" });
  await expect(today).toContainText("No hay citas hoy");
  await page.clock.fastForward("15:00");
  await expect(today.locator("li")).toHaveCount(1);
});

