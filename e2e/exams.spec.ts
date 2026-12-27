/** Exam screens under the production headers. Fictional people only. */
import { expect, test, type Page } from "@playwright/test";
import { captureDatabase, createAccess, field, heading, noSidewaysScroll, press, register, screenshots, unlock, watch, wide, write } from "./helpers";

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";
const EXAM_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EXAM_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LONG = "Maximiliano Alejandro Ficticio de la Santísima Trinidad Villaseñor Echeverríaaaaaaaaaaaaaaaaaaaaaa";
const FAILED = "No se pudo guardar y no se cambió nada. Vuelve a intentar.";

const box = (page: Page, name: string) => field(page, name);
const date = (page: Page) => page.getByLabel("Fecha del examen");
const dialog = (page: Page) => page.getByRole("dialog", { name: "¿Salir sin guardar?" });
const row = (page: Page, eye: "derecho" | "izquierdo") => page.getByRole("row", { name: new RegExp(`^Ojo ${eye}`) });
const save = (page: Page) => press(page, "Guardar examen");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());

type Faults = { failOn?: string; delayOn?: string };
/** Makes the database fail or take long for the statements that match. */
const faults = (page: Page, value: Faults) => page.evaluate((v) => { (window as unknown as { faults: Faults }).faults = v; }, value);

const eye = { sphere: "", cylinder: "", axis: "", addition: "", acuity: "" };
const examData = (values: object = {}) => JSON.stringify({ date: "2026-01-15", right: eye, left: eye, pupillaryDistance: "", notes: "", ...values });
const addPatient = (page: Page, id: string, name: string) => write(page, `INSERT INTO patient (id, name, phone) VALUES ('${id}', '${name}', '4495550100')`);
const addExam = (page: Page, id: string, patient: string, values: object) =>
  write(page, `INSERT INTO exam (id, patient_id, data) VALUES ('${id}', '${patient}', '${examData(values)}')`);
const goTo = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h; }, hash);

/** Reads what was written straight to the database. */
async function reopen(page: Page) {
  await page.reload();
  await unlock(page);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await captureDatabase(page);
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: { id: number; args?: unknown[] }) {
      const { failOn, delayOn } = (window as unknown as { faults?: Faults }).faults ?? {};
      const sql = String(message.args?.[0]);
      if (failOn && new RegExp(failOn, "i").test(sql))
        return void setTimeout(() => this.onmessage?.(new MessageEvent("message", { data: { id: message.id, error: { code: "failure", message: "simulado" } } })), 100);
      const run = () => (send as (m: unknown) => void).call(this, message);
      if (delayOn && new RegExp(delayOn, "i").test(sql)) return void setTimeout(run, 400);
      return run();
    } as typeof send;
  });
  await page.goto("/");
  await createAccess(page);
});

test("record, view, edit and a second exam; kept after reloading and locking", async ({ page }) => {
  const problems = await watch(page);
  const addresses: string[] = [];
  page.on("framenavigated", (f) => addresses.push(decodeURIComponent(f.url())));
  await reopen(page);
  await register(page, "Zoé Ficticia Núñez", "4495550102");
  await expect(page.getByText("Sin examen. Captúralo en esta visita.")).toBeVisible();
  await screenshots(page, "exams-1-none");
  const record = page.url();

  await press(page, "Nuevo examen");
  await expect(heading(page, "Nuevo examen")).toBeFocused();
  await expect(page).toHaveURL(`${record}/examen-nuevo`);
  await expect(page.getByText("Paciente: Zoé Ficticia Núñez")).toBeVisible();
  await expect(date(page)).toHaveValue(today());
  for (const input of await page.locator(".exam-form input:not([type=date]), .exam-form textarea").all()) await expect(input).toHaveValue("");
  await screenshots(page, "exams-2-new");
  // The default date is not something to lose.
  await press(page, "Cancelar");
  await expect(dialog(page)).toBeHidden();
  await expect(page).toHaveURL(record);

  await press(page, "Nuevo examen");
  await date(page).fill("2026-03-05");
  await box(page, "Esfera del ojo derecho").fill("-2,25");
  await box(page, "Cilindro del ojo derecho").fill("-0.5");
  await box(page, "Eje del ojo derecho").fill("90");
  await box(page, "Agudeza del ojo derecho").fill("20/20");
  await box(page, "Esfera del ojo izquierdo").fill("+1");
  await box(page, "Adición del ojo izquierdo").fill("2");
  await box(page, "Distancia pupilar (mm)").fill("62,5");
  await box(page, "Notas").fill("Primera línea ficticia\nSegunda línea");
  // The name stays in sight at the end of the form.
  await box(page, "Notas").scrollIntoViewIfNeeded();
  await expect(page.getByText("Paciente: Zoé Ficticia Núñez")).toBeInViewport();
  await screenshots(page, "exams-3-filled");
  await save(page);

  await expect(page.getByRole("status", { name: "Avisos" })).toContainText("Examen guardado");
  await expect(page).toHaveURL(record);
  await expect(heading(page, "Zoé Ficticia Núñez")).toBeFocused();
  await expect(page.getByRole("table", { name: "Graduación del 5 de marzo de 2026" })).toBeVisible();
  await expect(row(page, "derecho").getByRole("cell")).toHaveText(["-2.25", "-0.50", "90°", "—Sin dato", "20/20"]);
  await expect(row(page, "izquierdo").getByRole("cell")).toHaveText(["+1.00", "—Sin dato", "—Sin dato", "+2.00", "—Sin dato"]);
  await expect(page.getByText("Distancia pupilar: 62.5 mm")).toBeVisible();
  await expect(page.locator(".exam-notes")).toHaveText("Primera línea ficticia\nSegunda línea", { useInnerText: true });
  await screenshots(page, "exams-4-record");

  await press(page, "Editar examen");
  await expect(heading(page, "Editar examen")).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`${record}/examen/[0-9a-f-]{36}$`));
  await expect(box(page, "Esfera del ojo derecho")).toHaveValue("-2.25");
  await box(page, "Esfera del ojo derecho").fill("-2.50");
  await press(page, "Guardar cambios");
  await expect(page.getByRole("status", { name: "Avisos" })).toContainText("Cambios guardados");
  await expect(row(page, "derecho").getByRole("cell").first()).toHaveText("-2.50");

  // An older one recorded later goes below, and is left open so that it is seen.
  await press(page, "Nuevo examen");
  await date(page).fill("2024-07-01");
  await box(page, "Notas").fill("Examen ficticio antiguo");
  await save(page);
  await expect(page.getByText("Examen ficticio antiguo")).toBeVisible();
  const older = page.locator("details");
  await expect(older.locator("summary")).toHaveText(["Examen del 1 de julio de 2024"]);
  await press(page, "Nuevo examen");
  await date(page).fill("2025-02-02");
  await box(page, "Notas").fill("Intermedio ficticio");
  await save(page);
  await expect(older.locator("summary")).toHaveText(["Examen del 2 de febrero de 2025", "Examen del 1 de julio de 2024"]);
  // Back does not return to a form.
  await page.goBack();
  await expect(page).toHaveURL(/#pacientes$/);
  await page.goForward();

  await reopen(page);
  await expect(row(page, "derecho").first().getByRole("cell").first()).toHaveText("-2.50");
  await press(page, "Bloquear");
  await unlock(page);
  await expect(older).toHaveCount(2);
  await expect(page.getByText("Examen ficticio antiguo")).toBeHidden();
  await older.locator("summary").last().press("Enter");
  await expect(page.getByText("Examen ficticio antiguo")).toBeVisible();
  await screenshots(page, "exams-5-earlier");
  await older.last().getByRole("button", { name: "Editar examen" }).click();
  await expect(box(page, "Notas")).toHaveValue("Examen ficticio antiguo");

  for (const address of addresses) expect(address).not.toMatch(/zo[eé]|fictici|555|-2\.|20\/20|2026-03|linea/i);
  await expect(page).toHaveTitle("Gestor óptica");
  expect(problems).toEqual([]);
});

test("errors all at once without losing anything, sign buttons and tab order", async ({ page }) => {
  const problems = await watch(page);
  await register(page, "Persona Ficticia", "4495550103");
  await press(page, "Nuevo examen");
  await save(page);
  await expect(page.getByRole("alert")).toHaveText("Anota al menos una medida o una nota");

  await date(page).fill("2999-01-01");
  await box(page, "Esfera del ojo derecho").fill("2.25");
  await box(page, "Cilindro del ojo izquierdo").fill("-1");
  await box(page, "Distancia pupilar (mm)").fill("10");
  await save(page);
  await expect(date(page)).toBeFocused();
  await expect(date(page)).toHaveAccessibleDescription("La fecha del examen no puede ser futura");
  await expect(box(page, "Esfera del ojo derecho")).toHaveAccessibleDescription("Pon el signo + o - antes del número");
  await expect(box(page, "Eje del ojo izquierdo")).toHaveAccessibleDescription("Escribe el eje del cilindro");
  await expect(box(page, "Distancia pupilar (mm)")).toHaveAttribute("aria-invalid", "true");
  await expect(box(page, "Esfera del ojo derecho")).toHaveValue("2.25");
  await screenshots(page, "exams-6-errors");

  // Correcting one leaves the others, and typing does not move the focus.
  await date(page).fill("2026-01-02");
  await box(page, "Esfera del ojo derecho").fill("+2.25");
  await expect(box(page, "Esfera del ojo derecho")).toBeFocused();
  await expect(box(page, "Eje del ojo izquierdo")).toHaveAttribute("aria-invalid", "true");
  // The axis error goes away by removing the cylinder it was about.
  await box(page, "Cilindro del ojo izquierdo").fill("");
  await expect(box(page, "Eje del ojo izquierdo")).not.toHaveAttribute("aria-invalid", "true");
  await box(page, "Distancia pupilar (mm)").fill("");

  const sphere = box(page, "Esfera del ojo izquierdo");
  const sign = page.getByRole("button", { name: "Cambiar el signo de la esfera del ojo izquierdo" });
  await sphere.focus();
  for (const [typed, ...results] of [["2.25", "-2.25", "+2.25", "-2.25"], ["", "-", "+", "-"], ["−1", "+1"], ["+3,5", "-3,5"]]) {
    await sphere.fill(typed!);
    for (const result of results) {
      await sign.click();
      await expect(sphere).toHaveValue(result);
      await expect(sphere).toBeFocused();
    }
  }
  await expect(sign).toHaveAttribute("tabindex", wide(page) ? "-1" : "0");
  await sign.press("Enter");
  await expect(sphere).toHaveValue("+3,5");
  await page.getByRole("button", { name: "Cambiar el signo del cilindro del ojo derecho" }).click();
  await expect(box(page, "Cilindro del ojo derecho")).toHaveValue("-");
  await box(page, "Cilindro del ojo derecho").fill("");

  for (const target of await page.locator(".exam-form input, .exam-form textarea, .exam-form button").all()) {
    const { width, height } = (await target.boundingBox())!;
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  }
  if (wide(page)) {
    await box(page, "Esfera del ojo derecho").focus();
    for (const name of ["Cilindro", "Eje", "Adición", "Agudeza"].map((n) => `${n} del ojo derecho`).concat("Esfera del ojo izquierdo")) {
      await page.keyboard.press("Tab");
      await expect(box(page, name)).toBeFocused();
    }
  }
  await save(page);
  await expect(row(page, "izquierdo").getByRole("cell").first()).toHaveText("+3.50");
  expect(problems).toEqual([]);
});

test("what was typed is not lost: back, Cancelar, another patient and a failed save; saved once", async ({ page }) => {
  await addPatient(page, ANA, "Ana Ficticia");
  await reopen(page);
  await goTo(page, `#paciente/${ANA}`);
  await press(page, "Nuevo examen");
  const notes = box(page, "Notas");
  await notes.fill("Sin guardar");
  const keeps = async () => {
    await expect(dialog(page)).toBeVisible();
    await press(page, "Seguir editando");
    await expect(notes).toHaveValue("Sin guardar");
    await expect(page).toHaveURL(/\/examen-nuevo$/);
  };
  await page.goBack();
  await keeps();
  await press(page, "Cancelar");
  await keeps();
  await press(page, "Configuración");
  await keeps();
  await goTo(page, `#paciente/${BETO}/examen-nuevo`);
  await keeps();

  await faults(page, { failOn: "^insert" });
  await save(page);
  await expect(page.getByText(FAILED)).toBeVisible();
  await expect(notes).toHaveValue("Sin guardar");
  await faults(page, {});
  await page.getByRole("button", { name: "Guardar examen" }).dblclick();
  await expect(heading(page, "Ana Ficticia")).toBeVisible();
  await expect(page.locator(".exam-notes")).toHaveText("Sin guardar");
  await expect(page.locator("details")).toHaveCount(0);

  await press(page, "Editar examen");
  await notes.fill("Cambio descartado");
  await page.goBack();
  await press(page, "Salir sin guardar");
  await expect(page.locator(".exam-notes")).toHaveText("Sin guardar");
});

test("a stale exam, unknown and foreign exams, and exams that cannot be read", async ({ page }) => {
  await addPatient(page, ANA, "Ana Ficticia");
  await addPatient(page, BETO, "Beto Ficticio");
  await addExam(page, EXAM_A, ANA, { notes: "Nota de Ana" });
  await reopen(page);
  await goTo(page, `#paciente/${ANA}/examen/${EXAM_A}`);
  const notes = box(page, "Notas");
  await expect(notes).toHaveValue("Nota de Ana");
  await notes.fill("Lo que escribí");
  await write(page, `UPDATE exam SET data = json_set(data, '$.notes', 'Desde otro dispositivo') WHERE id = '${EXAM_A}'`);
  await press(page, "Guardar cambios");
  await expect(page.getByRole("alert")).toContainText("cambió desde que lo abriste");
  await expect(notes).toHaveValue("Lo que escribí");
  await screenshots(page, "exams-7-stale");
  await press(page, "Volver a abrir el examen");
  await press(page, "Seguir editando");
  await expect(notes).toHaveValue("Lo que escribí");
  await press(page, "Volver a abrir el examen");
  await press(page, "Salir sin guardar");
  await expect(notes).toHaveValue("Desde otro dispositivo");
  await expect(heading(page, "Editar examen")).toBeFocused();
  await notes.fill("Ya revisado");
  await press(page, "Guardar cambios");
  await expect(page.locator(".exam-notes")).toHaveText("Ya revisado");

  // Another patient's exam is not shown, nor one that does not exist.
  for (const hash of [`#paciente/${BETO}/examen/${EXAM_A}`, `#paciente/${ANA}/examen/${EXAM_B}`]) {
    await goTo(page, hash);
    await expect(heading(page, "No encontramos ese examen")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Notas" })).toHaveCount(0);
    await expect(page.getByText("Ya revisado")).toHaveCount(0);
  }
  await screenshots(page, "exams-8-not-found");
  await press(page, "Volver al paciente");
  await expect(heading(page, "Ana Ficticia")).toBeVisible();

  await goTo(page, `#paciente/${BETO}`);
  await expect(page.getByText("Sin examen. Captúralo en esta visita.")).toBeVisible();
  await faults(page, { failOn: 'from "exam"' });
  await goTo(page, `#paciente/${ANA}`);
  await expect(page.getByRole("alert")).toHaveText("No se pudieron leer los exámenes.");
  await expect(page.getByText("Sin examen")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Nuevo examen" })).toHaveCount(0);
  await screenshots(page, "exams-9-unreadable");
  await faults(page, {});
  await press(page, "Reintentar");
  await expect(page.locator(".exam-notes")).toHaveText("Ya revisado");

  await faults(page, { failOn: 'from "exam"' });
  await press(page, "Editar examen");
  await expect(page.getByRole("alert")).toHaveText("No se pudo leer el examen.");
  await expect(page.getByRole("textbox", { name: "Notas" })).toHaveCount(0);
  await faults(page, {});
  await press(page, "Reintentar");
  await expect(notes).toHaveValue("Ya revisado");
});

test("an exam that cannot be read is left out and said so, without deleting it", async ({ page }) => {
  await addPatient(page, ANA, "Ana Ficticia");
  await addExam(page, EXAM_A, ANA, { notes: "Legible ficticio" });
  await write(page, `INSERT INTO exam (id, patient_id, data) VALUES ('${EXAM_B}', '${ANA}', '{"date":"2026-01-10"}')`);
  await reopen(page);
  await goTo(page, `#paciente/${ANA}`);
  await expect(page.getByRole("alert")).toHaveText("No se pudo leer un examen de este paciente. No se borró: sigue guardado.");
  await expect(page.getByText("Legible ficticio")).toBeVisible();
  await expect(page.getByText("Último examen que se pudo leer: 15 de enero de 2026. Puede no ser el actual.")).toBeVisible();
  await page.getByRole("alert").scrollIntoViewIfNeeded();
  await screenshots(page, "exams-unreadable");

  // With none readable it does not say that there is no exam.
  await write(page, `UPDATE exam SET data = '[]' WHERE id = '${EXAM_A}'`);
  await reopen(page);
  await goTo(page, `#paciente/${ANA}`);
  await expect(page.getByRole("alert")).toContainText("No se pudieron leer 2 exámenes");
  await expect(page.getByText("Sin examen.")).toHaveCount(0);
  expect(await write(page, "SELECT count(*) FROM exam", "values")).toEqual([[2]]);
});

test("with the newest exam unreadable, the one shown is not presented as the current one", async ({ page }) => {
  await addPatient(page, ANA, "Ana Ficticia");
  await addExam(page, EXAM_A, ANA, { date: "2025-02-02", notes: "El anterior" });
  // Dated after it, but damaged: nothing in it can be trusted, the date either.
  await write(page, `INSERT INTO exam (id, patient_id, data) VALUES ('${EXAM_B}', '${ANA}', '{"date":"2026-03-05"}')`);
  await reopen(page);
  await goTo(page, `#paciente/${ANA}`);
  const card = page.getByRole("region", { name: "Graduación" });
  await expect(card.getByText("Último examen que se pudo leer: 2 de febrero de 2025. Puede no ser el actual.")).toBeVisible();
  await expect(card.getByText("Examen del 2 de febrero de 2025")).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Editar examen" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Anular examen" })).toBeVisible();
  await screenshots(page, "exams-unreadable-newest");
  await noSidewaysScroll(page, "exams-size-unreadable-newest");
});

test("switching patients quickly never shows one patient's exam under another's name", async ({ page }) => {
  await addPatient(page, ANA, "Ana Ficticia");
  await addPatient(page, BETO, "Beto Ficticio");
  await addExam(page, EXAM_A, ANA, { notes: "Nota de Ana" });
  await addExam(page, EXAM_B, BETO, { notes: "Nota de Beto" });
  await reopen(page);
  // Every change of the page is looked at, not only how it ends up.
  await page.evaluate(() => {
    const w = window as unknown as { mixed: string[] };
    w.mixed = [];
    new MutationObserver(() => {
      const detail = document.querySelector(".detail");
      if (!detail) return;
      const shown = [detail.querySelector("h1")?.textContent, detail.querySelector(".exam-who")?.textContent].join(" ");
      const values = [detail.textContent, ...[...detail.querySelectorAll("textarea")].map((t) => t.value)].join(" ");
      for (const [name, other] of [["Ana", "Beto"], ["Beto", "Ana"]])
        if (shown.includes(`${name} Fictici`) && values.includes(`Nota de ${other}`)) w.mixed.push(shown);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await faults(page, { delayOn: 'from "exam"' });
  for (const suffix of ["", `/examen/`]) {
    const hash = (id: string, exam: string) => `#paciente/${id}${suffix && suffix + exam}`;
    for (const wait of [0, 100, 500]) {
      await goTo(page, hash(ANA, EXAM_A));
      await page.waitForTimeout(wait);
      await goTo(page, hash(BETO, EXAM_B));
      await page.waitForTimeout(wait);
    }
    if (suffix) await expect(box(page, "Notas")).toHaveValue("Nota de Beto");
    else await expect(page.locator(".exam-notes")).toHaveText("Nota de Beto");
  }
  expect(await page.evaluate(() => (window as unknown as { mixed: string[] }).mixed)).toEqual([]);
});

test("the longest values fit at every width", async ({ page }) => {
  const long = { sphere: "-30.00", cylinder: "-10.00", axis: "180", addition: "+4.00", acuity: "WWWWWWWWWWWWWWWWWWWW" };
  const values = { right: long, left: { ...long, sphere: "+30.00", acuity: "20/200 con agujero" }, pupillaryDistance: "79.5", notes: "N".repeat(1000) };
  await addPatient(page, ANA, LONG);
  await addExam(page, EXAM_A, ANA, values);
  await addExam(page, EXAM_B, ANA, { ...values, date: "2025-09-30", notes: "Antes" });
  await reopen(page);
  await goTo(page, `#paciente/${ANA}`);
  await page.locator("summary").click();
  await expect(page.getByRole("table")).toHaveCount(2);
  await noSidewaysScroll(page, "exams-size-record");
  await screenshots(page, "exams-10-long");
  await page.locator(".rx").first().scrollIntoViewIfNeeded();
  await screenshots(page, "exams-11-long-table");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator(".rx").first().scrollIntoViewIfNeeded();
  await screenshots(page, "exams-12-table-320");
  await goTo(page, `#paciente/${ANA}/examen/${EXAM_A}`);
  await expect(box(page, "Esfera del ojo derecho")).toHaveValue("-30.00");
  await screenshots(page, "exams-13-form-320");
  await box(page, "Cilindro del ojo derecho").scrollIntoViewIfNeeded();
  await screenshots(page, "exams-14-eyes-320");
  await noSidewaysScroll(page, "exams-size-form");
});

test("voiding an exam: cancel, confirm, marked, not correctable and the previous one is the current one", async ({ page }) => {
  const problems = await watch(page);
  await addPatient(page, ANA, "Ana Ficticia");
  await addExam(page, EXAM_A, ANA, { date: "2026-03-05", notes: "Capturado por error" });
  await addExam(page, EXAM_B, ANA, { date: "2025-02-02", notes: "El bueno" });
  await reopen(page);
  await goTo(page, `#paciente/${ANA}`);
  const confirmation = page.getByRole("dialog", { name: "¿Anular el examen?" });
  const current = page.getByRole("region", { name: "Graduación" });
  const trigger = current.getByRole("button", { name: "Anular examen" });
  const confirm = confirmation.getByRole("button", { name: "Anular examen" });

  await trigger.click();
  await expect(confirmation).toContainText("5 de marzo de 2026");
  await expect(confirmation).toContainText("No se puede deshacer");
  await screenshots(page, "exams-15-void-confirm");
  await confirmation.getByRole("button", { name: "Cancelar" }).click();
  await expect(confirmation).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByText("Anulado")).toHaveCount(0);

  // A write that fails is said without closing the dialog.
  await trigger.click();
  await faults(page, { failOn: "^update" });
  await confirm.click();
  await expect(confirmation.getByRole("alert")).toHaveText("No se pudo anular y no se cambió nada. Vuelve a intentar.");
  await faults(page, {});
  await confirm.dblclick();
  await expect(confirmation).toBeHidden();

  const voided = page.locator("details");
  await expect(voided.locator("summary")).toHaveText("Examen del 5 de marzo de 2026 Anulado");
  await expect(voided.locator("summary")).toBeFocused();
  await expect(voided.locator(".exam-notes")).toHaveText("Capturado por error");
  await expect(voided.getByRole("button")).toHaveCount(0);
  await expect(current.locator(".exam-notes")).toHaveText("El bueno");
  await screenshots(page, "exams-16-voided");

  await reopen(page);
  await expect(current.locator(".exam-notes")).toHaveText("El bueno");
  await expect(voided.locator("summary")).toContainText("Anulado");
  await goTo(page, `#paciente/${ANA}/examen/${EXAM_A}`);
  await expect(heading(page, "Examen anulado")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await press(page, "Volver al paciente");

  // Changed from another device while the dialog was open.
  await trigger.click();
  await write(page, `UPDATE exam SET data = json_set(data, '$.notes', 'Desde otro dispositivo') WHERE id = '${EXAM_B}'`);
  await confirm.click();
  await expect(confirmation.getByRole("alert")).toContainText("cambió desde que lo abriste");
  await expect(confirm).toHaveCount(0);
  await confirmation.getByRole("button", { name: "Cerrar" }).click();
  await expect(current.locator(".exam-notes")).toHaveText("Desde otro dispositivo");
  await expect(page.getByRole("heading", { name: "Graduación" })).toBeFocused();

  await trigger.click();
  await confirm.click();
  await expect(page.getByText("No hay un examen válido: todos están anulados.")).toBeVisible();
  await expect(voided).toHaveCount(2);
  await noSidewaysScroll(page, "exams-size-voided");
  await page.setViewportSize({ width: 320, height: 568 });
  await screenshots(page, "exams-17-all-voided-320");
  expect(problems).toEqual([]);
});
