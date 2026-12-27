/** Appointments against the real database. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import type { AppointmentData } from "../src/modules/appointments/domain";
import { closeDb, fingerprint, openDb, seed, test, withDatabase } from "./helpers";

const uuid = () => crypto.randomUUID();
const NAME = "Persona Ficticia";

/** What it returns, or the error. */
const attempt = (p: Page, action: string, ...args: unknown[]) =>
  p.evaluate(
    async ({ action, args }) => {
      try {
        const run = (window.testApi.appointments as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[action]!;
        return { value: (await run(window.database, ...args)) as any, message: "", code: "", all: "" }; // eslint-disable-line @typescript-eslint/no-explicit-any
      } catch (e) {
        const { message, code = "", cause, stack } = e as Error & { code?: string };
        return { value: undefined, message, code, all: `${message} ${String(cause)} ${stack}` };
      }
    },
    { action, args },
  );
/** What it returns; it fails if the action does. */
const run = async (p: Page, action: string, ...args: unknown[]) => {
  const r = await attempt(p, action, ...args);
  expect(r.message).toBe("");
  return r.value;
};
const sqlRun = (p: Page, q: string) => p.evaluate(async (q) => void (await window.database.db.run(window.testApi.sql.raw(q))), q);
const rows = (p: Page, q: string) => p.evaluate((q) => window.database.db.values(window.testApi.sql.raw(q)) as Promise<unknown[]>, q);
const list = (p: Page) => run(p, "listAppointments", "2026-12-01", "2026-12-31");

/** An open database with one patient, and a draft for them. */
async function opened(launch: () => Promise<Parameters<typeof withDatabase>[0]>) {
  const page = await withDatabase(await launch());
  expect(await openDb(page)).toBe("opened");
  await seed(page, NAME);
  const patientId = ((await rows(page, "SELECT id FROM patient")) as string[][])[0]![0]!;
  const draft = { patientId, date: "2026-12-23", start: "10:00", minutes: 30 };
  return { page, draft, stored: { ...draft, reason: "", status: "Programada", invite: false } as AppointmentData };
}

test("updating from version 8 keeps every row and counts no write; a failure halfway changes nothing", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await page.evaluate(async () => {
    window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, 8));
  });
  await seed(page);
  await sqlRun(page, `INSERT INTO expense VALUES ('e', '{}')`);
  const snapshot = async () => Promise.all(["patient", "payment", "expense", "version", "mark"].map((t) => rows(page, `SELECT rowid, * FROM ${t} ORDER BY rowid`)));
  const before = await snapshot();
  // The last trigger of the migration cannot be created: the table does not stay either.
  await sqlRun(page, "CREATE TRIGGER appointment_no_delete BEFORE DELETE ON patient BEGIN SELECT 1; END");
  await closeDb(page);
  expect(await openDb(page)).toBe("migration");
  await page.evaluate(async () => {
    window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, 8));
  });
  expect(await snapshot()).toEqual(before);
  expect(await rows(page, "SELECT name FROM sqlite_master WHERE name = 'appointment'")).toEqual([]);
  await sqlRun(page, "DROP TRIGGER appointment_no_delete");
  await closeDb(page);
  expect(await openDb(page)).toBe("opened");
  expect(await snapshot()).toEqual(before);
  expect(await list(page)).toEqual({ values: [], unreadable: 0 });
});

test("saving twice saves once, a taken time is refused without saying who, and the database keeps them", async ({ launch }) => {
  const { page, draft, stored } = await opened(launch);
  const id = uuid();
  const first = await run(page, "createAppointment", { ...draft, id });
  expect(first).toEqual({ ...stored, id });
  const bytes = await fingerprint(page);
  expect(await run(page, "createAppointment", { ...draft, id })).toEqual(first);
  expect((await attempt(page, "createAppointment", { ...draft, id, minutes: 45 })).code).toBe("appointment");
  const taken = await attempt(page, "createAppointment", { ...draft, id: uuid(), start: "10:15" });
  expect(taken).toMatchObject({ code: "appointment", message: "Ese horario se encima con otra cita de 10:00 a 10:30; no se guardó nada." });
  expect(taken.all).not.toContain(NAME);
  expect((await attempt(page, "createAppointment", { ...draft, id: uuid(), patientId: "no-existe", start: "12:00" })).message).toContain("paciente");
  for (const q of ["DELETE FROM appointment", "UPDATE appointment SET id = 'otro'", "INSERT INTO appointment VALUES ('z', 'no es json')"])
    await expect(sqlRun(page, q)).rejects.toThrow();
  expect(await fingerprint(page)).toBe(bytes);
  // It starts when the other ends.
  await run(page, "createAppointment", { ...draft, id: uuid(), start: "10:30", reason: "Entrega ficticia", invite: true });
  expect((await list(page)).values).toMatchObject([{ start: "10:00", patientName: NAME }, { start: "10:30", invite: true }]);
  expect((await run(page, "listAppointments", "2026-12-24", "2026-12-31")).values).toEqual([]);
});

test("two creations at once for the same time: only one stays", async ({ launch }) => {
  const { page, draft } = await opened(launch);
  const results = await page.evaluate(async (drafts) => {
    const all = await Promise.allSettled(drafts.map((d) => window.testApi.appointments.createAppointment(window.database, d)));
    return all.map((r) => r.status).sort();
  }, [{ ...draft, id: uuid() }, { ...draft, id: uuid(), start: "10:10" }]);
  expect(results).toEqual(["fulfilled", "rejected"]);
  expect((await list(page)).values).toHaveLength(1);
});

test("moving and changing status: compared with what was opened, and a freed time is checked again", async ({ launch }) => {
  const { page, draft, stored } = await opened(launch);
  const [id, other] = [uuid(), uuid()];
  await run(page, "createAppointment", { ...draft, id });
  await run(page, "createAppointment", { ...draft, id: other, start: "11:00" });
  let bytes = await fingerprint(page);
  expect((await attempt(page, "updateAppointment", id, stored, { start: "10:45" })).message).toContain("de 11:00 a 11:30");
  expect((await attempt(page, "updateAppointment", id, stored, { patientId: "no-existe" })).message).toContain("paciente");
  await run(page, "updateAppointment", id, stored, {});
  expect(await fingerprint(page)).toBe(bytes);
  // Over itself is no overlap.
  await run(page, "updateAppointment", id, stored, { start: "10:15" });
  bytes = await fingerprint(page);
  expect((await attempt(page, "updateAppointment", id, stored, { status: "Atendida" })).code).toBe("stale");
  expect(await fingerprint(page)).toBe(bytes);

  // Cancelled, its time is free for another; then it cannot take it back.
  const moved = { ...stored, start: "10:15" };
  await run(page, "updateAppointment", id, moved, { status: "Cancelada" });
  await run(page, "createAppointment", { ...draft, id: uuid() });
  const cancelled = { ...moved, status: "Cancelada" as const };
  expect((await attempt(page, "updateAppointment", id, cancelled, { status: "Programada" })).code).toBe("appointment");
  expect((await attempt(page, "updateAppointment", id, cancelled, { status: "Atendida" })).code).toBe("appointment");
  await run(page, "updateAppointment", id, cancelled, { status: "No asistió" });

  // Two that already overlap, as after a merge: they can still be marked and corrected, not moved onto each other.
  await sqlRun(page, `UPDATE appointment SET data = json_set(data, '$.start', '10:15') WHERE id = '${other}'`);
  await sqlRun(page, `UPDATE appointment SET data = json_set(data, '$.status', 'Programada') WHERE id = '${id}'`);
  const both = { ...moved };
  await run(page, "updateAppointment", id, both, { reason: "Nota ficticia", invite: true });
  const noted = { ...both, reason: "Nota ficticia", invite: true };
  expect((await attempt(page, "updateAppointment", id, noted, { minutes: 45 })).code).toBe("appointment");
  await run(page, "updateAppointment", id, noted, { status: "Atendida" });
});

test("a failed write changes nothing and keeps the data out of the error; a damaged row is counted", async ({ launch }) => {
  const { page, draft, stored } = await opened(launch);
  const id = uuid();
  await run(page, "createAppointment", { ...draft, id });
  const bytes = await fingerprint(page);
  await sqlRun(page, "CREATE TEMP TRIGGER fails_new AFTER INSERT ON appointment BEGIN SELECT RAISE(ABORT, 'fails'); END");
  await sqlRun(page, "CREATE TEMP TRIGGER fails_edit AFTER UPDATE ON appointment BEGIN SELECT RAISE(ABORT, 'fails'); END");
  for (const failed of [
    await attempt(page, "createAppointment", { ...draft, id: uuid(), start: "12:00", reason: "secreto ficticio" }),
    await attempt(page, "updateAppointment", id, stored, { reason: "secreto ficticio" }),
  ]) {
    expect(failed.message).toBe("No se pudo guardar la cita; no se cambió nada.");
    expect(failed.all).not.toContain("secreto");
  }
  await sqlRun(page, "DROP TRIGGER fails_new");
  await sqlRun(page, "DROP TRIGGER fails_edit");
  expect(await fingerprint(page)).toBe(bytes);

  await sqlRun(page, "INSERT INTO appointment VALUES ('damaged', '{}')");
  await sqlRun(page, `INSERT INTO appointment SELECT 'alone', json_set(data, '$.patientId', 'no-existe', '$.date', '2026-12-22') FROM appointment WHERE id = '${id}'`);
  expect(await list(page)).toMatchObject({ unreadable: 1, values: [{ id: "alone", patientName: "Paciente" }, { id, patientName: NAME }] });
  // Neither stops booking or marking.
  await run(page, "createAppointment", { ...draft, id: uuid(), start: "16:00" });
  await run(page, "updateAppointment", "alone", { ...stored, patientId: "no-existe", date: "2026-12-22" }, { status: "Atendida" });
});
