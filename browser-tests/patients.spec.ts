/** Creating and editing patients against the real database. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import type { PatientDraft } from "../src/modules/patients/domain";
import { closeDb, fingerprint, openDb, test, withDatabase } from "./helpers";

const TODAY = "2026-12-23";
const create = (p: Page, data: Partial<PatientDraft>) =>
  p.evaluate(({ data, today }) => window.testApi.patients.createPatient(window.database, data, today), { data, today: TODAY });
/** The patient as it ends up, or the message of the error. */
const update = (p: Page, id: string, changes: Partial<PatientDraft>) =>
  p.evaluate(
    ({ id, changes, today }) => window.testApi.patients.updatePatient(window.database, id, changes, today).catch((e: Error) => e.message),
    { id, changes, today: TODAY },
  );
const list = (p: Page) => p.evaluate(() => window.testApi.patients.listPatients(window.database));
const writes = (p: Page) =>
  p.evaluate(async () => {
    const rows = async (c: string) => (await window.database.db.values(window.testApi.sql.raw(c))) as unknown as (string | number)[][];
    return {
      number: Number((await rows("SELECT coalesce(max(number), 0) FROM version"))[0]![0]),
      marks: Object.fromEntries((await rows("SELECT key, number FROM mark")).map(([k, n]) => [String(k).split("/").at(-1), n])),
    };
  });

test("registers, edits and keeps after reopening", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const created = await create(page, { name: "  Menor   Ficticio ", phone: "449 555 0101", birthDate: "2015-05-01", guardianName: "Tutora Ficticia" });
  const saved = { name: "Menor Ficticio", phone: "4495550101", email: "", birthDate: "2015-05-01", guardianName: "Tutora Ficticia", guardianPhone: "" };
  expect(created).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), ...saved });
  // One write, with every field marked.
  expect(await writes(page)).toEqual({ number: 1, marks: { name: 1, phone: 1, email: 1, birth_date: 1, guardian_name: 1, guardian_phone: 1 } });

  const edited = { ...created, email: "menor@ejemplo.com" };
  expect(await update(page, created.id, { email: " MENOR@ejemplo.com " })).toEqual(edited);
  expect(await writes(page)).toMatchObject({ number: 2, marks: { email: 2, name: 1, phone: 1 } });

  // The same typed differently is not a write.
  const bytes = await fingerprint(page);
  expect(await update(page, created.id, { phone: "+52 449 555 0101", name: "Menor  Ficticio" })).toEqual(edited);
  expect(await update(page, created.id, {})).toEqual(edited);
  expect(await fingerprint(page)).toBe(bytes);

  await closeDb(page);
  await openDb(page);
  expect(await list(page)).toEqual([edited]);
});

test("an edit does not overwrite what changed since the form was opened", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const { id } = await create(page, { name: "Adulto Ficticio", phone: "4495550101" });
  // As if it had arrived from another device while the form was open.
  await page.evaluate((id) => window.database.db.run(window.testApi.sql`UPDATE patient SET phone = '4495550199' WHERE id = ${id}`), id);
  expect(await update(page, id, { email: "adulto@ejemplo.com" })).toMatchObject({ phone: "4495550199", email: "adulto@ejemplo.com" });
});

test("an update that fails leaves nothing changed, also when repeated", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const { id } = await create(page, { name: "Adulto Ficticio", phone: "4495550101" });
  const bytes = await fingerprint(page);
  for (let i = 0; i < 2; i++) {
    // The result is validated as a whole: a new birth date makes this person a minor without guardian.
    expect(await update(page, id, { name: "Otro Ficticio", birthDate: "2015-05-01" })).toContain("Escribe el nombre de su mamá, papá o tutor");
    expect(await update(page, id, { email: "bien@ejemplo.com", phone: "1" })).toContain("El teléfono debe tener 10 dígitos");
    expect(await update(page, "no-existe", { name: "Otro Ficticio" })).toContain("No se encontró");
  }
  expect(await fingerprint(page)).toBe(bytes);

  // The database fails while writing: none of the columns stays.
  await page.evaluate(() =>
    window.database.db.run(window.testApi.sql`CREATE TEMP TRIGGER fails AFTER UPDATE OF email ON patient BEGIN SELECT RAISE(ABORT, 'fails'); END`),
  );
  expect(await update(page, id, { name: "Otro Ficticio", email: "bien@ejemplo.com" })).not.toHaveProperty("id");
  expect(await fingerprint(page)).toBe(bytes);
  expect((await list(page))[0]).toMatchObject({ name: "Adulto Ficticio", email: "" });
});

test("the error of a failed write does not carry the patient", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const { id } = await create(page, { name: "Adulto Ficticio", phone: "4495550101" });
  await page.evaluate(async () => {
    for (const when of ["INSERT", "UPDATE"])
      await window.database.db.run(window.testApi.sql.raw(`CREATE TEMP TRIGGER fails_${when} AFTER ${when} ON patient BEGIN SELECT RAISE(ABORT, 'fails'); END`));
  });
  const bytes = await fingerprint(page);
  const failed = "No se pudo guardar al paciente; no se cambió nada.";
  const inserted = await create(page, { name: "Secreto Ficticio", phone: "4495550102" }).then(() => "saved", (e: Error) => e.message);
  expect(inserted).toContain(failed);
  expect(inserted).not.toMatch(/Secreto|4495550102/);
  const message = await update(page, id, { name: "Secreto Ficticio" });
  expect(message).toBe(failed);
  expect(await fingerprint(page)).toBe(bytes);
});
