/** Recording and correcting exams against the real database. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import type { Exam, ExamDraft } from "../src/modules/exams/domain";
import { closeDb, fingerprint, openDb, test, withDatabase } from "./helpers";

const TODAY = "2026-12-23";
const eye = { sphere: "", cylinder: "", axis: "", addition: "", acuity: "" };
const draft: ExamDraft = {
  date: TODAY,
  right: { sphere: "-2,25", cylinder: "-0.75", axis: "05", addition: "2", acuity: "20/20" },
  left: eye,
  pupillaryDistance: "62,5",
  notes: "",
};
const normalized = { ...draft, right: { sphere: "-2.25", cylinder: "-0.75", axis: "5", addition: "+2.00", acuity: "20/20" }, pupillaryDistance: "62.5" };

const addPatient = async (p: Page, birthDate = "") =>
  (
    await p.evaluate(
      ({ birthDate, today }) =>
        window.testApi.patients.createPatient(window.database, { name: "Paciente Ficticio", phone: "4495550101", birthDate, guardianName: "Tutora Ficticia" }, today),
      { birthDate, today: TODAY },
    )
  ).id;
const create = (p: Page, patientId: string, data: ExamDraft = draft) =>
  p.evaluate(({ patientId, data, today }) => window.testApi.exams.createExam(window.database, patientId, data, today), { patientId, data, today: TODAY });
/** The exam as it ends up, or the message and code of the error. */
const attempt = (p: Page, action: { patientId?: string; opened?: Exam; data: ExamDraft }) =>
  p.evaluate(
    ({ patientId, opened, data, today }) =>
      (opened
        ? window.testApi.exams.updateExam(window.database, opened.id, opened, data, today)
        : window.testApi.exams.createExam(window.database, patientId!, data, today)
      ).then(
        (exam) => ({ exam, message: "", code: "" }),
        (e: Error & { code?: string }) => ({ exam: undefined, message: e.message, code: e.code ?? "" }),
      ),
    { ...action, today: TODAY },
  );
const list = (p: Page, patientId: string) => p.evaluate(async (id) => (await window.testApi.exams.listExams(window.database, id)).exams, patientId);
const writes = (p: Page) =>
  p.evaluate(async () => {
    const rows = async (c: string) => (await window.database.db.values(window.testApi.sql.raw(c))) as unknown as (string | number)[][];
    return {
      number: Number((await rows("SELECT coalesce(max(number), 0) FROM version"))[0]![0]),
      marks: Object.fromEntries(await rows("SELECT key, number FROM mark WHERE key LIKE 'exam/%'")),
    };
  });

test("records, lists, corrects and keeps after reopening", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const patientId = await addPatient(page);
  const older = await create(page, patientId, { ...draft, date: "2025-01-10" });
  const created = await create(page, patientId);
  expect(created).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), patientId, ...normalized });
  const key = `exam/${patientId}/${created.id}`;
  // The patient and each exam are one write.
  expect(await writes(page)).toMatchObject({ number: 3, marks: { [key]: 3 } });
  expect(await list(page, patientId)).toEqual([created, older]);
  expect(await list(page, "otro")).toEqual([]);

  // The same typed differently is not a write.
  const bytes = await fingerprint(page);
  expect((await attempt(page, { opened: created, data: draft })).exam).toEqual(created);
  expect(await fingerprint(page)).toBe(bytes);

  const { exam: edited } = await attempt(page, { opened: created, data: { ...draft, notes: " Nota ficticia " } });
  expect(edited).toEqual({ ...created, notes: "Nota ficticia" });
  expect(await writes(page)).toMatchObject({ number: 4, marks: { [key]: 4 } });

  await closeDb(page);
  await openDb(page);
  expect(await list(page, patientId)).toEqual([edited, older]);
});

test("an edit of an exam that changed since the form was opened is refused, also when repeated", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const opened = await create(page, await addPatient(page));
  // As if it had arrived from another device while the form was open.
  const { exam: newer } = await attempt(page, { opened, data: { ...draft, notes: "Desde otro dispositivo" } });
  const bytes = await fingerprint(page);
  for (let i = 0; i < 2; i++) {
    const r = await attempt(page, { opened, data: { ...draft, notes: "Encima" } });
    expect(r).toMatchObject({ code: "stale-exam", message: expect.stringContaining("cambió desde que lo abriste") });
  }
  expect(await fingerprint(page)).toBe(bytes);
  expect(await list(page, opened.patientId)).toEqual([newer]);
});

test("what fails changes nothing and its error does not carry the exam", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const patientId = await addPatient(page, "2015-05-01");
  const opened = await create(page, patientId);
  const bytes = await fingerprint(page);
  const secret = { ...draft, notes: "secreto ficticio" };

  // The birth date is the stored one.
  const early = { ...secret, date: "2015-04-30" };
  for (const action of [{ patientId, data: early }, { opened, data: early }]) expect((await attempt(page, action)).message).toContain("anterior al nacimiento");
  expect((await attempt(page, { patientId: "no-existe", data: secret })).message).toContain("No se encontró");
  expect((await attempt(page, { opened: { ...opened, id: "no-existe" }, data: secret })).message).toContain("No se encontró");
  expect(await fingerprint(page)).toBe(bytes);

  await page.evaluate(async () => {
    for (const when of ["INSERT", "UPDATE"])
      await window.database.db.run(window.testApi.sql.raw(`CREATE TEMP TRIGGER fails_${when} AFTER ${when} ON exam BEGIN SELECT RAISE(ABORT, 'fails'); END`));
  });
  for (const action of [{ patientId, data: secret }, { opened, data: secret }]) {
    const { message } = await attempt(page, action);
    expect(message).toBe("No se pudo guardar el examen; no se cambió nada.");
  }
  expect(await fingerprint(page)).toBe(bytes);
  expect(await list(page, patientId)).toEqual([opened]);
});

test("a row that is valid JSON but not an exam is left out and counted, and stays stored", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const patientId = await addPatient(page);
  const good = await create(page, patientId);
  await page.evaluate(async (patientId) => {
    for (const [i, data] of ["{}", "null", "[]", '{"date":"2026-01-01","right":null}'].entries())
      await window.database.db.run(window.testApi.sql`INSERT INTO exam VALUES (${"damaged" + i}, ${patientId}, ${data})`);
  }, patientId);
  const bytes = await fingerprint(page);
  expect(await page.evaluate((id) => window.testApi.exams.listExams(window.database, id), patientId)).toEqual({ exams: [good], unreadable: 4 });
  // Nor is it overwritten by a form that was opened before it was damaged.
  expect(await attempt(page, { opened: { ...good, id: "damaged0" }, data: draft })).toMatchObject({ code: "stale-exam" });
  expect(await fingerprint(page)).toBe(bytes);
});

test("an exam keeps its identifier and patient, is not deleted and holds valid JSON", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const patientId = await addPatient(page);
  const other = await addPatient(page);
  await create(page, patientId);
  const bytes = await fingerprint(page);
  const results = await page.evaluate(async (other) => {
    const { sql } = window.testApi;
    const queries = [
      sql`UPDATE exam SET id = 'q'`,
      sql`UPDATE exam SET patient_id = ${other}`,
      sql`DELETE FROM exam`,
      sql`INSERT OR REPLACE INTO exam SELECT id, patient_id, '{}' FROM exam`,
      sql`UPDATE exam SET data = 'not json'`,
      sql`INSERT INTO exam VALUES ('q', 'no-existe', '{}')`,
    ];
    const out: string[] = [];
    for (const q of queries) out.push(await window.database.db.run(q).then(() => "allowed", () => "rejected"));
    return out;
  }, other);
  expect(results).toEqual(Array(6).fill("rejected"));
  expect(await fingerprint(page)).toBe(bytes);
});

const voidIt = (p: Page, opened: Exam) =>
  p.evaluate(
    (opened) =>
      window.testApi.exams.voidExam(window.database, opened.id, opened).then(
        (exam) => ({ exam, message: "", code: "" }),
        (e: Error & { code?: string }) => ({ exam: undefined, message: e.message, code: e.code ?? "" }),
      ),
    opened,
  );

test("voiding an exam keeps it, marked, also one that today's rules would refuse", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const patientId = await addPatient(page);
  const opened = await create(page, patientId);
  // The birth date is corrected afterwards: the stored exam is now "before birth".
  await page.evaluate((id) => window.database.db.run(window.testApi.sql`UPDATE patient SET birth_date = '2027-01-01' WHERE id = ${id}`), patientId);
  const before = (await writes(page)).number;

  const { exam } = await voidIt(page, opened);
  expect(exam).toEqual({ ...opened, voided: true });
  expect(await writes(page)).toMatchObject({ number: before + 1, marks: { [`exam/${patientId}/${opened.id}`]: before + 1 } });
  await closeDb(page);
  await openDb(page);
  expect(await list(page, patientId)).toEqual([exam]);
});

test("a stale voiding is refused, and a voided exam cannot be corrected", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const opened = await create(page, await addPatient(page));
  const { exam: newer } = await attempt(page, { opened, data: { ...draft, notes: "Desde otro dispositivo" } });
  let bytes = await fingerprint(page);
  expect(await voidIt(page, opened)).toMatchObject({ code: "stale-exam" });
  expect(await fingerprint(page)).toBe(bytes);

  const { exam: voided } = await voidIt(page, newer!);
  bytes = await fingerprint(page);
  // Repeated, and a form that was opened before the voiding.
  expect(await voidIt(page, newer!)).toMatchObject({ code: "stale-exam" });
  expect(await attempt(page, { opened: newer!, data: { ...draft, notes: "Encima" } })).toMatchObject({ code: "stale-exam" });
  // Nor knowing that it is voided.
  expect((await attempt(page, { opened: voided!, data: { ...draft, notes: "Encima" } })).message).toContain("anulado");
  expect((await voidIt(page, voided!)).exam).toEqual(voided);
  expect((await voidIt(page, { ...voided!, id: "no-existe" })).message).toContain("No se encontró");
  expect(await fingerprint(page)).toBe(bytes);
  expect(await list(page, opened.patientId)).toEqual([voided]);
});

test("a voiding that fails to be written changes nothing", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const patientId = await addPatient(page);
  const opened = await create(page, patientId, { ...draft, notes: "secreto ficticio" });
  const bytes = await fingerprint(page);
  await page.evaluate(() => window.database.db.run(window.testApi.sql.raw("CREATE TEMP TRIGGER fails AFTER UPDATE ON exam BEGIN SELECT RAISE(ABORT, 'fails'); END")));
  expect((await voidIt(page, opened)).message).toBe("No se pudo guardar el examen; no se cambió nada.");
  expect(await fingerprint(page)).toBe(bytes);
  expect(await list(page, patientId)).toEqual([opened]);
});
