/** Appointments against the real database. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import type { AppointmentData } from "../src/modules/appointments/domain";
import { SimulatedCalendar } from "../test/google-calendar";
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

test("updating from version 9 keeps every row with nothing sent yet; a failure halfway changes nothing", async ({ launch }) => {
  const page = await withDatabase(await launch());
  const openNine = () =>
    page.evaluate(async () => {
      window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, 9));
    });
  await openNine();
  await seed(page);
  await sqlRun(page, `INSERT INTO appointment VALUES ('a', '{}')`);
  const snapshot = async () => Promise.all(["patient", "payment", "appointment", "version", "mark"].map((t) => rows(page, `SELECT rowid, * FROM ${t} ORDER BY rowid`)));
  const before = await snapshot();
  await sqlRun(page, "CREATE VIEW invitation AS SELECT 1");
  await closeDb(page);
  expect(await openDb(page)).toBe("migration");
  await openNine();
  expect(await snapshot()).toEqual(before);
  await sqlRun(page, "DROP VIEW invitation");
  await closeDb(page);
  expect(await openDb(page)).toBe("opened");
  expect(await snapshot()).toEqual(before);
  expect(await rows(page, "SELECT * FROM invitation")).toEqual([]);
});

/* Invitations, against a simulated Google Calendar. */

const MAIL = "persona@example.com";
const ZONE = "America/Mexico_City";

async function connect(p: Page, google: SimulatedCalendar) {
  await p.context().route("https://www.googleapis.com/**", google.route);
}

type Invite = { id?: string; force?: boolean; during?: Record<string, unknown> };
/** `during`: changes made to the appointment while Google is being asked. */
const invitations = (p: Page, action: "sendInvitation" | "sendInvitations" | "listInvitations", { id, force, during }: Invite = {}) =>
  p.evaluate(
    async ({ action, id, force, during }) => {
      const { appointments, createCalendar } = window.testApi;
      const google = createCalendar({ token: () => "simulated-token", wait: async () => {} });
      const calendar: typeof google = !during ? google : {
        ...google,
        get: async (eventId) => {
          const event = await google.get(eventId);
          const found = (await appointments.findAppointment(window.database, id!))!;
          await appointments.updateAppointment(window.database, id!, found, during!);
          during = undefined;
          return event;
        },
      };
      const context = { database: window.database, calendar, today: "2026-12-23" };
      try {
        const value =
          action === "sendInvitation" ? await appointments.sendInvitation(context, id!, { force })
          : action === "sendInvitations" ? await appointments.sendInvitations(context)
          : (await appointments.listInvitations(window.database, context)).map((a) => [a.id, a.state]);
        return { value: value as any, code: "" }; // eslint-disable-line @typescript-eslint/no-explicit-any
      } catch (e) {
        return { value: undefined, code: (e as { code: string }).code };
      }
    },
    { action, id, force, during },
  );
const send = async (p: Page, id: string, more: Invite = {}) => {
  const r = await invitations(p, "sendInvitation", { ...more, id });
  expect(r.code).toBe("");
  return r.value as string;
};
const pending = async (p: Page) => (await invitations(p, "listInvitations")).value as [string, string][];
const change = async (p: Page, id: string, changes: Partial<AppointmentData>) => {
  const { patientName: _name, patient: _patient, id: _id, ...opened } = await run(p, "findAppointment", id);
  await run(p, "updateAppointment", id, opened, changes);
};
const setStore = (p: Page, key: string, value: string) => sqlRun(p, `INSERT OR REPLACE INTO setting VALUES ('${key}', '${value}')`);
const setMail = (p: Page, mail: string) => sqlRun(p, `UPDATE patient SET email = '${mail}'`);
const history = async (p: Page) => [await rows(p, "SELECT * FROM version ORDER BY device"), await rows(p, "SELECT * FROM mark ORDER BY key")];

/** A device with one appointment to invite, and its Google. */
async function invited(launch: Parameters<typeof opened>[0]) {
  const { page, draft } = await opened(launch);
  const google = new SimulatedCalendar();
  await connect(page, google);
  await setMail(page, MAIL);
  await setStore(page, "store-name", "Óptica Ficticia");
  await setStore(page, "store-time-zone", ZONE);
  const id = uuid();
  await run(page, "createAppointment", { ...draft, id, reason: "Revisión secreta", invite: true });
  return { page, draft, google, id, eventId: id.replaceAll("-", "") };
}
const writes = (google: SimulatedCalendar) => google.requests.filter((r) => r.method !== "GET");

test("an invitation is created, moved, cancelled and restored, one email each, and nothing else changes here", async ({ launch }) => {
  const { page, google, id, eventId } = await invited(launch);
  // Saving alone contacts nobody.
  expect(google.requests).toEqual([]);
  expect(await pending(page)).toEqual([[id, "pending"]]);
  const before = await history(page);
  expect(await send(page, id)).toBe("sent");
  expect(await history(page)).toEqual(before);
  expect(google.emails).toEqual([{ method: "POST", id: eventId, to: MAIL }]);
  expect(writes(google)[0]!.body).toEqual({
    id: eventId,
    summary: "Cita en Óptica Ficticia",
    location: "",
    start: { dateTime: "2026-12-23T10:00:00", timeZone: ZONE },
    end: { dateTime: "2026-12-23T10:30:00", timeZone: ZONE },
    attendees: [{ email: MAIL }],
  });
  const [[note]] = (await rows(page, "SELECT sent || '|' || trying FROM invitation")) as [[string]];
  expect(note).toMatch(/^[0-9a-f]{64}\|$/);

  // Nothing left; asking again does not even contact Google.
  let asked = google.requests.length;
  expect(await pending(page)).toEqual([]);
  expect(await send(page, id)).toBe("nothing");
  expect(google.requests).toHaveLength(asked);

  // The patient's answer stays: the guests are not sent again.
  google.edit(eventId, { attendees: [{ email: MAIL, responseStatus: "accepted" }] });
  await change(page, id, { start: "12:00" });
  expect(await send(page, id)).toBe("sent");
  expect(writes(google).at(-1)!.body).not.toHaveProperty("attendees");
  expect(google.events.get(eventId)!.attendees).toEqual([{ email: MAIL, responseStatus: "accepted" }]);

  // What the patient is not told about does not write, and neither does the store's address.
  await change(page, id, { reason: "Otro motivo secreto" });
  await setStore(page, "store-address", "Calle Falsa 1");
  expect(await pending(page)).toEqual([]);

  await change(page, id, { status: "Cancelada" });
  expect(await send(page, id)).toBe("sent");
  expect(google.events.get(eventId)!.status).toBe("cancelled");
  expect(await pending(page)).toEqual([]);

  await change(page, id, { status: "Programada" });
  expect(await send(page, id)).toBe("sent");
  expect(google.events.get(eventId)).toMatchObject({ status: "confirmed", location: "Calle Falsa 1" });
  expect(google.emails.map((e) => e.method)).toEqual(["POST", "PATCH", "DELETE", "PATCH"]);

  // Another email: that guest is written. Without it, the invitation is withdrawn.
  await setMail(page, "otra@example.com");
  // A corrected email is left to send, and Inicio counts it.
  expect(await pending(page)).toEqual([[id, "pending"]]);
  expect(await page.evaluate(async () => (await window.testApi.dashboard.readDashboard(window.database, "2026-12-23")).invitations)).toBe(1);
  expect(await send(page, id)).toBe("sent");
  expect(writes(google).at(-1)!.body!.attendees).toEqual([{ email: "otra@example.com" }]);
  await setMail(page, "");
  expect(await send(page, id)).toBe("sent");
  expect(writes(google).at(-1)!.method).toBe("DELETE");

  // Only the store, when and where ever left.
  for (const secret of [NAME, "secret"]) expect(JSON.stringify(google.requests)).not.toContain(secret);
  asked = google.requests.length;
  await change(page, id, { status: "Atendida" });
  await setMail(page, MAIL);
  expect(await pending(page)).toEqual([]);
  expect(google.requests).toHaveLength(asked);
});

test("a lost reply and a retry email once; what never left needs nothing when cancelled", async ({ launch }) => {
  const { page, draft, google, id, eventId } = await invited(launch);
  google.fail = (method) => (method === "POST" ? "lost" : undefined);
  expect((await invitations(page, "sendInvitation", { id })).code).toBe("offline");
  google.fail = () => undefined;
  expect(await pending(page)).toEqual([[id, "pending"]]);
  expect(await send(page, id)).toBe("current");
  expect(google.emails).toHaveLength(1);

  await change(page, id, { start: "11:00" });
  google.fail = (method) => (method === "PATCH" ? "lost" : undefined);
  expect((await invitations(page, "sendInvitation", { id })).code).toBe("offline");
  // Moved again before retrying: Google has what was being tried, which is this device's.
  await change(page, id, { start: "12:00" });
  google.fail = (method) => (method === "PATCH" ? "offline" : undefined);
  expect((await invitations(page, "sendInvitation", { id })).code).toBe("offline");
  google.fail = () => undefined;
  expect(await send(page, id)).toBe("sent");
  expect(google.emails.map((e) => e.method)).toEqual(["POST", "PATCH", "PATCH"]);
  expect(google.events.get(eventId)!.start!.dateTime).toBe("2026-12-23T18:00:00.000Z");

  // It failed before leaving: cancelling it writes nothing.
  const other = uuid();
  await run(page, "createAppointment", { ...draft, id: other, start: "16:00", invite: true });
  google.fail = (method) => (method === "POST" ? "offline" : undefined);
  expect((await invitations(page, "sendInvitation", { id: other })).code).toBe("offline");
  google.fail = () => undefined;
  await change(page, other, { status: "Cancelada" });
  const written = writes(google).length;
  expect(await send(page, other)).toBe("current");
  expect(writes(google)).toHaveLength(written);
  expect(await pending(page)).toEqual([]);
});

test("two calls at once send once, and a change made while Google answers is what goes", async ({ launch }) => {
  const { page, google, id, eventId } = await invited(launch);
  const both = await page.evaluate(
    async (id) => {
      const context = { database: window.database, calendar: window.testApi.createCalendar({ token: () => "simulated-token" }), today: "2026-12-23" };
      return Promise.all([id, id].map((i) => window.testApi.appointments.sendInvitation(context, i)));
    },
    id,
  );
  expect(both).toEqual(["sent", "nothing"]);
  expect(google.emails).toHaveLength(1);

  await change(page, id, { start: "11:00" });
  expect(await send(page, id, { during: { start: "13:00" } })).toBe("sent");
  expect(google.events.get(eventId)!.start!.dateTime).toBe("2026-12-23T19:00:00.000Z");
  expect(google.emails).toHaveLength(2);
  expect(await pending(page)).toEqual([]);
});

test("two devices send one email, and the one with old data does not overwrite unless forced", async ({ launch }) => {
  const { page: a, google, id, eventId } = await invited(launch);
  const b = await withDatabase(await launch("two"));
  expect(await openDb(b)).toBe("opened");
  await connect(b, google);
  const copy = await a.evaluate(async () => Array.from(await window.database.exportBytes()));
  await b.evaluate((bytes) => window.database.replace(new Uint8Array(bytes)), copy);

  expect(await send(a, id)).toBe("sent");
  expect(await send(b, id)).toBe("current");
  expect(google.emails).toHaveLength(1);

  // The first one moves it; the second still has the old hour and then edits it.
  await change(a, id, { start: "12:00" });
  expect(await send(a, id)).toBe("sent");
  expect(await pending(b)).toEqual([]);
  await change(b, id, { minutes: 45 });
  const written = writes(google).length;
  expect(await send(b, id)).toBe("different");
  expect(await pending(b)).toEqual([[id, "different"]]);
  expect((await invitations(b, "sendInvitations")).value).toEqual({ sent: 0, current: 0, different: 1, failed: 0, messages: [] });
  // Cancelling on old data does not delete the newer one either.
  await change(b, id, { status: "Cancelada" });
  expect(await send(b, id)).toBe("different");
  expect(writes(google)).toHaveLength(written);
  await change(b, id, { status: "Programada" });

  expect(await send(b, id, { force: true })).toBe("sent");
  expect(google.events.get(eventId)!.start!.dateTime).toBe("2026-12-23T16:00:00.000Z");
  expect(await pending(b)).toEqual([]);
});

test("an event that is no longer there, or was changed by hand, is not written without force", async ({ launch }) => {
  const { page, google, id, eventId } = await invited(launch);
  await send(page, id);
  // As with another account.
  google.events.clear();
  await change(page, id, { start: "11:00" });
  expect(await send(page, id)).toBe("different");
  expect(google.events.size).toBe(0);
  expect(await send(page, id, { force: true })).toBe("sent");
  expect(google.events.has(eventId)).toBe(true);

  google.edit(eventId, { start: { dateTime: "2026-12-23T20:00:00Z", timeZone: ZONE }, end: { dateTime: "2026-12-23T20:30:00Z", timeZone: ZONE } });
  await change(page, id, { start: "12:00" });
  expect(await send(page, id)).toBe("different");
  // Changed again between reading and writing: it is read once more and left alone.
  expect(await send(page, id, { force: true })).toBe("sent");
  await change(page, id, { start: "13:00" });
  let changed = false;
  google.fail = (method) => {
    if (method !== "PATCH" || changed) return undefined;
    changed = true;
    google.edit(eventId, { start: { dateTime: "2026-12-23T22:00:00Z", timeZone: ZONE } });
    return undefined;
  };
  expect(await send(page, id)).toBe("different");
  expect(google.events.get(eventId)!.start!.dateTime).toBe("2026-12-23T22:00:00Z");
});

test("sending all goes on after one failure and stops without connection or permission", async ({ launch }) => {
  const { page, draft, google, id } = await invited(launch);
  const second = uuid();
  await run(page, "createAppointment", { ...draft, id: second, start: "16:00", invite: true });
  const all = async () => (await invitations(page, "sendInvitations")).value;

  for (const [failure, message] of [["offline", "No hay conexión"], [{ status: 401 }, "venció"]] as const) {
    google.fail = () => failure;
    const asked = google.requests.length;
    const result = await all();
    expect(result).toMatchObject({ sent: 0, failed: 1 });
    expect(result.messages).toEqual([expect.stringContaining(message)]);
    expect(google.requests).toHaveLength(asked + 1);
    expect(await pending(page)).toHaveLength(2);
  }

  google.fail = (method, url) => (url.pathname.endsWith(id.replaceAll("-", "")) ? { status: 400 } : undefined);
  const result = await all();
  expect(result).toMatchObject({ sent: 1, failed: 1, messages: ["Google Calendar respondió con un error (400). Inténtalo de nuevo."] });
  for (const secret of [NAME, MAIL, "secret"]) expect(JSON.stringify(result)).not.toContain(secret);
  expect(await pending(page)).toEqual([[id, "pending"]]);
  google.fail = () => undefined;
  expect(await all()).toEqual({ sent: 1, current: 0, different: 0, failed: 0, messages: [] });
  expect(google.emails).toHaveLength(2);
});

test("without the store's time zone nothing is sent or written, and the saved one is what goes", async ({ launch }) => {
  const { page, google, id } = await invited(launch);
  const status = () => page.evaluate((id) => window.testApi.appointments.invitationStatus(window.database, id, { today: "2026-12-23" }), id);
  await sqlRun(page, "DELETE FROM setting WHERE key = 'store-time-zone'");
  expect(await status()).toMatchObject({ state: "pending", noZone: true });
  expect(await pending(page)).toEqual([[id, "pending"]]);
  expect(await send(page, id)).toBe("nothing");
  expect(google.requests).toEqual([]);

  await setStore(page, "store-time-zone", "America/Tijuana");
  expect(await send(page, id)).toBe("sent");
  expect(writes(google)[0]!.body!.start).toEqual({ dateTime: "2026-12-23T10:00:00", timeZone: "America/Tijuana" });

  // Nor a cancellation.
  await sqlRun(page, "DELETE FROM setting WHERE key = 'store-time-zone'");
  await change(page, id, { status: "Cancelada" });
  const asked = google.requests.length;
  expect(await send(page, id, { force: true })).toBe("nothing");
  expect(await status()).toMatchObject({ state: "pending", kind: "cancellation", noZone: true });
  expect(google.requests).toHaveLength(asked);
});

test("after undoing or opening a file, what Google has is asked again and nobody is emailed twice", async ({ launch }) => {
  const { page, draft, google, id, eventId } = await invited(launch);
  const [gone, unsent] = [uuid(), uuid()];
  await run(page, "createAppointment", { ...draft, id: gone, start: "16:00", invite: true });
  await run(page, "createAppointment", { ...draft, id: unsent, start: "17:00", invite: true });
  await send(page, id);
  await send(page, gone);
  await change(page, gone, { status: "Cancelada" });
  // The copy has the cancellation still to send.
  const copy = await page.evaluate(async () => {
    await window.database.withCopy(async (_tx, make) => make(), "merge");
    return (await window.database.copies()).find((n) => n.startsWith("/copy-before-merge-"))!;
  });
  await send(page, gone);
  await change(page, id, { start: "12:00" });
  await send(page, id);
  const emails = google.emails.length;
  const undo = () => page.evaluate(async (name) => window.database.replace(await window.database.exportCopy(name)), copy);

  await undo();
  expect(await pending(page)).toEqual([[id, "pending"], [gone, "pending"], [unsent, "pending"]]);
  expect(await page.evaluate((id) => window.testApi.appointments.invitationStatus(window.database, id, { today: "2026-12-23" }), id))
    .toMatchObject({ state: "pending", kind: "invitation", unknown: true });
  // Google has the newer hour, not the one that came back.
  expect(await send(page, id)).toBe("different");
  expect(await send(page, gone)).toBe("current");
  expect(google.emails).toHaveLength(emails);
  // One that never left has no event: it is sent.
  expect(await send(page, unsent)).toBe("sent");

  // Where Google matches, it is only noted.
  await change(page, id, { start: "12:00" });
  expect(await send(page, id)).toBe("current");
  expect(google.emails).toHaveLength(emails + 1);
  expect(google.events.get(eventId)!.start!.dateTime).toBe("2026-12-23T18:00:00.000Z");
});
