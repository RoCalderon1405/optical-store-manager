/** Invitations by email against a simulated Google Calendar, under the production headers. Fictional data only. */
import { expect, test, type Page } from "@playwright/test";
import { SimulatedCalendar } from "../test/google-calendar";
import {
  type Answer, createAccess, field, heading, noSidewaysScroll, press, screenshots, simulateSignIn, start, unlock, write,
} from "./helpers";

/** Wednesday December 23 at noon in Mexico City. */
const NOW = new Date("2026-12-23T18:00:00.000Z");
const ANA = "Ana Ficticia";
const BETO = "Beto Ficticio";
const MAIL = "ana@example.com";
const REASON = "Revisión secreta";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const shot = async (page: Page, name: string) => {
  await screenshots(page, `invitations-${name}`);
  await noSidewaysScroll(page, `invitations-${name}`);
};

const section = (page: Page) => page.getByRole("region", { name: "Invitación por correo" });
const status = (page: Page) => section(page).getByRole("status");
const notice = (page: Page) => page.locator(".agenda-invitations");
const checkbox = (page: Page) => page.getByRole("checkbox", { name: "Enviar invitación por correo" });
const HAS_IT = "Google Calendar ya tiene esta invitación.";
const NOT_YET = "Este dispositivo todavía no ha enviado la invitación.";

async function connectGoogle(page: Page) {
  const calendar = new SimulatedCalendar();
  const google = { calendar, answer: "grant" as Answer };
  await page.context().route("https://www.googleapis.com/**", calendar.route);
  await simulateSignIn(page.context(), () => calendar.token, () => google.answer);
  return google;
}

const patients = (page: Page) =>
  write(page, `INSERT INTO patient (id, name, phone, email) VALUES ('${id(1)}', '${ANA}', '4495550101', '${MAIL}'), ('${id(2)}', '${BETO}', '4495550102', '')`);
const insert = (page: Page, n: number, data: Record<string, unknown>) =>
  write(page, `INSERT INTO appointment VALUES ('${id(n)}', '${JSON.stringify({ patientId: id(1), date: "2026-12-24", start: "10:00", minutes: 30, reason: REASON, status: "Programada", invite: true, ...data })}')`);
const setZone = (page: Page) => write(page, "INSERT INTO setting VALUES ('store-time-zone', 'America/Mexico_City')");
const toAgenda = (page: Page) => page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name: "Agenda", exact: true }).click();
/** Reloads on that address, which also drops Google's permission. */
async function open(page: Page, hash: string) {
  await page.goto(`/${hash}`);
  await page.reload();
  await unlock(page);
}
async function choose(page: Page, name: string) {
  await page.getByRole("searchbox", { name: "Buscar paciente" }).fill(name);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
}
/** Nothing but the store, when, where and the guest's address reaches Google. */
function checkPrivacy(calendar: SimulatedCalendar) {
  const said = JSON.stringify(calendar.requests);
  for (const secret of ["Ficti", "secreta", "4495550101"]) expect(said).not.toContain(secret);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await start(page);
});

test("pending without permission, sent from the agenda, then moved, cancelled and booked with permission", async ({ page }) => {
  test.slow();
  const { calendar } = await connectGoogle(page);
  await createAccess(page);
  await patients(page);
  await open(page, "#cita-nueva");

  // The box follows the patient until it is touched.
  await expect(checkbox(page)).toBeDisabled();
  await expect(page.getByText("Elige primero al paciente.")).toBeVisible();
  await choose(page, BETO);
  await expect(checkbox(page)).not.toBeChecked();
  await expect(checkbox(page)).toBeDisabled();
  await expect(page.getByText("El paciente no tiene un correo válido")).toBeVisible();
  await press(page, "Quitar paciente");
  await choose(page, ANA);
  await expect(checkbox(page)).toBeChecked();
  await page.getByLabel("Hora de inicio").fill("17:00");
  await field(page, "Motivo (opcional)").fill(REASON);
  await checkbox(page).scrollIntoViewIfNeeded();
  await shot(page, "1-form");

  // Saving opens no window: it stays pending.
  await press(page, "Guardar cita");
  await expect(heading(page, ANA)).toBeFocused();
  await expect(status(page)).toHaveText(NOT_YET);
  // Without the store's time zone there is nothing to send with.
  await expect(section(page)).toContainText("elige la zona horaria de la óptica");
  await expect(section(page).getByRole("button")).toHaveCount(0);
  await section(page).scrollIntoViewIfNeeded();
  await shot(page, "0-no-zone");
  await toAgenda(page);
  await expect(notice(page)).toContainText("1 invitación por enviar");
  await expect(notice(page).getByRole("button")).toHaveCount(0);
  await shot(page, "0-no-zone-agenda");
  await notice(page).getByRole("link", { name: "Configuración" }).click();
  await expect(page.getByText("Las invitaciones de las citas la necesitan.")).toBeVisible();
  await expect(page.getByText("Las invitaciones ya enviadas no cambian.")).toBeVisible();
  await setZone(page);
  await page.getByRole("link", { name: /, inicio$/ }).click();
  const left = page.getByRole("link", { name: "1 invitación por enviar o revisar" });
  await expect(left).toHaveAttribute("href", "#agenda");
  await left.scrollIntoViewIfNeeded();
  await shot(page, "0-home");
  await left.click();
  await page.locator(".agenda-rows a", { hasText: ANA }).click();
  await expect(section(page).getByRole("button", { name: "Conectar con Google y enviar invitación" })).toBeVisible();
  await section(page).scrollIntoViewIfNeeded();
  await shot(page, "2-pending");
  expect(calendar.requests).toEqual([]);

  await toAgenda(page);
  await expect(notice(page)).toContainText("1 invitación por enviar");
  await expect(notice(page)).toContainText("Si otro dispositivo ya la envió, no se repite el correo.");
  await shot(page, "3-agenda");
  await press(page, "Conectar con Google y enviar");
  await expect(notice(page).getByRole("status")).toHaveText("Se envió 1 invitación.");
  await expect(notice(page).getByRole("status")).toBeFocused();
  await expect(notice(page)).not.toContainText("por enviar");
  expect(calendar.emails.map((e) => [e.method, e.to])).toEqual([["POST", MAIL]]);

  await page.locator(".agenda-rows a", { hasText: ANA }).click();
  await expect(status(page)).toHaveText(HAS_IT);
  await expect(section(page).getByRole("button")).toHaveCount(0);
  await section(page).scrollIntoViewIfNeeded();
  await shot(page, "4-sent");

  // With permission, moving and cancelling tell the patient at once.
  await press(page, "Editar o mover");
  await expect(checkbox(page)).toBeChecked();
  await page.getByLabel("Hora de inicio").fill("18:00");
  await press(page, "Guardar cambios");
  await expect.poll(() => calendar.emails.length).toBe(2);
  await expect(status(page)).toHaveText(HAS_IT);
  await press(page, "Cancelar cita");
  await press(page, "Sí, cancelar");
  await expect(status(page)).toHaveText("La cancelación ya está en Google Calendar.");
  expect(calendar.emails.map((e) => e.method)).toEqual(["POST", "PATCH", "DELETE"]);

  // Locking drops the permission, also with only Calendar connected.
  await press(page, "Bloquear");
  await unlock(page);
  await press(page, "Volver a Programada");
  const resend = section(page).getByRole("button", { name: "Conectar con Google y enviar invitación" });
  await expect(resend).toBeVisible();
  expect(calendar.emails).toHaveLength(3);
  await resend.click();
  await expect(status(page)).toHaveText(HAS_IT);
  await expect(status(page)).toBeFocused();
  expect(calendar.emails).toHaveLength(4);
  checkPrivacy(calendar);
});

test("denied, no connection, asking from the record and an event changed in Google", async ({ page }) => {
  test.slow();
  const google = await connectGoogle(page);
  const { calendar } = google;
  await createAccess(page);
  await patients(page);
  await setZone(page);
  await insert(page, 11, { invite: false });
  await insert(page, 12, { patientId: id(2), start: "16:00" });
  // Asked for without a valid email: it can be unticked.
  await open(page, `#cita/${id(12)}`);
  await press(page, "Editar o mover");
  await expect(checkbox(page)).toBeChecked();
  await checkbox(page).uncheck();
  await expect(checkbox(page)).not.toBeChecked();
  await expect(checkbox(page)).toBeDisabled();
  await press(page, "Guardar cambios");
  await expect(heading(page, BETO)).toBeFocused();
  expect(await write(page, `SELECT json_extract(data, '$.invite') FROM appointment WHERE id = '${id(12)}'`, "values")).toEqual([[0]]);
  await open(page, `#cita/${id(11)}`);
  await expect(status(page)).toHaveText("No se ha pedido enviar invitación.");

  google.answer = "deny";
  await press(page, "Conectar con Google y enviar invitación");
  await expect(section(page).getByRole("alert")).toHaveText("No se dio el permiso en Google.");
  expect(calendar.requests).toEqual([]);

  google.answer = "grant";
  calendar.fail = () => "offline";
  await press(page, "Conectar con Google y enviar invitación");
  await expect(section(page).getByRole("alert")).toContainText("No hay conexión con Google.");
  await expect(status(page)).toHaveText(NOT_YET);
  expect(await write(page, `SELECT json_extract(data, '$.invite') FROM appointment WHERE id = '${id(11)}'`, "values")).toEqual([[1]]);
  await section(page).scrollIntoViewIfNeeded();
  await shot(page, "5-failed");
  calendar.fail = () => undefined;
  await press(page, "Enviar invitación");
  await expect(status(page)).toHaveText(HAS_IT);
  expect(calendar.emails).toHaveLength(1);

  // Changed in Google by hand: moving it here writes nothing there and says so.
  const [event] = [...calendar.events.keys()];
  calendar.edit(event!, { start: { dateTime: "2026-12-24T12:00:00", timeZone: "America/Mexico_City" }, end: { dateTime: "2026-12-24T12:30:00", timeZone: "America/Mexico_City" } });
  await press(page, "Editar o mover");
  await page.getByLabel("Hora de inicio").fill("11:00");
  calendar.fail = () => "offline";
  await press(page, "Guardar cambios");
  await expect(page.getByText("La cita se guardó, pero no se pudo enviar la invitación")).toBeVisible();
  calendar.fail = () => undefined;
  await press(page, "Enviar cambio");
  await expect(status(page)).toContainText("El evento en Google Calendar no es el que envió este dispositivo");
  expect(calendar.emails).toHaveLength(1);
  await section(page).scrollIntoViewIfNeeded();
  await shot(page, "6-different");
  await toAgenda(page);
  await expect(notice(page)).toContainText("1 invitación por revisar");
  await expect(notice(page)).not.toContainText("por enviar");
  await shot(page, "7-agenda-different");
  await notice(page).getByRole("link", { name: new RegExp(ANA) }).click();

  await press(page, "Reemplazar en Google");
  await expect(page.locator(".ui-dialog")).toContainText("se reemplazará por esta cita y el paciente recibirá un correo");
  await expect(page.locator(".ui-dialog")).toContainText("«Buscar cambios»");
  await shot(page, "8-replace");
  await page.locator(".ui-dialog").getByRole("button", { name: "Sí, reemplazar" }).click();
  await expect(status(page)).toHaveText(HAS_IT);
  await expect(status(page)).toBeFocused();
  expect(calendar.emails).toHaveLength(2);

  // Unticked without permission: what is left is the cancellation, and the button sends that.
  await press(page, "Bloquear");
  await unlock(page);
  await press(page, "Editar o mover");
  await checkbox(page).uncheck();
  await press(page, "Guardar cambios");
  await expect(status(page)).toHaveText("Falta enviar la cancelación.");
  calendar.edit(event!, { start: { dateTime: "2026-12-24T15:00:00", timeZone: "America/Mexico_City" } });
  await press(page, "Conectar con Google y enviar cancelación");
  await press(page, "Reemplazar en Google");
  await expect(page.locator(".ui-dialog")).toContainText("Se cancelará el evento en Google Calendar");
  await page.locator(".ui-dialog").getByRole("button", { name: "Sí, cancelar el evento" }).click();
  await expect(status(page)).toHaveText("La cancelación ya está en Google Calendar.");
  expect(calendar.emails.map((e) => e.method)).toEqual(["POST", "PATCH", "DELETE"]);
  expect(await write(page, `SELECT json_extract(data, '$.invite') FROM appointment WHERE id = '${id(11)}'`, "values")).toEqual([[0]]);
  await expect(section(page).getByRole("button", { name: "Enviar invitación" })).toBeVisible();
  checkPrivacy(calendar);
});

test("without the Google setup there is nothing about invitations", async ({ page }) => {
  await page.goto("http://localhost:5200/");
  await createAccess(page);
  await patients(page);
  await insert(page, 11, {});
  await page.goto("http://localhost:5200/#agenda/dia/2026-12-24");
  await page.reload();
  await unlock(page);
  await expect(page.locator(".agenda-rows li")).toHaveCount(1);
  await expect(notice(page)).toHaveCount(0);
  await page.goto(`http://localhost:5200/#cita/${id(11)}`);
  await page.reload();
  await unlock(page);
  await expect(heading(page, ANA)).toBeFocused();
  await expect(page.getByRole("region", { name: "Avisar al paciente" })).toBeVisible();
  await expect(section(page)).toHaveCount(0);
  await press(page, "Editar o mover");
  await expect(heading(page, "Editar cita")).toBeFocused();
  await expect(checkbox(page)).toHaveCount(0);
});
