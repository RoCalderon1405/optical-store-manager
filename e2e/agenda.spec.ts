/** Agenda, under the production headers. Fictional data only. */
import { expect, test, type Page } from "@playwright/test";
import { createAccess, field, heading, noSidewaysScroll, press, register, screenshots, start, toList, toPatients, unlock, watch, wide, write } from "./helpers";

/** Wednesday December 23 at noon in Mexico City: the week is 21 to 27. */
const NOW = new Date("2026-12-23T18:00:00.000Z");
const ANA = "Ana Ficticia";
const BETO = "Beto Ficticio Hernández De La Torre";
const HOME = "¿Quién está enfrente?";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const toAgenda = (page: Page) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name: "Agenda", exact: true }).click();
const row = (page: Page, text: string) => page.locator(".agenda-rows li", { hasText: text });
const period = (page: Page) => page.locator(".agenda-period");
const dialog = (page: Page) => page.locator(".ui-dialog");
const choose = async (page: Page, name: string) => {
  await page.getByRole("searchbox", { name: "Buscar paciente" }).fill(name);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
};
const duration = async (page: Page, minutes: number) => {
  await page.getByRole("combobox", { name: "Duración" }).click();
  await page.getByRole("option", { name: `${minutes} minutos`, exact: true }).click();
};
/** From the agenda: fills the form and saves. */
async function book(page: Page, name: string, start: string, more: { date?: string; reason?: string } = {}) {
  await press(page, "Nueva cita");
  await expect(heading(page, "Nueva cita")).toBeFocused();
  await choose(page, name);
  if (more.date) await page.getByLabel("Fecha", { exact: true }).fill(more.date);
  await page.getByLabel("Hora de inicio").fill(start);
  if (more.reason) await field(page, "Motivo (opcional)").fill(more.reason);
  await press(page, "Guardar cita");
}
const insert = (page: Page, n: number, patient: string, data: Record<string, unknown>) =>
  write(page, `INSERT INTO appointment VALUES ('${id(n)}', '${JSON.stringify({ patientId: patient, date: "2026-12-23", start: "10:00", minutes: 30, reason: "", status: "Programada", invite: false, ...data })}')`);
const patients = async (page: Page) =>
  write(page, `INSERT INTO patient (id, name, phone) VALUES ('${id(1)}', '${ANA}', '4495550101'), ('${id(2)}', '${BETO}', '4495550102')`);
const reopen = async (page: Page) => {
  await page.reload();
  await unlock(page);
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await start(page);
  await createAccess(page);
});

test("book from empty, refuse a taken time, move to another day and cancel to free the time", async ({ page }) => {
  test.slow();
  const problems = await watch(page);
  await reopen(page);
  await toPatients(page);
  await register(page, ANA, "4495550101");
  await toList(page);
  await register(page, BETO, "4495550102");

  await toAgenda(page);
  await expect(page).toHaveURL(/#agenda$/);
  await expect(heading(page, "Agenda")).toBeFocused();
  await expect(period(page)).toHaveText("Hoy: miércoles, 23 de diciembre de 2026");
  await expect(page.getByText("No hay citas este día.")).toBeVisible();
  await screenshots(page, "agenda-1-empty");

  // What is missing, at its field.
  await press(page, "Agendar una cita");
  await expect(page).toHaveURL(/#cita-nueva$/);
  await expect(page.getByLabel("Fecha", { exact: true })).toHaveValue("2026-12-23");
  await press(page, "Guardar cita");
  await expect(page.getByText("Elige al paciente")).toBeVisible();
  await expect(page.getByText("Escribe la hora de inicio")).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Buscar paciente" })).toBeFocused();
  await choose(page, ANA);
  await page.getByLabel("Fecha", { exact: true }).fill("2026-12-22");
  await expect(page.getByText("Esa fecha ya pasó.")).toBeVisible();
  await page.getByLabel("Fecha", { exact: true }).fill("2026-12-23");
  await page.getByLabel("Hora de inicio").fill("10:00");
  await duration(page, 45);
  await field(page, "Motivo (opcional)").fill("Revisión ficticia");
  await screenshots(page, "agenda-2-form");
  await noSidewaysScroll(page, "agenda-form");
  await press(page, "Guardar cita");
  await expect(heading(page, ANA)).toBeFocused();
  await expect(page).toHaveURL(/#cita\/[0-9a-f-]{36}$/);
  await expect(page.locator(".agenda-when")).toContainText("10:00 a 10:45");

  await press(page, "‹ Volver");
  await expect(row(page, ANA)).toContainText("10:00 a 10:45");
  await expect(row(page, ANA)).toContainText("Revisión ficticia");
  await expect(row(page, ANA)).toContainText("Programada");

  // A taken time is refused, and what was typed stays.
  await book(page, BETO, "10:30", { reason: "Entrega ficticia" });
  await expect(page.getByText("Ese horario se encima con otra cita de 10:00 a 10:45; no se guardó nada.")).toBeVisible();
  await expect(page.getByLabel("Hora de inicio")).toHaveValue("10:30");
  await expect(field(page, "Motivo (opcional)")).toHaveValue("Entrega ficticia");
  await page.getByLabel("Hora de inicio").fill("10:45");
  await press(page, "Guardar cita");
  await expect(heading(page, BETO)).toBeFocused();
  // The patient is a link to their record.
  await page.getByRole("link", { name: "Ver ficha del paciente" }).click();
  await expect(heading(page, BETO)).toBeVisible();
  await page.goBack();

  // Move to another day.
  await press(page, "Editar o mover");
  await expect(heading(page, "Editar cita")).toBeFocused();
  await page.getByLabel("Fecha", { exact: true }).fill("2026-12-28");
  await press(page, "Guardar cambios");
  await expect(page.locator(".agenda-when")).toContainText("Lunes, 28 de diciembre de 2026");
  await page.getByRole("link", { name: "Ver ese día" }).click();
  await expect(page).toHaveURL(/#agenda\/dia\/2026-12-28$/);
  await expect(period(page)).toHaveText("Lunes, 28 de diciembre de 2026");
  await expect(row(page, BETO)).toHaveCount(1);
  await press(page, "Hoy");
  await expect(row(page, BETO)).toHaveCount(0);

  // Cancel asks first; cancelled it stays muted and the time is free again.
  await row(page, ANA).getByRole("link").click();
  await press(page, "Cancelar cita");
  await expect(dialog(page)).toContainText("¿Cancelar la cita?");
  await dialog(page).getByRole("button", { name: "Volver" }).click();
  await expect(page.locator(".agenda-record dd").first()).toHaveText("Programada");
  await press(page, "Cancelar cita");
  await press(page, "Sí, cancelar");
  await expect(page.locator(".agenda-record dd").first()).toHaveText("Cancelada");
  await expect(heading(page, ANA)).toBeFocused();
  await press(page, "‹ Volver");
  await expect(row(page, ANA).getByRole("link")).toHaveClass("agenda-off");
  await book(page, BETO, "10:00");
  await expect(heading(page, BETO)).toBeFocused();

  // The cancelled one cannot take its time back.
  await press(page, "‹ Volver");
  await row(page, ANA).getByRole("link").click();
  await press(page, "Volver a Programada");
  await expect(page.getByRole("alert")).toContainText("Ese horario se encima");
  await expect(page.locator(".agenda-record dd").first()).toHaveText("Cancelada");
  await press(page, "‹ Volver");

  await row(page, BETO).getByRole("link").click();
  await press(page, "Atendida");
  await expect(page.locator(".agenda-record dd").first()).toHaveText("Atendida");
  await press(page, "No asistió");
  await expect(page.locator(".agenda-record dd").first()).toHaveText("No asistió");
  await screenshots(page, "agenda-3-record");
  await noSidewaysScroll(page, "agenda-record");
  await press(page, "Volver a Programada");
  await expect(page.locator(".agenda-record dd").first()).toHaveText("Programada");

  // No name or reason in an address.
  expect(decodeURIComponent(page.url())).not.toContain("Ficti");
  expect(problems).toEqual([]);
});

test("day and week, overlaps, a damaged one and the address after reloading", async ({ page }) => {
  test.slow();
  await patients(page);
  await insert(page, 11, id(1), { reason: "Revisión ficticia", minutes: 45 });
  // What a merge can leave: two at the same time.
  await insert(page, 12, id(2), { start: "10:30", reason: "Entrega ficticia de lentes progresivos" });
  await insert(page, 13, id(2), { start: "12:00", status: "Cancelada" });
  await insert(page, 14, id(1), { start: "17:00", status: "Atendida", date: "2026-12-21" });
  await insert(page, 15, id(2), { start: "09:00", status: "No asistió", date: "2026-12-26" });
  await insert(page, 16, id(1), { start: "16:00", date: "2026-12-26" });
  await toAgenda(page);
  await expect(page.locator(".agenda-rows b:first-child").filter({ hasText: /^\d\d:\d\d$/ })).toHaveText(["10:00", "10:30", "12:00"]);
  await expect(page.getByText("Se encima con otra cita")).toHaveCount(2);
  await expect(row(page, "12:00").getByRole("link")).toHaveClass("agenda-off");
  await screenshots(page, "agenda-4-day");
  await noSidewaysScroll(page, "agenda-day");

  await press(page, "Siguiente ›");
  await expect(page).toHaveURL(/#agenda\/dia\/2026-12-24$/);
  await press(page, "‹ Anterior");
  await expect(page).toHaveURL(/#agenda$/);
  await press(page, "‹ Anterior");
  await expect(page).toHaveURL(/#agenda\/dia\/2026-12-22$/);
  await press(page, "Semana");
  await expect(page).toHaveURL(/#agenda\/semana\/2026-12-22$/);
  await expect(period(page)).toHaveText("Del 21 al 27 de diciembre de 2026");
  await expect(page.locator(".agenda-week section")).toHaveCount(7);
  await expect(page.locator(".agenda-week [data-today]")).toContainText("Hoy");
  await expect(page.locator(".agenda-week [data-today] .agenda-rows li")).toHaveCount(3);
  await expect(page.locator(".agenda-off")).toHaveCount(2);
  await screenshots(page, "agenda-5-week");
  await page.screenshot({ path: `test-results/capturas/agenda-5-week-full-${test.info().project.name}.png`, fullPage: true });
  await noSidewaysScroll(page, "agenda-week");
  await press(page, "Siguiente ›");
  await expect(period(page)).toHaveText("Del 28 de diciembre de 2026 al 3 de enero de 2027");
  await expect(page.locator(".agenda-week .agenda-rows li")).toHaveCount(0);

  await reopen(page);
  await expect(page).toHaveURL(/#agenda\/semana\/2026-12-28$/);
  await expect(period(page)).toHaveText("Del 28 de diciembre de 2026 al 3 de enero de 2027");
  await press(page, "Hoy");
  await expect(period(page)).toHaveText("Del 21 al 27 de diciembre de 2026");
  await page.getByRole("link", { name: /^Sábado, 26/ }).click();
  await expect(page).toHaveURL(/#agenda\/dia\/2026-12-26$/);
  await expect(heading(page, "Agenda")).toBeFocused();
  await press(page, "Nueva cita");
  await expect(page).toHaveURL(/#cita-nueva\/2026-12-26$/);
  await expect(page.getByLabel("Fecha", { exact: true })).toHaveValue("2026-12-26");

  await write(page, "INSERT INTO appointment VALUES ('damaged', '{}')");
  await press(page, "Cancelar");
  await expect(page.getByRole("alert")).toHaveText("No se pudo leer una cita. No se borró: sigue guardada.");

  await page.goto("/#agenda/dia/2026-02-30");
  await reopen(page);
  await expect(heading(page, HOME)).toBeFocused();
  await page.goto(`/#cita/${id(99)}`);
  await reopen(page);
  await expect(heading(page, "No podemos mostrar esa cita")).toBeFocused();
  await page.goto(`/#cita/${id(99)}/editar`);
  await reopen(page);
  await expect(page.getByRole("heading", { name: "No podemos mostrar esa cita" })).toBeVisible();
});

test("a stale edit, unsaved changes, booking from the record and the appointments of Inicio", async ({ page }) => {
  test.slow();
  const problems = await watch(page);
  await page.getByRole("link", { name: /, inicio$/ }).click();
  await reopen(page);
  await expect(page.getByRole("region", { name: "Citas de hoy" })).toContainText("No hay citas hoy");
  await patients(page);

  // From the record of a patient.
  await toPatients(page);
  await reopen(page);
  await page.locator(".people a", { hasText: ANA }).click();
  await press(page, "Agendar cita");
  await expect(page).toHaveURL(new RegExp(`#cita-nueva/${id(1)}$`));
  await expect(page.locator(".picked b")).toHaveText(ANA);
  // Leaving what was typed asks first.
  await page.getByLabel("Hora de inicio").fill("11:00");
  await toPatients(page);
  await expect(dialog(page)).toContainText("¿Salir sin guardar?");
  await press(page, "Seguir editando");
  await expect(page.getByLabel("Hora de inicio")).toHaveValue("11:00");
  await press(page, "Guardar cita");
  await expect(heading(page, ANA)).toBeFocused();

  // Another device moved it while the form was open; the invitation it had stays.
  await press(page, "Editar o mover");
  await field(page, "Motivo (opcional)").fill("Motivo escrito aquí");
  await write(page, `UPDATE appointment SET data = json_set(data, '$.start', '13:00', '$.invite', json('true'))`);
  await press(page, "Guardar cambios");
  await expect(page.getByText("Esta cita cambió desde que la abriste; no se guardó nada.")).toBeVisible();
  await expect(field(page, "Motivo (opcional)")).toHaveValue("Motivo escrito aquí");
  await expect(page.getByLabel("Hora de inicio")).toHaveValue("13:00");
  await screenshots(page, "agenda-6-stale");
  await press(page, "Guardar cambios");
  await expect(page.locator(".agenda-when")).toContainText("13:00 a 13:30");
  expect(await write(page, "SELECT json_extract(data, '$.invite'), json_extract(data, '$.reason') FROM appointment", "values")).toEqual([[1, "Motivo escrito aquí"]]);

  // The same on the record: a status is not written over what changed.
  await write(page, `UPDATE appointment SET data = json_set(data, '$.start', '14:00')`);
  await press(page, "Atendida");
  await expect(page.getByRole("alert")).toHaveText("Esta cita cambió desde que la abriste; no se guardó nada.");
  await expect(page.locator(".agenda-when")).toContainText("14:00 a 14:30");

  await insert(page, 21, id(2), { start: "14:15" });
  await insert(page, 22, id(2), { start: "09:00", status: "Atendida" });
  await insert(page, 23, id(2), { start: "08:00", status: "Cancelada" });
  await insert(page, 24, id(2), { start: "07:00", date: "2026-12-24" });
  await page.getByRole("link", { name: /, inicio$/ }).click();
  await expect(heading(page, HOME)).toBeFocused();
  const today = page.getByRole("region", { name: "Citas de hoy" });
  await expect(today.locator("li b")).toHaveText(["14:00", "14:15"]);
  await expect(today.getByText("Se encima con otra cita")).toHaveCount(2);
  // First of all the blocks.
  await expect(page.locator(".home section h2").first()).toHaveText("Citas de hoy");
  await screenshots(page, "agenda-7-home");
  await page.screenshot({ path: `test-results/capturas/agenda-7-home-full-${test.info().project.name}.png`, fullPage: true });
  await noSidewaysScroll(page, "agenda-home");
  await today.getByRole("link", { name: new RegExp(ANA) }).click();
  await expect(heading(page, ANA)).toBeFocused();
  await page.goBack();
  await today.getByRole("link", { name: "Ver la agenda (2)" }).click();
  await expect(page).toHaveURL(/#agenda$/);

  // All of today's attended: not the same as none today.
  await write(page, "UPDATE appointment SET data = json_set(data, '$.status', 'Atendida')");
  await page.getByRole("link", { name: /, inicio$/ }).click();
  await expect(today).toContainText("Ya no quedan citas por atender hoy");
  await expect(today.getByRole("link", { name: "Ver la agenda", exact: true })).toBeVisible();

  // The five sections are in one row, each easy to tap, also on the narrowest phones.
  const size = page.viewportSize()!;
  for (const width of [320, 360, 412, 900, 980]) {
    await page.setViewportSize({ width, height: 700 });
    const boxes = await page.getByRole("navigation", { name: "Secciones" }).getByRole("button").evaluateAll((all) => all.map((b) => b.getBoundingClientRect().toJSON() as DOMRect));
    expect(boxes).toHaveLength(5);
    expect(new Set(boxes.map((b) => b.top)).size, `one row at ${width}`).toBe(1);
    expect(Math.min(...boxes.map((b) => Math.min(b.width, b.height))), `target at ${width}`).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    if (!wide(page) && width === 320) await page.screenshot({ path: `test-results/capturas/agenda-8-header-320-${test.info().project.name}.png` });
  }
  await page.setViewportSize(size);
  expect(problems).toEqual([]);
});

test("telling the patient: a WhatsApp message and a calendar event without name or reason", async ({ page }) => {
  const problems = await watch(page);
  await patients(page);
  await write(page, "INSERT INTO setting VALUES ('store-name', 'Óptica Ficticia & Hijos'), ('store-time-zone', 'America/Tijuana')");
  await insert(page, 11, id(1), { reason: "Revisión ficticia" });
  await page.goto(`/#cita/${id(11)}`);
  await reopen(page);
  await expect(heading(page, ANA)).toBeFocused();
  const notice = page.getByRole("region", { name: "Avisar al paciente" });
  const whatsapp = notice.getByRole("link", { name: "Enviar por WhatsApp" });
  const calendar = notice.getByRole("link", { name: "Agregar a Google Calendar" });
  // Only the addresses are read: neither site is ever opened.
  const read = async () => [new URL((await whatsapp.getAttribute("href"))!), new URL((await calendar.getAttribute("href"))!)] as const;
  let [chat, event] = await read();
  expect(chat.origin + chat.pathname).toBe("https://wa.me/524495550101");
  expect(chat.searchParams.get("text")).toBe("Hola. Te esperamos en Óptica Ficticia & Hijos el miércoles, 23 de diciembre de 2026 a las 10:00. Si necesitas cambiar tu cita, responde a este mensaje.");
  expect(event.origin + event.pathname).toBe("https://calendar.google.com/calendar/render");
  expect(Object.fromEntries(event.searchParams)).toEqual({ action: "TEMPLATE", text: "Cita en Óptica Ficticia & Hijos", dates: "20261223T100000/20261223T103000", ctz: "America/Tijuana" });
  for (const link of [whatsapp, calendar]) {
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await notice.scrollIntoViewIfNeeded();
  await screenshots(page, "avisar-1-no-address");

  // The address is added where the hint leads.
  await notice.getByRole("link", { name: "Configuración" }).click();
  await expect(heading(page, "Configuración")).toBeFocused();
  const address = field(page, "Dirección de la óptica (opcional)");
  await address.fill("  Calle Ñandú #5, Col. Ficción  ");
  await press(page, "Guardar");
  await expect(address).toHaveValue("Calle Ñandú #5, Col. Ficción");
  await address.scrollIntoViewIfNeeded();
  await screenshots(page, "avisar-2-settings");
  await noSidewaysScroll(page, "avisar-settings");
  await press(page, "‹ Volver");
  await expect(heading(page, ANA)).toBeFocused();
  [chat, event] = await read();
  expect(chat.searchParams.get("text")).toContain("a las 10:00. Dirección: Calle Ñandú #5, Col. Ficción. Si necesitas");
  expect(event.searchParams.get("location")).toBe("Calle Ñandú #5, Col. Ficción");
  for (const url of [chat, event]) expect(decodeURIComponent(url.href)).not.toMatch(/Ana|Revisi/);
  await expect(notice.getByRole("link", { name: "Configuración" })).toHaveCount(0);
  await notice.scrollIntoViewIfNeeded();
  await screenshots(page, "avisar-3-record");
  await noSidewaysScroll(page, "avisar-record");
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 700 });
  await notice.scrollIntoViewIfNeeded();
  await screenshots(page, "avisar-4-record-320");
  await page.setViewportSize(size);

  // A minor is reached at their guardian's; only a scheduled one is announced.
  await write(page, `UPDATE patient SET birth_date = '2015-01-01', guardian_name = 'Tutor Ficticio', guardian_phone = '4495550199' WHERE id = '${id(1)}'`);
  await page.reload();
  await unlock(page);
  await expect(whatsapp).toHaveAttribute("href", /^https:\/\/wa\.me\/524495550199\?/);
  await press(page, "Atendida");
  await expect(notice).toHaveCount(0);
  expect(problems).toEqual([]);
});
