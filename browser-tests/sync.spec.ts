/**
 * Several devices (one Edge profile each) against a simulated Drive that lives in the test.
 * Fictional data only.
 */
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { overlapping } from "../src/modules/appointments/domain";
import type { BackupSession, Drive } from "../src/modules/backup/use-cases";
import type { Conflict, Choices, State } from "../src/modules/backup/domain";
import type { Keys } from "../src/core/encryption/encryption";
import type { Exam, ExamDraft } from "../src/modules/exams/domain";
import { SimulatedDrive } from "../test/google-drive";
import { openDb, closeDb, withDatabase, breakableDisk, fingerprint, breakDisk, test } from "./helpers";

const STORE = "11111111-2222-4333-8444-555555555555";
const PASSWORD = "contraseña ficticia árbol";
const NAME = "Zutano Ficticio";
const PHONE = "449-555-0101";

declare global {
  interface Window {
    keys: Keys;
    drive: Drive;
    callDrive: (op: string, a?: string, b?: string) => Promise<never>;
    halfway: boolean;
    session: BackupSession;
    stop: () => void;
  }
}

type Operation = "list" | "upload" | "download" | "delete";

/** It only sees names and bytes. `cut` leaves half the file and fails, like a network that drops. */
class FakeDrive {
  files = new Map<string, { name: string; bytes: Buffer }>();
  received: { name: string; bytes: Buffer }[] = [];
  failures: Partial<Record<Operation, "error" | "cut" | "truncate">> = {};
  latency = 0;
  private next = 0;

  async call(op: Operation, a = "", b = "") {
    if (this.latency) await new Promise((r) => setTimeout(r, this.latency));
    const failure = this.failures[op];
    if (failure === "error") throw new Error(`no network on ${op}`);
    if (op === "list") return [...this.files].map(([id, { name }]) => ({ id, name }));
    if (op === "delete") return void this.files.delete(a);
    if (op === "download") return this.files.get(a)!.bytes.toString("base64");
    const bytes = Buffer.from(b, "base64");
    this.received.push({ name: a, bytes });
    const id = `f${++this.next}`;
    this.files.set(id, { name: a, bytes: failure === "cut" || failure === "truncate" ? bytes.subarray(0, bytes.length >> 1) : bytes });
    if (failure === "cut") throw new Error("the upload was cut");
    return id;
  }

  /** Files of a device, from the oldest to the newest. */
  of(device: string) {
    return [...this.files].filter(([, a]) => a.name.includes(device)).sort(([, a], [, b]) => (a.name < b.name ? -1 : 1));
  }

  checkPrivacy() {
    expect(this.received.length).toBeGreaterThan(0);
    for (const { name, bytes } of this.received) {
      expect(name).toMatch(/^gestor_[0-9a-f]{32}_\d{8}_\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\.gop$/);
      for (const forbidden of [NAME, PHONE, "Ficticio", "SQLite format 3"]) expect(bytes.includes(forbidden)).toBe(false);
    }
  }
}

async function connectDrive(p: Page, drive: FakeDrive) {
  await p.exposeFunction("callDrive", (op: Operation, a?: string, b?: string) => drive.call(op, a, b));
  await p.evaluate(() => {
    const toText = (b: Uint8Array) =>
      new Promise<string>((r) => {
        const reader = new FileReader();
        reader.onload = () => r((reader.result as string).split(",")[1]!);
        reader.readAsDataURL(new Blob([b as Uint8Array<ArrayBuffer>]));
      });
    window.drive = {
      list: () => window.callDrive("list"),
      upload: async (name, bytes) => window.callDrive("upload", name, await toText(bytes)),
      download: async (id) => Uint8Array.from(atob(await window.callDrive("download", id)), (c) => c.charCodeAt(0)),
      delete: (id) => window.callDrive("delete", id),
    };
  });
}

type Launch = (device?: string) => Promise<BrowserContext>;

/** Devices of the same store: the first one creates the keys and the others open them with the code. */
async function team(launch: Launch, drive: FakeDrive, names = ["android", "iphone", "computer"]) {
  const pages: Page[] = [];
  let code = "";
  let file: number[] = [];
  for (const name of names) {
    const p = await withDatabase(await launch(name));
    expect(await openDb(p)).toBe("opened");
    await connectDrive(p, drive);
    if (!code) {
      ({ code, file } = await p.evaluate(
        async ([password, store]) => {
          const r = await window.testApi.encryption.createKeys(password!, store!);
          window.keys = r.keys;
          return { code: r.recoveryCode, file: Array.from(await window.testApi.backup.exportFile(window.database, window.keys)) };
        },
        [PASSWORD, STORE],
      ));
    } else await openKeys(p, file, code);
    pages.push(p);
  }
  return { pages, code, file };
}

const openKeys = (p: Page, file: number[], code: string) =>
  p.evaluate(
    async ({ file, code }) => {
      window.keys = (await window.testApi.encryption.openBackup(new Uint8Array(file), { recoveryCode: code })).keys;
    },
    { file, code },
  );

const addPatient = (p: Page, id: string = crypto.randomUUID(), name = NAME, phone = PHONE) =>
  p.evaluate(
    async (v) => {
      // Raw SQL: it also writes into older versions, which lack columns that the Drizzle mirror names.
      await window.database.db.run(window.testApi.sql`INSERT INTO patient (id, name, phone) VALUES (${v.id}, ${v.name}, ${v.phone})`);
      return v.id;
    },
    { id, name, phone },
  );
const addPayment = (p: Page, patientId: string, cents: number, id: string = crypto.randomUUID()) =>
  p.evaluate(
    async (v) => {
      // Raw SQL, as for the patients: older versions lack columns.
      await window.database.db.run(window.testApi.sql`INSERT INTO payment (id, patient_id, cents, date) VALUES (${v.id}, ${v.patientId}, ${v.cents}, ${v.date})`);
      return v.id;
    },
    { id, patientId, cents, date: "2026-12-23" },
  );
const edit = (p: Page, id: string, changes: { name?: string; phone?: string }) =>
  p.evaluate(
    async ({ id, changes }) => {
      const { patient, eq } = window.testApi;
      await window.database.db.update(patient).set(changes).where(eq(patient.id, id));
    },
    { id, changes },
  );

const sync = (p: Page, choices: Choices = {}, now?: string) =>
  p.evaluate(
    async ({ choices, now }) => {
      const r = await window.testApi.backup.sync({ database: window.database, drive: window.drive, keys: window.keys, choices, now: now ? new Date(now) : undefined });
      window.keys = r.keys;
      // A merge that was applied but not uploaded comes back; most tests only care that it failed.
      if (r.failure) throw r.failure;
      return { comparison: r.comparison, time: r.time, changed: r.changed, uploaded: r.uploaded, conflicts: r.conflicts, notices: r.notices.map((a) => a.code) };
    },
    { choices, now },
  );
/** Returns "ok" or the error message. */
const trySync = (p: Page) => sync(p).then(() => "ok", (e: Error) => e.message);
/** The manual "Buscar cambios". */
const look = (p: Page) => p.evaluate(async () => {
  const r = await window.testApi.backup.backUp({ database: window.database, drive: window.drive, keys: window.keys });
  return { comparison: r.comparison, time: r.time, newer: r.newer, uploaded: r.uploaded };
});
const syncAll = async (pages: Page[]) => {
  for (const p of [...pages, ...pages]) expect((await sync(p)).conflicts).toEqual([]);
};

/** Chooses the given value in each conflict. */
const choose = (conflicts: Conflict[], value: string) => Object.fromEntries(conflicts.map((c) => [c.id, value]));

/** The business data, without the identity of each device. */
const snapshot = (p: Page) =>
  p.evaluate(async () => {
    const { sql } = window.testApi;
    const rows = async (c: string) => (await window.database.db.values(sql.raw(c))) as unknown as (string | number)[][];
    return {
      patients: await rows("SELECT * FROM patient ORDER BY id"),
      payments: await rows("SELECT id, patient_id, cents, date FROM payment ORDER BY id"),
      vector: await rows("SELECT device, number FROM version ORDER BY device"),
    };
  });
const total = (f: Awaited<ReturnType<typeof snapshot>>) => f.payments.reduce((t, p) => t + Number(p[2]), 0);
const identity = (p: Page) => p.evaluate(async () => ((await window.database.db.values(window.testApi.sql`SELECT device FROM local`)) as unknown as string[][])[0]![0]!);
const copies = (p: Page) => p.evaluate(() => window.database.copies());
const undo = (p: Page, copy: string) => p.evaluate(async (n) => window.database.replace(await window.database.exportCopy(n)), copy);
const patientFields = async (p: Page, id: string) => (await snapshot(p)).patients.find((f) => f[0] === id)!.slice(1, 3);
const exportFrom = (p: Page) => p.evaluate(async () => Array.from(await window.testApi.backup.exportFile(window.database, window.keys)));
const importInto = (p: Page, file: number[], choices: Choices = {}) =>
  p.evaluate(
    async ({ file, choices }) => {
      try {
        const r = await window.testApi.backup.importFile({ database: window.database, keys: window.keys, file: new Uint8Array(file), choices });
        return { changed: r.changed, conflicts: r.conflicts };
      } catch (e) {
        return { error: (e as { code: string }).code };
      }
    },
    { file, choices },
  );

test("compares by history: the four cases", async ({ launch }) => {
  const p = await withDatabase(await launch());
  const cases = await p.evaluate(() => {
    const { compare } = window.testApi.rules;
    return [compare({ a: 2 }, { a: 2 }), compare({ a: 2 }, { a: 3 }), compare({ a: 2, b: 1 }, { a: 2 }), compare({ a: 2 }, { b: 1 }), compare({}, {})];
  });
  expect(cases).toEqual(["same", "drive", "here", "both", "same"]);
});

test("merging does not depend on the order in which the others arrive", async ({ launch }) => {
  const p = await withDatabase(await launch());
  const results = await p.evaluate(() => {
    const field = (value: string, device: string, number: number) => ({ value, device, number });
    const state = (vector: State["vector"], c: ReturnType<typeof field>): State => ({ vector, fields: { x: c }, rows: {} });
    const base = state({ a: 1 }, field("viejo", "a", 1));
    const b = state({ a: 1, b: 1 }, field("de b", "b", 1));
    const c = state({ a: 1, b: 1, c: 1 }, field("de c", "c", 1)); // c already knew b
    const d = state({ a: 1, d: 1 }, field("de d", "d", 1));
    const { merge } = window.testApi.rules;
    return [
      [merge([base, b, c], "a"), merge([base, c, b], "a"), merge([c, b, base], "a")],
      [merge([base, b, c, d], "a"), merge([base, d, c, b], "a")],
    ];
  });
  for (const r of results[0]!) expect(r).toMatchObject({ state: { fields: { x: { value: "de c" } } } });
  const [one, two] = results[1] as { conflicts: Conflict[] }[];
  expect(one!.conflicts.map((c) => c.options.map((o) => o.value))).toEqual([["de c", "de d"]]);
  expect(two).toEqual(one);
});

test("the plan's table: update, upload and merge", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  expect(await sync(a)).toMatchObject({ comparison: "here", uploaded: true, changed: false });
  expect(await sync(a)).toMatchObject({ comparison: "same", uploaded: false, changed: false });

  // Drive newer and no changes here: it is offered, and looking changes nothing.
  const before = await fingerprint(b);
  const offer = await look(b);
  expect(offer).toMatchObject({ comparison: "drive", time: expect.stringMatching(/Z$/) });
  expect(await fingerprint(b)).toBe(before);
  expect(await sync(b)).toMatchObject({ comparison: "drive", changed: true });
  expect(await snapshot(b)).toEqual(await snapshot(a));

  await addPayment(a, id, 100);
  await addPayment(b, id, 250);
  await sync(a);
  expect(await sync(b)).toMatchObject({ comparison: "both", changed: true, uploaded: true, conflicts: [] });
  await sync(a);
  expect(total(await snapshot(a))).toBe(350);
  expect(await snapshot(a)).toEqual(await snapshot(b));
  drive.checkPrivacy();
});

test("three offline devices sync in different orders and end up identical", async ({ launch }) => {
  const drive = new FakeDrive();
  const { pages } = await team(launch, drive);
  const [a, b, c] = pages as [Page, Page, Page];
  const shared = await addPatient(a);
  await syncAll(pages);

  let expected = 0;
  for (const [order, cents] of [
    [[a, b, c], [101, 2_033, 99]],
    [[c, a, b], [7, 500_000, 15_050]],
  ] as const) {
    for (const [i, p] of pages.entries()) {
      await addPayment(p, shared, cents[i]!);
      await addPayment(p, await addPatient(p), cents[i]!);
      expected += 2 * cents[i]!;
    }
    await syncAll([...order]);
    const f = await snapshot(a);
    expect(total(f)).toBe(expected);
    expect(await snapshot(b)).toEqual(f);
    expect(await snapshot(c)).toEqual(f);
  }
  expect((await snapshot(a)).payments).toHaveLength(12);
  for (const p of pages) expect(await sync(p)).toMatchObject({ comparison: "same", changed: false, uploaded: false });
  drive.checkPrivacy();
});

test("different fields are merged; the same field asks, and choosing differently asks again", async ({ launch }) => {
  const drive = new FakeDrive();
  const { pages } = await team(launch, drive);
  const [a, b, c] = pages as [Page, Page, Page];
  const id = await addPatient(a);
  await syncAll(pages);

  await edit(a, id, { name: "Nombre Ficticio A" });
  await edit(b, id, { phone: "449-000-000B" });
  await syncAll(pages);
  for (const p of pages) expect(await patientFields(p, id)).toEqual(["Nombre Ficticio A", "449-000-000B"]);

  await edit(a, id, { phone: "tel A" });
  await edit(b, id, { phone: "tel B" });
  await sync(a);
  const paymentB = await addPayment(b, id, 700);
  const before = await snapshot(b);
  const r = await sync(b);
  expect(r.conflicts.map((x) => x.options)).toEqual([[{ value: "tel A", here: false }, { value: "tel B", here: true }]]);
  // Nothing was applied, but what is here did get backed up.
  expect(await snapshot(b)).toEqual(before);
  expect(r).toMatchObject({ changed: false, uploaded: true });

  // Choosing only one of two questions does not apply anything either.
  await edit(a, id, { name: "Otro A" });
  await edit(b, id, { name: "Otro B" });
  await sync(a);
  const two = await sync(b);
  expect(two.conflicts).toHaveLength(2);
  const beforeChoosing = await snapshot(b);
  expect((await sync(b, { [two.conflicts[0]!.id]: two.conflicts[0]!.options[0]!.value })).conflicts).toHaveLength(2);
  expect(await snapshot(b)).toEqual(beforeChoosing);

  // Between showing and applying, the phone changed: that choice is no longer valid.
  const choices = Object.fromEntries(two.conflicts.map((x) => [x.id, x.options.find((o) => !o.here)!.value]));
  await edit(b, id, { phone: "tel B corregido" });
  const tooLate = await sync(b, choices);
  expect(tooLate.conflicts.flatMap((x) => x.options.map((o) => o.value))).toContain("tel B corregido");
  expect((await patientFields(b, id))[1]).toBe("tel B corregido");

  // a and b choose different things without seeing each other: it asks again, nobody wins silently.
  const fromA = await sync(a);
  expect(fromA.conflicts.length).toBeGreaterThan(0);
  // b does not see a's choice yet.
  const chooseSide = (x: Conflict[], here: boolean) => Object.fromEntries(x.map((k) => [k.id, k.options.find((o) => o.here === here)!.value]));
  const fromB = await sync(b);
  drive.failures.upload = "error";
  await expect(sync(a, chooseSide(fromA.conflicts, true))).rejects.toThrow("no network");
  drive.failures = {};
  expect((await sync(b, chooseSide(fromB.conflicts, true))).conflicts).toEqual([]);
  const again = await sync(a);
  expect(again.conflicts.length).toBeGreaterThan(0);
  expect(await patientFields(a, id)).not.toEqual(await patientFields(b, id));

  const final = again.conflicts.map((x) => [x.id, x.options.find((o) => !o.here)!.value]);
  expect((await sync(a, Object.fromEntries(final))).conflicts).toEqual([]);
  await syncAll(pages);
  const f = await snapshot(a);
  expect(await snapshot(b)).toEqual(f);
  expect(await snapshot(c)).toEqual(f);
  expect(f.payments.map((x) => x[0])).toEqual([paymentB]);
  drive.checkPrivacy();
});

test("two different choices for the same conflict ask again", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b, c] = (await team(launch, drive)).pages as [Page, Page, Page];
  const id = await addPatient(a);
  await syncAll([a, b, c]);
  await edit(a, id, { phone: "tel A" });
  await edit(b, id, { phone: "tel B" });
  const fileA = await exportFrom(a);
  const fileB = await exportFrom(b);
  expect((await importInto(b, fileA, choose((await importInto(b, fileA)).conflicts!, "tel A"))).conflicts).toEqual([]);
  expect((await importInto(a, fileB, choose((await importInto(a, fileB)).conflicts!, "tel B"))).conflicts).toEqual([]);
  await sync(a);
  const r = await sync(b);
  expect(r.conflicts.map((x) => x.options.map((o) => o.value))).toEqual([["tel A", "tel B"]]);
  // What a had discarded is chosen: the new choice must also beat its own.
  await sync(b, choose(r.conflicts, "tel A"));
  await syncAll([a, b, c]);
  for (const p of [a, b, c]) expect((await patientFields(p, id))[1]).toBe("tel A");
});

test("simultaneous uploads, a cut upload and a dropped network neither lose nor duplicate", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await syncAll([a, b]);

  drive.latency = 60;
  await addPayment(a, id, 1);
  await addPayment(b, id, 2);
  await Promise.all([sync(a), sync(b)]);
  drive.latency = 0;
  await syncAll([a, b]);
  expect(total(await snapshot(a))).toBe(3);
  expect(await snapshot(a)).toEqual(await snapshot(b));

  await addPayment(a, id, 4);
  const goodOnes = drive.of(await identity(a)).map(([k]) => k);
  drive.failures.upload = "cut";
  expect(await trySync(a)).toContain("the upload was cut");
  drive.failures = {};
  // Nothing was deleted and the other one uses the previous one.
  for (const k of goodOnes) expect(drive.files.has(k)).toBe(true);
  expect(await sync(b)).toMatchObject({ notices: ["invalid-file"], changed: false });
  expect(await sync(a)).toMatchObject({ uploaded: true });
  await sync(b);
  expect(total(await snapshot(b))).toBe(7);

  await addPayment(a, id, 8);
  await sync(a);
  await addPayment(b, id, 16);
  for (const op of ["list", "download"] as const) {
    const before = await fingerprint(b);
    const uploads = drive.received.length;
    drive.failures = { [op]: "error" };
    expect(await trySync(b)).toContain(`no network on ${op}`);
    drive.failures = {};
    expect(await fingerprint(b)).toBe(before);
    expect(drive.received).toHaveLength(uploads);
  }
  await syncAll([a, b]);
  expect(total(await snapshot(a))).toBe(31);
  expect((await snapshot(a)).payments).toHaveLength(5);
  expect(await snapshot(a)).toEqual(await snapshot(b));
  drive.checkPrivacy();
});

test("unable to write the incoming file, everything stops, without taking it as damaged", async ({ launch }) => {
  const drive = new FakeDrive();
  const breakable: Launch = async (name) => {
    const context = await launch(name);
    if (name === "computer") await breakableDisk(context);
    return context;
  };
  const [a, b] = (await team(breakable, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await addPayment(a, id, 100);
  await sync(a);
  await addPatient(b); // has something of its own that must not be uploaded while it fails
  const file = await exportFrom(a);
  const fromA = await a.evaluate(async () => Array.from(await window.database.exportBytes()));
  const replaceDb = () => b.evaluate((bytes) => window.database.replace(new Uint8Array(bytes)).then(() => "replaced", (e: { code: string }) => e.code), fromA);

  // It fails when importing the incoming one; and, with a new version of the app, when migrating it.
  for (const [broken, migrations] of [["", []], ["/incoming.sqlite3", ["ALTER TABLE patient ADD COLUMN nickname TEXT"]]] as const) {
    await closeDb(b);
    expect(await openDb(b, [...migrations])).toBe("opened");
    const before = await snapshot(b);
    const uploads = drive.received.length;
    await breakDisk(b, broken);
    expect(await trySync(b)).toContain("espacio");
    await expect(look(b)).rejects.toThrow("espacio");
    expect(await importInto(b, file)).toEqual({ error: "failure" });
    expect(await replaceDb()).toBe("failure");
    expect(await snapshot(b)).toEqual(before);
    expect(drive.received).toHaveLength(uploads);
    await breakDisk(b);
  }
  expect(await sync(b)).toMatchObject({ changed: true, notices: [], uploaded: true });
  expect(total(await snapshot(b))).toBe(100);
});

test("a backup left truncated is deleted and does not displace the good one of the day", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await addPayment(a, id, 1);
  await sync(a, {}, "2026-03-01T10:00:00Z");
  const [good] = drive.files.keys();

  await addPayment(a, id, 2);
  drive.failures.upload = "truncate";
  await expect(sync(a, {}, "2026-03-01T18:00:00Z")).rejects.toThrow("no quedó completo");
  expect([...drive.files.keys()]).toEqual([good]);
  // If it cannot be deleted either, the error that arrives is still the same.
  drive.failures.delete = "error";
  await expect(sync(a, {}, "2026-03-01T19:00:00Z")).rejects.toThrow("no quedó completo");
  drive.failures = {};
  const notDeleted = [...drive.files.keys()].filter((k) => k !== good);
  expect(notDeleted).toHaveLength(1);
  drive.files.delete(notDeleted[0]!);

  await sync(a, {}, "2026-03-02T10:00:00Z");
  expect(drive.files.size).toBe(2);
  expect(await importInto(b, [...drive.files.get(good!)!.bytes])).toEqual({ changed: true, conflicts: [] });
  expect(total(await snapshot(b))).toBe(1);
});

test("a truncated or newer-version file left in Drive does not take the place of the good one of its day", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a] = (await team(launch, drive, ["phone"])).pages as [Page];
  const id = await addPatient(a);
  const upload = async (time: string) => {
    await addPayment(a, id, 1);
    expect(await sync(a, {}, time)).toMatchObject({ uploaded: true });
  };
  const keys = () => new Set(drive.files.keys());
  /** A cut upload that stays, as when the tab is closed before it is checked. */
  const leftover = async (time: string) => {
    const before = keys();
    await addPayment(a, id, 1);
    drive.failures = { upload: "truncate", delete: "error" };
    await expect(sync(a, {}, time)).rejects.toThrow("no quedó completo");
    drive.failures = {};
    return [...keys()].find((k) => !before.has(k))!;
  };
  await upload("2026-03-01T10:00:00Z");
  const [good] = keys();
  const cut = await leftover("2026-03-01T18:00:00Z");
  // Then what a newer version of the app would have left that same day.
  const bytes = await a.evaluate(async () => {
    const content = new Uint8Array(await window.database.exportBytes());
    content[63] = 99; // user_version
    return Array.from(await window.testApi.encryption.encrypt(window.keys, content));
  });
  const newer = await drive.call("upload", `gestor_${await identity(a)}_00000099_2026-03-01T19-00-00Z.gop`, Buffer.from(bytes).toString("base64")) as string;

  for (const time of ["2026-03-02T10:00:00Z", "2026-03-02T18:00:00Z", "2026-03-03T10:00:00Z", "2026-03-03T18:00:00Z"]) {
    await upload(time);
    for (const k of [good!, cut, newer]) expect(drive.files.has(k)).toBe(true);
  }
});

test("a failure or a close in the middle of applying leaves nothing half done", async ({ launch }) => {
  test.setTimeout(90_000);
  const drive = new FakeDrive();
  const initialTeam = await team(launch, drive, ["phone", "computer"]);
  const [a, b] = initialTeam.pages as [Page, Page];
  // Enough volume for SQLite to write to the file before the cut.
  await a.evaluate(async () => {
    for (let i = 0; i < 40; i++) await window.database.db.insert(window.testApi.patient).values({ id: crypto.randomUUID(), name: "x".repeat(200_000), phone: "" });
  });
  await sync(a);
  await addPatient(b);
  const before = await snapshot(b);

  const applyWithStumble = (p: Page, how: "fail" | "hang") =>
    p.evaluate((how) => {
      const slow: typeof window.database = {
        ...window.database,
        withCopy: (work) =>
          window.database.withCopy((tx, copy) => {
            const run = tx.run.bind(tx);
            let n = 0;
            tx.run = (async (query: Parameters<typeof run>[0]) => {
              const r = await run(query);
              if (++n === 40) {
                if (how === "fail") throw new Error("fails halfway");
                window.halfway = true;
                await new Promise(() => {});
              }
              return r;
            }) as unknown as typeof tx.run;
            return work(tx, copy);
          }),
      };
      const done = window.testApi.backup.sync({ database: slow, drive: window.drive, keys: window.keys });
      return how === "fail" ? done.then(() => "ok", (e: Error) => e.message) : "running";
    }, how);

  expect(await applyWithStumble(b, "fail")).toBe("fails halfway");
  expect(await snapshot(b)).toEqual(before);
  // The "merging" switch was also undone: the next thing written gets numbered.
  await applyWithStumble(b, "hang");
  await b.waitForFunction(() => window.halfway);
  await b.context().close();

  const other = await withDatabase(await launch("computer"));
  expect(await openDb(other)).toBe("opened");
  await connectDrive(other, drive);
  await openKeys(other, initialTeam.file, initialTeam.code);
  expect(await snapshot(other)).toEqual(before);
  expect(await sync(other)).toMatchObject({ changed: true, conflicts: [] });
  expect((await snapshot(other)).patients).toHaveLength(41);
});

test("importing the same thing twice changes nothing and can be undone", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await addPayment(a, id, 1234);
  const file = await exportFrom(a);
  await addPatient(b);
  const before = await snapshot(b);

  expect(await importInto(b, file)).toEqual({ changed: true, conflicts: [] });
  const after = await fingerprint(b);
  const [copy, ...others] = await copies(b);
  expect(others).toEqual([]);
  expect(await importInto(b, file)).toEqual({ changed: false, conflicts: [] });
  expect(await fingerprint(b)).toBe(after);
  expect(await copies(b)).toEqual([copy]);
  await undo(b, copy!);
  expect(await snapshot(b)).toEqual(before);
});

test("the same payment with different data applies nothing", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await syncAll([a, b]);
  const repeated = crypto.randomUUID();
  await addPayment(a, id, 100, repeated);
  await addPatient(a);
  await addPayment(b, id, 999, repeated);
  await sync(a);
  const before = await snapshot(b);
  expect(await importInto(b, await exportFrom(a))).toEqual({ error: "row-mismatch" });
  expect(await sync(b)).toMatchObject({ changed: false, notices: ["row-mismatch"], uploaded: true });
  expect(await snapshot(b)).toEqual(before);
});

test("a payment with the same id and any one column different leaves everything as it was", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a] = (await team(launch, drive, ["phone"])).pages as [Page];
  const id = await addPatient(a);
  const other = await addPatient(a);
  const charge = crypto.randomUUID();
  const pay = (patientId: string, cents: number, date: string) =>
    a.evaluate(
      async (v) => void (await window.database.db.run(window.testApi.sql`INSERT INTO payment (id, patient_id, cents, date) VALUES (${v.charge}, ${v.patientId}, ${v.cents}, ${v.date})`)),
      { charge, patientId, cents, date },
    );
  const bytes = () => a.evaluate(async () => Array.from(await window.database.exportBytes()));
  const restore = (content: number[]) => a.evaluate((c) => window.database.replace(new Uint8Array(c)), content);
  const start = await bytes();
  // The file also brings a patient and a good payment: none of it may get in.
  await addPayment(a, await addPatient(a), 5);
  await pay(id, 100, "2026-12-23");
  const file = await exportFrom(a);
  for (const [patientId, cents, date] of [[other, 100, "2026-12-23"], [id, 101, "2026-12-23"], [id, 100, "2026-12-24"]] as const) {
    await restore(start);
    await pay(patientId, cents, date);
    const before = await fingerprint(a);
    expect(await importInto(a, file)).toEqual({ error: "row-mismatch" });
    expect(await fingerprint(a)).toBe(before);
  }
});

test("a payment that cannot be written changes nothing and stays out of the error", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  const charge = await addPayment(a, id, 987_654);
  const file = await exportFrom(a);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`CREATE TEMP TRIGGER boom BEFORE INSERT ON payment BEGIN SELECT RAISE(ABORT, 'boom'); END`));
  const before = await snapshot(b);
  const error = await b.evaluate(
    (file) =>
      window.testApi.backup.importFile({ database: window.database, keys: window.keys, file: new Uint8Array(file) })
        .then(() => ({ message: "ok", all: "" }), (e: Error) => ({ message: e.message, all: `${e.message} ${String(e.cause)} ${e.stack}` })),
    file,
  );
  expect(error.message).toBe("No se pudieron unir los pagos; no se cambió nada.");
  for (const secret of [charge, id, "987654", "2026-12-23"]) expect(error.all).not.toContain(secret);
  expect(await snapshot(b)).toEqual(before);
});

test("a clock one year ahead or behind decides nothing", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await syncAll([a, b]);
  await edit(a, id, { phone: "primero" });
  await sync(a, {}, "2027-12-23T12:00:00Z");
  await sync(b, {}, "2025-12-23T12:00:00Z");
  await edit(b, id, { phone: "después" });
  await addPayment(b, id, 50);
  await sync(b, {}, "2025-12-23T12:05:00Z");
  expect(await sync(a, {}, "2027-12-23T12:10:00Z")).toMatchObject({ comparison: "drive", conflicts: [] });
  expect((await patientFields(a, id))[1]).toBe("después");

  // a's clock returns to the real time: its files "from the future" are not preferred over the new one.
  await addPayment(a, id, 70);
  await sync(a, {}, "2026-12-23T12:00:00Z");
  await sync(b);
  expect(total(await snapshot(b))).toBe(120);
  expect(await snapshot(a)).toEqual(await snapshot(b));
});

test("retention: 7 days per device, without deleting the newest or that of whoever has not come back", async ({ launch }) => {
  test.setTimeout(90_000);
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "forgotten"])).pages as [Page, Page];
  const id = await addPatient(a);
  await addPayment(b, await addPatient(b), 5);
  await sync(b, {}, "2026-01-01T12:00:00Z");
  const forgotten = drive.of(await identity(b)).map(([k]) => k);
  const ofA = await identity(a);
  const days = () => drive.of(ofA).map(([, x]) => x.name.split("_")[3]!.slice(0, 10));
  const upload = async (time: string) => {
    await addPayment(a, id, 1);
    expect(await sync(a, {}, time)).toMatchObject({ uploaded: true });
  };

  for (let day = 1; day <= 10; day++) {
    await upload(`2026-03-${String(day).padStart(2, "0")}T10:00:00Z`);
    await upload(`2026-03-${String(day).padStart(2, "0")}T18:00:00Z`);
  }
  // One for each of the last 7 days (the last day keeps its two uploads).
  expect(days().sort()).toEqual(["04", "05", "06", "07", "08", "09", "10", "10"].map((d) => `2026-03-${d}`));
  for (const k of forgotten) expect(drive.files.has(k)).toBe(true);

  // Clock one year behind: what was just uploaded is not deleted even though its date is the oldest.
  const before = new Set(drive.files.keys());
  await upload("2025-03-01T10:00:00Z");
  const fresh = [...drive.files.keys()].filter((k) => !before.has(k));
  expect(fresh).toHaveLength(1);
  await upload("2027-03-01T10:00:00Z");
  await upload("2026-03-11T10:00:00Z");
  expect(drive.of(ofA).some(([k]) => k === fresh[0])).toBe(true);
  expect(drive.of(ofA).length).toBeLessThanOrEqual(8);
  for (const k of forgotten) expect(drive.files.has(k)).toBe(true);

  // Drive says yes but saves half: it is detected and no earlier backup is deleted.
  const saved = [...drive.files.keys()];
  drive.failures.upload = "truncate";
  await addPayment(a, id, 1);
  await expect(sync(a, {}, "2026-04-01T10:00:00Z")).rejects.toThrow("no quedó completo");
  drive.failures = {};
  for (const k of saved) expect(drive.files.has(k)).toBe(true);

  // Months later it comes back, with its payment intact in the total of both.
  await syncAll([b, a]);
  expect(total(await snapshot(a))).toBe(29);
  expect(await snapshot(a)).toEqual(await snapshot(b));
});

test("restoring on an empty device does not inherit the identity", async ({ launch }) => {
  const drive = new FakeDrive();
  const { pages, code } = await team(launch, drive, ["phone"]);
  const a = pages[0]!;
  const id = await addPatient(a);
  await addPayment(a, id, 10);
  const file = await exportFrom(a);

  const fresh = await withDatabase(await launch("new"));
  await openDb(fresh);
  await connectDrive(fresh, drive);
  await openKeys(fresh, file, code);
  await fresh.evaluate(
    async ({ file, code }) => window.database.replace((await window.testApi.encryption.openBackup(new Uint8Array(file), { recoveryCode: code })).content),
    { file, code },
  );
  expect(await identity(fresh)).not.toBe(await identity(a));

  // With the identity repeated, both would use the same number and a change would disappear.
  await edit(a, id, { phone: "desde el original" });
  await edit(fresh, id, { name: "Desde el nuevo Ficticio" });
  await addPayment(a, id, 20);
  await addPayment(fresh, id, 40);
  await syncAll([a, fresh]);
  for (const p of [a, fresh]) {
    expect(await patientFields(p, id)).toEqual(["Desde el nuevo Ficticio", "desde el original"]);
    expect(total(await snapshot(p))).toBe(70);
  }
});

test("after undoing, what gets captured is not ignored", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await syncAll([a, b]);
  await addPayment(b, id, 5);
  await sync(b);
  await sync(a); // leaves a previous copy
  const [copy] = await copies(a);
  await edit(a, id, { phone: "uno" });
  await addPayment(a, id, 10);
  await sync(a);
  await sync(b);

  const previous = await identity(a);
  await undo(a, copy!);
  expect(await identity(a)).not.toBe(previous);
  await edit(a, id, { name: "Tras Deshacer Ficticio" });
  await addPayment(a, id, 20);
  await syncAll([a, b]);
  // What was already uploaded comes back and the new data reaches the other one.
  for (const p of [a, b]) {
    expect(await patientFields(p, id)).toEqual(["Tras Deshacer Ficticio", "uno"]);
    expect(total(await snapshot(p))).toBe(35);
  }
});

test("a file that is damaged, from another store or from a newer version is reported and does not get in the way", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await addPayment(a, id, 3);
  await sync(a);
  await addPayment(a, id, 9);
  await sync(a);
  const last = drive.of(await identity(a)).at(-1)![1];
  last.bytes = Buffer.from(last.bytes);
  last.bytes[last.bytes.length - 1]! ^= 1;

  const badOnes = await a.evaluate(async (store) => {
    const { encryption } = window.testApi;
    const foreign = (await encryption.createKeys("otra contraseña ficticia", store)).keys;
    const content = await window.database.exportBytes();
    const newer = new Uint8Array(content);
    newer[63] = 99; // user_version
    return [await encryption.encrypt(foreign, content), await encryption.encrypt(window.keys, newer), new TextEncoder().encode("basura")].map((x) => Array.from(x));
  }, "99999999-2222-4333-8444-555555555555");
  for (const [i, bytes] of badOnes.entries()) await drive.call("upload", `gestor_${String(i).repeat(32)}_00000001_2026-12-23T10-00-00Z.gop`, Buffer.from(bytes).toString("base64"));

  const r = await sync(b);
  expect(r.notices.sort()).toEqual(["invalid-file", "invalid-file", "newer-version", "other-store"]);
  expect(r.changed).toBe(true);
  expect(total(await snapshot(b))).toBe(3);
  // The owner of the damaged one uploads a good one again.
  expect(await sync(a)).toMatchObject({ uploaded: true });
  await sync(b);
  expect(total(await snapshot(b))).toBe(12);

  const before = await fingerprint(b);
  for (const [bytes, code] of [[badOnes[0], "other-store"], [badOnes[1], "newer-version"], [badOnes[2], "invalid-file"]] as const)
    expect(await importInto(b, bytes!)).toEqual({ error: code });
  expect(await fingerprint(b)).toBe(before);
});

test("two devices migrated from the same version 1 database do not invent conflicts", async ({ launch }) => {
  const drive = new FakeDrive();
  const same = crypto.randomUUID();
  const different = crypto.randomUUID();
  const charge = crypto.randomUUID();
  const pages: Page[] = [];
  let code = "";
  let file: number[] = [];
  let v1: number[] = [];
  for (const [name, differentPhone] of [["phone", "v1 celular"], ["computer", "v1 compu"]] as const) {
    const p = await withDatabase(await launch(name));
    await p.evaluate(async () => {
      window.database = await window.testApi.openDatabase([window.testApi.MIGRATIONS[0]!]);
    });
    await addPatient(p, same);
    await addPatient(p, different, NAME, differentPhone);
    await addPayment(p, same, 500, charge);
    v1 = await p.evaluate(async () => Array.from(await window.database.exportBytes()));
    await p.evaluate(() => window.database.close());
    expect(await openDb(p)).toBe("opened");
    await connectDrive(p, drive);
    if (!code)
      ({ code, file } = await p.evaluate(async (store) => {
        const r = await window.testApi.encryption.createKeys("contraseña ficticia", store);
        window.keys = r.keys;
        return { code: r.recoveryCode, file: Array.from(await window.testApi.backup.exportFile(window.database, window.keys)) };
      }, STORE));
    else await openKeys(p, file, code);
    pages.push(p);
  }
  const [a, b] = pages as [Page, Page];
  await edit(a, same, { phone: "editado tras migrar" });
  await sync(a);
  // It only asks about what really was already different in version 1.
  const r = await sync(b);
  expect(r.comparison).toBe("both");
  expect(r.conflicts.map((x) => x.options.map((o) => o.value))).toEqual([["v1 celular", "v1 compu"]]);
  await sync(b, choose(r.conflicts, "v1 compu"));
  await syncAll([a, b]);
  expect(await snapshot(a)).toEqual(await snapshot(b));
  expect((await patientFields(a, same))[1]).toBe("editado tras migrar");
  expect((await patientFields(a, different))[1]).toBe("v1 compu");
  expect(total(await snapshot(a))).toBe(500);

  // A file that stayed at version 1 can be imported any number of times without dirtying the history.
  const old = await a.evaluate(async (v1) => Array.from(await window.testApi.encryption.encrypt(window.keys, new Uint8Array(v1))), v1);
  const before = await snapshot(a);
  for (let i = 0; i < 2; i++) expect(await importInto(a, old)).toEqual({ changed: false, conflicts: [] });
  expect(await snapshot(a)).toEqual(before);
});

test("every patient write gets marked", async ({ launch }) => {
  const p = await withDatabase(await launch());
  await openDb(p);
  const r = await p.evaluate(async () => {
    const { sql, FIELDS } = window.testApi;
    const { db } = window.database;
    const number = async () => Number(((await db.values(sql`SELECT coalesce(max(number), 0) FROM version`)) as unknown as number[][])[0]![0]);
    const marks = async () => (await db.values(sql`SELECT key, number FROM mark ORDER BY key`)) as unknown as [string, number][];
    const columns = ((await db.values(sql`SELECT name FROM pragma_table_info('patient') WHERE name <> 'id'`)) as unknown as string[][]).map((f) => f[0]);
    await db.run(sql`INSERT INTO patient (id, name, phone) VALUES ('p', 'Uno Ficticio', '1')`);
    const created = await marks();
    // The statement's OR IGNORE must not prevent the mark from being updated.
    await db.run(sql`UPDATE OR IGNORE patient SET phone = '2'`);
    await db.run(sql`INSERT INTO patient (id, name, phone) VALUES ('p', 'Dos Ficticio', '2') ON CONFLICT (id) DO UPDATE SET name = excluded.name`);
    const changed = await marks();
    // Every other field has its own trigger too.
    await db.run(sql`UPDATE patient SET email = 'a@ejemplo.com'`);
    await db.run(sql`UPDATE patient SET birth_date = '2000-01-01'`);
    await db.run(sql`UPDATE patient SET guardian_name = 'Tutora Ficticia'`);
    await db.run(sql`UPDATE patient SET guardian_phone = '3'`);
    const details = await marks();
    const before = await number();
    await db.run(sql`UPDATE patient SET name = name`);
    const forbidden: string[] = [];
    for (const q of [sql`UPDATE patient SET id = 'q'`, sql`DELETE FROM patient`]) forbidden.push(await db.run(q).then(() => "allowed", () => "rejected"));
    return { columns, fields: [...FIELDS], created, changed, details, unchanged: (await number()) - before, forbidden };
  });
  expect(r.columns).toEqual(r.fields);
  const marked = (numbers: number[]) =>
    ["birth_date", "email", "guardian_name", "guardian_phone", "name", "phone"].map((f, i) => [`patient/p/${f}`, numbers[i]]);
  // A new patient is one write that marks every field.
  expect(r.created).toEqual(marked([1, 1, 1, 1, 1, 1]));
  expect(r.changed).toEqual(marked([1, 1, 1, 1, 3, 2]));
  expect(r.details).toEqual(marked([5, 4, 6, 7, 3, 2]));
  expect(r.unchanged).toBe(0);
  expect(r.forbidden).toEqual(["rejected", "rejected"]);
});

test("the new password reaches the others and the previous one is not uploaded again", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await addPatient(a);
  await syncAll([a, b]);
  await a.evaluate(async (current) => {
    window.keys = await window.testApi.backup.changeBackupPassword({ database: window.database, keys: window.keys, current: { password: current }, next: "contraseña nueva ficticia" });
  }, PASSWORD);
  await sync(a);
  await addPayment(b, await addPatient(b), 1); // b still has the old keys in memory
  expect(await sync(b)).toMatchObject({ conflicts: [], notices: [], changed: true, uploaded: true });

  const fromB = drive.of(await identity(b)).at(-1)![1].bytes;
  const opens = (password: string) =>
    a.evaluate(
      async ({ file, password }) => window.testApi.encryption.openBackup(new Uint8Array(file), { password }).then(() => true, () => false),
      { file: Array.from(fromB), password },
    );
  expect(await opens("contraseña nueva ficticia")).toBe(true);
  expect(await opens(PASSWORD)).toBe(false);
});

/** mulberry32: the same seed repeats the same history. */
function random(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * "Undo" takes this device back to an earlier local copy. A payment that had already reached Drive
 * (or that another device has) comes back on syncing; only one that never left can disappear.
 */
test("random history among three devices: they converge and no confirmed payment is missing or extra", async ({ launch }) => {
  test.setTimeout(240_000);
  const SEED = 20261223;
  const STEPS = 300;
  const next = random(SEED);
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]!;
  const drive = new FakeDrive();
  const { pages } = await team(launch, drive);
  const captured = new Map<string, number>();
  const confirmed = new Set<string>();
  const counts = { payments: 0, cuts: 0, undos: 0, conflicts: 0 };
  const ids = async (p: Page) => (await snapshot(p)).payments.map((f) => String(f[0]));

  const syncDevice = async (p: Page, resolve: boolean) => {
    let r = await sync(p);
    if (r.conflicts.length && resolve) {
      counts.conflicts += r.conflicts.length;
      const inOrder = [...r.conflicts].sort((x, y) => (x.key < y.key ? -1 : 1));
      r = await sync(p, Object.fromEntries(inOrder.map((x) => [x.id, pick(x.options).value])));
      expect(r.conflicts).toEqual([]);
    }
    if (r.uploaded) for (const id of await ids(p)) confirmed.add(id);
    return r;
  };

  try {
    for (let step = 0; step < STEPS; step++) {
      const p = pick(pages);
      const roll = next();
      const patients = (await snapshot(p)).patients.map((f) => String(f[0]));
      if (roll < 0.08 || !patients.length) await addPatient(p, `p${String(step).padStart(3, "0")}`);
      else if (roll < 0.43) {
        const cents = 1 + Math.floor(next() * 100_000);
        captured.set(await addPayment(p, pick(patients), cents), cents);
        counts.payments++;
      } else if (roll < 0.63) await edit(p, pick(patients), next() < 0.5 ? { phone: `t${step}` } : { name: `Editado Ficticio ${step}` });
      else if (roll < 0.87) await syncDevice(p, next() < 0.6);
      else if (roll < 0.95) {
        const [op, how] = pick([["list", "error"], ["download", "error"], ["upload", "cut"], ["upload", "error"]] as const);
        drive.failures = { [op]: how };
        // With unchanged data it may not reach the operation that fails.
        await syncDevice(p, false).catch((e: Error) => expect(e.message).toMatch(/no network|was cut/));
        drive.failures = {};
        counts.cuts++;
      } else {
        const list = await copies(p);
        if (list.length) {
          await undo(p, pick(list));
          counts.undos++;
        }
      }
    }

    const alive = new Set((await Promise.all(pages.map(ids))).flat());
    let quiet = false;
    for (let round = 0; round < 6 && !quiet; round++) {
      quiet = true;
      for (const p of pages) {
        const r = await syncDevice(p, true);
        quiet &&= !r.changed && !r.uploaded;
      }
    }
    expect(quiet).toBe(true);

    const final = await snapshot(pages[0]!);
    for (const p of pages.slice(1)) expect(await snapshot(p)).toEqual(final);
    const finals = new Set(final.payments.map((f) => String(f[0])));
    expect(finals.size).toBe(final.payments.length);
    expect([...confirmed, ...alive].filter((id) => !finals.has(id))).toEqual([]);
    for (const f of final.payments) expect(f[2]).toBe(captured.get(String(f[0])));
    expect(total(final)).toBe([...finals].reduce((t, id) => t + captured.get(id)!, 0));
    for (const [what, howMany] of Object.entries(counts)) expect(howMany, what).toBeGreaterThan(0);
    console.log(`seed ${SEED}: ${JSON.stringify(counts)}; captured ${captured.size}, final ${finals.size}`);
    drive.checkPrivacy();
  } catch (e) {
    console.log(`FAILED with seed ${SEED}: ${JSON.stringify(counts)}`);
    throw e;
  }
});

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const brandOf = (primary: string, tone: "dark" | "light") => ({ primary, accent: primary, logo: { png: PNG, tone } });
/** `opened` is the store the form was filled with; without it, what is stored right now. */
const saveStore = (p: Page, changes: object, opened?: object) => p.evaluate(async ({ changes, opened }) => {
  const { store } = window.testApi;
  return store.saveStore(window.database, changes, (opened as Awaited<ReturnType<typeof store.loadStore>>) ?? await store.loadStore(window.database));
}, { changes, opened });
const loadStore = (p: Page) => p.evaluate(() => window.testApi.store.loadStore(window.database));
/** How many writes of this device the history has seen. */
const writes = (p: Page) =>
  p.evaluate(async () => Number(((await window.database.db.values(window.testApi.sql`SELECT coalesce(sum(number), 0) FROM version`)) as unknown as number[][])[0]![0]));

test("the name and brand are saved together, only when they change, and survive reopening", async ({ launch }) => {
  let context = await launch();
  let p = await withDatabase(context);
  await openDb(p);
  expect(await loadStore(p)).toEqual({ name: null, brand: null, phone: null, timeZone: null, address: null });
  const store = { name: "Óptica Ficticia", brand: brandOf("#7A3419", "dark"), phone: "4495550101", timeZone: "America/Tijuana", address: "Calle Ficticia 1 # 2" };
  expect(await saveStore(p, store)).toEqual(store);
  const before = await writes(p);
  await saveStore(p, store);
  await saveStore(p, {});
  expect(await writes(p)).toBe(before);

  // The second write fails: the first one must not stay.
  await p.evaluate(() => window.database.db.run(window.testApi.sql`CREATE TRIGGER boom BEFORE UPDATE ON setting WHEN NEW.key = 'brand' BEGIN SELECT RAISE(ABORT, 'boom'); END`));
  await expect(saveStore(p, { name: "A medias", brand: brandOf("#1E4D3B", "light") })).rejects.toThrow();
  expect(await loadStore(p)).toEqual(store);
  expect(await writes(p)).toBe(before);
  await context.close();

  context = await launch();
  p = await withDatabase(context);
  await openDb(p);
  expect(await loadStore(p)).toEqual(store);
  // A damaged value, as one from another version could be, reads as no brand.
  await p.evaluate(() => window.database.db.run(window.testApi.sql`DROP TRIGGER boom`));
  await p.evaluate(() => window.database.db.run(window.testApi.sql`UPDATE setting SET value = '{"primary":' WHERE key = 'brand'`));
  expect(await loadStore(p)).toEqual({ name: store.name, brand: null, phone: store.phone, timeZone: store.timeZone, address: store.address });
});

test("Configuración does not overwrite what changed since it was filled", async ({ launch }) => {
  const p = await withDatabase(await launch());
  await openDb(p);
  const filled = await saveStore(p, { name: "Óptica Ficticia", brand: brandOf("#7A3419", "dark"), phone: "4495550101", timeZone: "America/Tijuana", address: "Calle Ficticia 1" });
  // As if it had arrived from another device while the form was open.
  const arrived = { name: "Óptica Fusionada", brand: brandOf("#1E4D3B", "light"), phone: "4495550199", timeZone: "America/Cancun", address: "Avenida Ficticia 2" };
  await saveStore(p, arrived);
  const before = await writes(p);
  for (const changes of [{ name: "Otra" }, { phone: "" }, { phone: "4495550111" }, { brand: brandOf("#5B1A2E", "dark") }, { timeZone: "" }, { timeZone: "America/Hermosillo" }, { address: "" }, { address: "Otra ficticia" }])
    for (let i = 0; i < 2; i++) await expect(saveStore(p, changes, filled)).rejects.toThrow("cambiaron desde que abriste Configuración");
  expect(await loadStore(p)).toEqual(arrived);
  expect(await writes(p)).toBe(before);

  // What was not touched stays, and typing what arrived is not a conflict.
  expect(await saveStore(p, { name: "Óptica Fusionada" }, filled)).toEqual(arrived);
  await saveStore(p, { phone: "4495550111" }, arrived);
  expect(await saveStore(p, { name: "Otra" }, filled.name === arrived.name ? filled : arrived)).toEqual({ ...arrived, name: "Otra", phone: "4495550111" });
});

test("the address of the store reaches the other device, and two changes to it are a conflict", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await saveStore(a, { name: "Óptica Ficticia", address: "  Calle Ficticia 1  " });
  await syncAll([a, b]);
  expect(await loadStore(b)).toMatchObject({ address: "Calle Ficticia 1" });

  await saveStore(a, { address: "Calle Ficticia 2" });
  await saveStore(b, { address: "" });
  await sync(a);
  const { conflicts } = await sync(b);
  expect(conflicts.map((c) => c.key)).toEqual(["setting/store-address"]);
  await sync(b, choose(conflicts, conflicts[0]!.options.find((o) => !o.here)!.value));
  await syncAll([a, b]);
  for (const p of [a, b]) expect(await loadStore(p)).toMatchObject({ address: "Calle Ficticia 2" });
});

test("the brand reaches the other device, and two changes to it are one conflict, not a mix", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await saveStore(a, { name: "Óptica Ficticia", brand: brandOf("#7A3419", "dark"), phone: "449 555 0101" });
  await syncAll([a, b]);
  expect(await loadStore(b)).toEqual({ name: "Óptica Ficticia", brand: brandOf("#7A3419", "dark"), phone: "4495550101", timeZone: null, address: null });

  await saveStore(a, { brand: brandOf("#1E4D3B", "light") });
  await saveStore(b, { brand: brandOf("#5B1A2E", "dark") });
  await sync(a);
  const { conflicts } = await sync(b);
  expect(conflicts.map((c) => c.key)).toEqual(["setting/brand"]);
  const theirs = conflicts[0]!.options.find((o) => !o.here)!.value;
  await sync(b, choose(conflicts, theirs));
  await syncAll([a, b]);
  for (const p of [a, b]) expect(await loadStore(p)).toEqual({ name: "Óptica Ficticia", brand: brandOf("#1E4D3B", "light"), phone: "4495550101", timeZone: null, address: null });
});

/** The business data as a version 3 device leaves it: no new columns. */
const writeV3 = (p: Page, statements: string[]) =>
  p.evaluate(async (statements) => {
    for (const q of statements) await window.database.db.run(window.testApi.sql.raw(q));
  }, statements);
const openAt = (p: Page, version: number) =>
  p.evaluate(async (version) => {
    window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, version));
  }, version);
const bytesOf = (p: Page) => p.evaluate(async () => Array.from(await window.database.exportBytes()));
const history = (p: Page) =>
  p.evaluate(async () => {
    const rows = async (c: string) => (await window.database.db.values(window.testApi.sql.raw(c))) as unknown as (string | number)[][];
    return {
      vector: await rows("SELECT device, number FROM version ORDER BY device"),
      marks: await rows("SELECT key, device, number FROM mark ORDER BY key"),
      patients: await rows("SELECT id, name, phone FROM patient ORDER BY id"),
      payments: await rows("SELECT id, patient_id, cents, date FROM payment ORDER BY id"),
    };
  });
const details = async (p: Page, id: string) => (await snapshot(p)).patients.find((f) => f[0] === id)!.slice(1);
const change = (p: Page, id: string, changes: Record<string, string>) =>
  p.evaluate(async ({ id, changes }) => {
    const opened = (await window.testApi.patients.listPatients(window.database)).find((x) => x.id === id)!;
    return window.testApi.patients.updatePatient(window.database, id, opened, changes, "2026-12-23");
  }, { id, changes });

/** Two devices of an older version with the same patient and payment, and keys of the same store. */
async function pairAt(launch: Launch, version = 3) {
  const pages: Page[] = [];
  for (const name of ["phone", "computer"]) {
    const p = await withDatabase(await launch(name));
    await openAt(p, version);
    pages.push(p);
  }
  const [a, b] = pages as [Page, Page];
  await writeV3(a, [
    "INSERT INTO patient (id, name, phone) VALUES ('uno', 'Uno Ficticio', '4495550101')",
    "INSERT INTO patient (id, name, phone) VALUES ('dos', 'Dos Ficticio', '4495550102')",
    "INSERT INTO payment VALUES ('abono', 'uno', 500, '2026-12-23')",
  ]);
  await b.evaluate((bytes) => window.database.replace(new Uint8Array(bytes)), await bytesOf(a));
  const { code, file } = await a.evaluate(async (store) => {
    const r = await window.testApi.encryption.createKeys("contraseña ficticia", store);
    window.keys = r.keys;
    return { code: r.recoveryCode, file: Array.from(await window.testApi.encryption.encrypt(r.keys, await window.database.exportBytes())) };
  }, STORE);
  await openKeys(b, file, code);
  return [a, b] as const;
}
const upgrade = async (p: Page) => {
  await closeDb(p);
  expect(await openDb(p)).toBe("opened");
};

test("updating from version 3 keeps everything, writes nothing and two devices do not get conflicts", async ({ launch }) => {
  const [a, b] = await pairAt(launch);
  await writeV3(a, ["UPDATE patient SET name = 'Uno Corregido Ficticio' WHERE id = 'uno'"]);
  await writeV3(b, ["UPDATE patient SET phone = '4495550199' WHERE id = 'uno'"]);
  for (const p of [a, b]) {
    const before = await history(p);
    await upgrade(p);
    expect(await history(p)).toEqual(before);
    expect((await details(p, "dos")).slice(2)).toEqual(["", "", "", ""]);
  }
  expect(await importInto(a, await exportFrom(b))).toEqual({ changed: true, conflicts: [] });
  expect(await importInto(b, await exportFrom(a))).toEqual({ changed: true, conflicts: [] });
  expect(await snapshot(a)).toEqual(await snapshot(b));
  expect(await patientFields(a, "uno")).toEqual(["Uno Corregido Ficticio", "4495550199"]);
  expect(total(await snapshot(a))).toBe(500);
});

test("a version 3 backup merges without erasing the new fields that this device already has", async ({ launch }) => {
  const [a, b] = await pairAt(launch);
  await upgrade(a);
  await change(a, "uno", { email: "uno@ejemplo.com", birthDate: "2015-05-01", guardianName: "Tutora Ficticia", guardianPhone: "4495550103" });
  // b stays at version 3: it corrects a phone and registers someone.
  await writeV3(b, [
    "UPDATE patient SET phone = '4495550199' WHERE id = 'uno'",
    "INSERT INTO patient VALUES ('tres', 'Tres Ficticio', '4495550104')",
  ]);
  const old = await b.evaluate(async () => Array.from(await window.testApi.encryption.encrypt(window.keys, await window.database.exportBytes())));

  const expected = ["Uno Ficticio", "4495550199", "uno@ejemplo.com", "2015-05-01", "Tutora Ficticia", "4495550103"];
  expect(await importInto(a, old)).toEqual({ changed: true, conflicts: [] });
  expect(await details(a, "uno")).toEqual(expected);
  expect(await details(a, "tres")).toEqual(["Tres Ficticio", "4495550104", "", "", "", ""]);
  const after = await snapshot(a);
  expect(await importInto(a, old)).toEqual({ changed: false, conflicts: [] });
  expect(await snapshot(a)).toEqual(after);

  // When b updates, it receives them.
  await upgrade(b);
  expect(await importInto(b, await exportFrom(a))).toEqual({ changed: true, conflicts: [] });
  expect(await snapshot(b)).toEqual(await snapshot(a));
});

test("new fields from two devices both survive, and the same one asks once", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await syncAll([a, b]);

  await change(a, id, { email: "uno@ejemplo.com" });
  await change(b, id, { birthDate: "2015-05-01", guardianName: "Tutora Ficticia" });
  await syncAll([a, b]);
  for (const p of [a, b]) expect(await details(p, id)).toEqual([NAME, PHONE, "uno@ejemplo.com", "2015-05-01", "Tutora Ficticia", ""]);

  await change(a, id, { email: "a@ejemplo.com" });
  await change(b, id, { email: "b@ejemplo.com" });
  await sync(a);
  const r = await sync(b);
  expect(r.conflicts.map((c) => [c.key, c.options.map((o) => o.value)])).toEqual([[`patient/${id}/email`, ["a@ejemplo.com", "b@ejemplo.com"]]]);
  await sync(b, choose(r.conflicts, "a@ejemplo.com"));
  await syncAll([a, b]);
  expect(await snapshot(a)).toEqual(await snapshot(b));
  expect((await details(a, id))[2]).toBe("a@ejemplo.com");
  drive.checkPrivacy();
});

const eye = { sphere: "", cylinder: "", axis: "", addition: "", acuity: "" };
const examDraft = (changes: Partial<ExamDraft> = {}): ExamDraft => ({ date: "2026-12-23", right: eye, left: eye, pupillaryDistance: "62", notes: "", ...changes });
const addExam = (p: Page, patientId: string, draft: ExamDraft) =>
  p.evaluate(({ patientId, draft }) => window.testApi.exams.createExam(window.database, patientId, draft, "2026-12-23"), { patientId, draft });
const changeExam = (p: Page, opened: Exam, draft: ExamDraft) =>
  p.evaluate(({ opened, draft }) => window.testApi.exams.updateExam(window.database, opened.id, opened, draft, "2026-12-23"), { opened, draft });
const examsOf = (p: Page, patientId: string) => p.evaluate(async (id) => (await window.testApi.exams.listExams(window.database, id)).exams, patientId);
const examRows = (p: Page) =>
  p.evaluate(async () => (await window.database.db.values(window.testApi.sql`SELECT id, patient_id, data FROM exam ORDER BY id`)) as unknown as string[][]);

test("updating from version 4 keeps the rows, writes nothing and two devices do not get conflicts", async ({ launch }) => {
  const [a, b] = await pairAt(launch, 4);
  await writeV3(a, ["UPDATE patient SET name = 'Uno Corregido Ficticio' WHERE id = 'uno'"]);
  await writeV3(b, ["UPDATE patient SET email = 'uno@ejemplo.com' WHERE id = 'uno'"]);
  for (const p of [a, b]) {
    const before = await history(p);
    await upgrade(p);
    expect(await history(p)).toEqual(before);
    expect(await examRows(p)).toEqual([]);
  }
  expect(await importInto(a, await exportFrom(b))).toEqual({ changed: true, conflicts: [] });
  expect(await importInto(b, await exportFrom(a))).toEqual({ changed: true, conflicts: [] });
  expect(await snapshot(a)).toEqual(await snapshot(b));
  expect((await details(a, "uno")).slice(0, 3)).toEqual(["Uno Corregido Ficticio", "4495550101", "uno@ejemplo.com"]);
  expect(total(await snapshot(a))).toBe(500);
});

test("a version 4 backup still merges with a device that already has exams", async ({ launch }) => {
  const [a, b] = await pairAt(launch, 4);
  await upgrade(a);
  const exam = await addExam(a, "uno", examDraft());
  await writeV3(b, [
    "UPDATE patient SET phone = '4495550199' WHERE id = 'uno'",
    "INSERT INTO patient (id, name, phone) VALUES ('tres', 'Tres Ficticio', '4495550104')",
  ]);
  const old = await b.evaluate(async () => Array.from(await window.testApi.encryption.encrypt(window.keys, await window.database.exportBytes())));
  expect(await importInto(a, old)).toEqual({ changed: true, conflicts: [] });
  expect(await importInto(a, old)).toEqual({ changed: false, conflicts: [] });
  expect(await examsOf(a, "uno")).toEqual([exam]);
  expect((await snapshot(a)).patients).toHaveLength(3);

  await upgrade(b);
  expect(await importInto(b, await exportFrom(a))).toEqual({ changed: true, conflicts: [] });
  expect(await examsOf(b, "uno")).toEqual([exam]);
  expect(await snapshot(b)).toEqual(await snapshot(a));
});

test("exams of two devices merge, with a new patient too, and a failure applies nothing", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await syncAll([a, b]);

  await addExam(a, id, examDraft({ notes: "secreto de a" }));
  await addExam(b, id, examDraft({ date: "2026-01-05", notes: "secreto de b" }));
  const newcomer = await addPatient(a);
  const exam = await addExam(a, newcomer, examDraft());

  const file = await exportFrom(a);
  const before = await snapshot(b);
  const rows = await examRows(b);
  // Writing the exams fails after the patients were already written.
  await b.evaluate((id) => window.database.db.run(window.testApi.sql.raw(`CREATE TEMP TRIGGER boom BEFORE INSERT ON exam WHEN NEW.patient_id <> '${id}' BEGIN SELECT RAISE(ABORT, 'boom'); END`)), id);
  const message = await b.evaluate(
    (file) => window.testApi.backup.importFile({ database: window.database, keys: window.keys, file: new Uint8Array(file) }).then(() => "ok", (e: Error) => e.message),
    file,
  );
  expect(message).toBe("No se pudieron unir los exámenes; no se cambió nada.");
  expect(await snapshot(b)).toEqual(before);
  expect(await examRows(b)).toEqual(rows);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`DROP TRIGGER boom`));

  await syncAll([a, b]);
  expect(await examRows(b)).toEqual(await examRows(a));
  expect(await examRows(a)).toHaveLength(3);
  expect(await examsOf(b, id)).toHaveLength(2);
  expect(await examsOf(b, newcomer)).toEqual([exam]);
  expect(await snapshot(a)).toEqual(await snapshot(b));
  drive.checkPrivacy();
});

test("the same exam changed on two devices is one conflict with whole prescriptions, never a mix", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  const opened = await addExam(a, id, examDraft());
  await syncAll([a, b]);

  // Different fields on each side: a field by field merge would join them.
  const fromA = await changeExam(a, opened, examDraft({ right: { ...eye, sphere: "-2.25" } }));
  const fromB = await changeExam(b, opened, examDraft({ left: { ...eye, cylinder: "-1.00", axis: "90" } }));
  await sync(a);
  const { conflicts } = await sync(b);
  expect(conflicts.map((c) => c.key)).toEqual([`exam/${id}/${opened.id}`]);
  const whole = (e: Exam) => ({ date: e.date, right: e.right, left: e.left, pupillaryDistance: e.pupillaryDistance, notes: e.notes });
  const options = conflicts[0]!.options;
  expect(options.map((o) => JSON.parse(o.value))).toEqual(expect.arrayContaining([whole(fromA), whole(fromB)]));
  expect(options).toHaveLength(2);
  expect(await examsOf(b, id)).toEqual([fromB]);

  await sync(b, choose(conflicts, options.find((o) => !o.here)!.value));
  await syncAll([a, b]);
  for (const p of [a, b]) expect(await examsOf(p, id)).toEqual([fromA]);
  expect(await examRows(a)).toEqual(await examRows(b));
  drive.checkPrivacy();
});

test("two devices sync through the Google Drive client, against a simulated Google", async ({ launch }) => {
  const google = new SimulatedDrive();
  google.pageSize = 1;
  const [a, b] = (await team(launch, new FakeDrive(), ["phone", "computer"])).pages as [Page, Page];
  for (const p of [a, b]) {
    await p.context().route("https://www.googleapis.com/**", google.route);
    await p.evaluate((token) => {
      window.drive = window.testApi.createDrive({ token: () => token });
    }, google.token);
  }
  const id = await addPatient(a);
  await addPayment(a, id, 100);
  expect(await sync(a)).toMatchObject({ uploaded: true, notices: [] });
  expect(await sync(b)).toMatchObject({ comparison: "drive", changed: true });
  await addPayment(a, id, 20);
  await addPayment(b, id, 3);
  await syncAll([a, b]);
  expect(total(await snapshot(a))).toBe(123);
  expect(await snapshot(a)).toEqual(await snapshot(b));
  expect(google.folders()).toHaveLength(1);
  const uploaded = [...google.files.values()].filter((f) => f.mimeType !== google.folders()[0]!.mimeType);
  expect(uploaded.length).toBeGreaterThan(1);
  for (const f of uploaded) {
    expect(f.parents).toEqual([google.folders()[0]!.id]);
    for (const forbidden of [NAME, PHONE, "SQLite format 3"]) expect(f.bytes.includes(forbidden)).toBe(false);
  }
});

/** The automatic backup of a device, with a short pause. */
const startSession = (p: Page) =>
  p.evaluate(() => {
    window.session = window.testApi.backup.createBackupSession({ database: window.database, drive: window.drive, keys: window.keys, permitted: () => true, forget: () => {}, pause: 100 });
    window.stop = window.session.start();
  });
const sessionState = (p: Page) =>
  p.evaluate(() => {
    const { pending, busy, error, newer, last } = window.session.status();
    return { pending, busy, failed: !!error, both: newer?.both, saved: !!last };
  });
const settled = (p: Page, expected: object) => expect.poll(() => sessionState(p)).toMatchObject({ busy: false, ...expected });

test("each change uploads by itself; one saved while uploading goes in another upload", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await startSession(a);
  const id = await addPatient(a);
  await settled(a, { pending: false, saved: true });
  expect(drive.received).toHaveLength(1);

  drive.latency = 400;
  await addPayment(a, id, 1);
  await expect.poll(async () => (await sessionState(a)).busy).toBe(true);
  await addPayment(a, id, 2);
  await expect.poll(() => drive.received.length, { timeout: 15_000 }).toBeGreaterThan(1);
  await settled(a, { pending: false });
  drive.latency = 0;
  await sync(b);
  expect(total(await snapshot(b))).toBe(3);
  drive.checkPrivacy();
});

test("a failed upload stays pending, does not retry by itself and goes with the next change", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a] = (await team(launch, drive, ["phone"])).pages as [Page];
  await startSession(a);
  drive.failures.upload = "error";
  const id = await addPatient(a);
  await settled(a, { failed: true, pending: true, saved: false });
  // Trying writes the upload counter: that alone must not start another round.
  const counter = () => a.evaluate(async () => Number(((await window.database.db.values(window.testApi.sql`SELECT uploaded FROM local`)) as unknown as number[][])[0]![0]));
  const tries = await counter();
  await a.waitForTimeout(800);
  expect(await counter()).toBe(tries);
  drive.failures = {};
  await addPayment(a, id, 5);
  await settled(a, { failed: false, pending: false, saved: true });
});

test("a merge whose upload fails is still applied, with its new password, and does not count as a backup", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await syncAll([a, b]);
  await a.evaluate(async (current) => {
    window.keys = await window.testApi.backup.changeBackupPassword({ database: window.database, keys: window.keys, current: { password: current }, next: "contraseña nueva ficticia" });
  }, PASSWORD);
  await addPatient(a, undefined, "Fulana Ficticia");
  await sync(a);
  await startSession(b);
  const run = (choices?: Choices) => b.evaluate(
    (choices) => window.session.run((context) => window.testApi.backup.sync({ ...context, choices })).then(
      (r) => ({ changed: r.changed, conflicts: r.conflicts, failure: (r.failure as Error | undefined)?.message }),
      (e: Error) => ({ rejected: e.message }),
    ),
    choices,
  );

  drive.failures.upload = "error";
  expect(await run()).toEqual({ changed: true, conflicts: [], failure: "no network on upload" });
  expect((await snapshot(b)).patients).toHaveLength(2);
  const password = (p: Page) => p.evaluate(() => Array.from(window.keys.password));
  expect(await b.evaluate(() => Array.from(window.session.keys().password))).toEqual(await password(a));
  await settled(b, { failed: true, pending: true, saved: false });
  // With nothing merged, the failure is only a failure.
  expect(await run()).toEqual({ rejected: "no network on upload" });

  // Keeping what is here applies the choice although no data changes: it is not asked again.
  await edit(a, id, { phone: "449-555-0111" });
  drive.failures = {};
  await sync(a);
  await edit(b, id, { phone: "449-555-0222" });
  const { conflicts } = (await run()) as { conflicts: Conflict[] };
  expect(conflicts).toHaveLength(1);
  drive.failures.upload = "error";
  expect(await run(choose(conflicts, "449-555-0222"))).toEqual({ changed: false, conflicts: [], failure: "no network on upload" });

  drive.failures = {};
  expect(await run()).toMatchObject({ conflicts: [], failure: undefined });
  await settled(b, { failed: false, pending: false, saved: true });
});

test("with something newer in Drive it uploads its own changes without merging them", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await addPatient(a);
  await sync(a);
  await startSession(b);
  await addPatient(b, undefined, "Fulana Ficticia");
  await settled(b, { both: true, pending: false });
  expect((await snapshot(b)).patients).toHaveLength(1);
  expect(drive.of(await identity(b))).toHaveLength(1);

  // Asking by hand with nothing of its own to lose changes nothing either, and uploads nothing.
  const uploads = drive.received.length;
  const r = await a.evaluate(async () => window.testApi.backup.backUp({ database: window.database, drive: window.drive, keys: window.keys }));
  expect(r).toMatchObject({ newer: { both: false }, uploaded: false });
  expect((await snapshot(a)).patients).toHaveLength(1);
  expect(drive.received).toHaveLength(uploads);
});

test("looking by hand also uploads its own changes when both sides changed, without merging", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await addPatient(a);
  await sync(a);
  await addPatient(b, undefined, "Fulana Ficticia");
  expect(await look(b)).toMatchObject({ comparison: "both", newer: { both: true }, uploaded: true });
  expect(drive.of(await identity(b))).toHaveLength(1);
  expect((await snapshot(b)).patients).toHaveLength(1);
  // Again with nothing new: nothing else goes up.
  expect(await look(b)).toMatchObject({ uploaded: false });
});

test("without being able to store since when, changes without backup warn at once", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a] = (await team(launch, drive, ["phone"])).pages as [Page];
  drive.failures.upload = "error";
  await a.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await startSession(a);
  const warned = () => a.evaluate(() => { const { overdue, unstored } = window.session.status(); return { overdue, unstored }; });
  await expect.poll(warned).toEqual({ overdue: false, unstored: true });
  await addPatient(a);
  await expect.poll(warned).toEqual({ overdue: true, unstored: true });
  drive.failures = {};
  await addPatient(a);
  await expect.poll(warned).toEqual({ overdue: false, unstored: true });
});

test("after stopping, which is locking, nothing else is uploaded or merged", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await addPatient(b);
  await sync(b);
  await startSession(a);
  drive.latency = 300;
  const merging = a.evaluate(() =>
    window.session.run((context) => window.testApi.backup.sync(context)).then(() => "done", (e: { code: string }) => e.code));
  await a.waitForTimeout(100);
  await a.evaluate(() => window.stop());
  expect(await merging).toBe("cancelled");
  await addPatient(a);
  await a.waitForTimeout(800);
  expect(drive.received).toHaveLength(1);
  expect((await snapshot(a)).patients).toHaveLength(1);
});

test("what this device remembers of its backups stays on it", async ({ launch }) => {
  const drive = new FakeDrive();
  const { pages, code } = await team(launch, drive, ["phone", "computer"]);
  const [a, b] = pages as [Page, Page];
  await startSession(a);
  await a.evaluate(() => window.session.connected());
  await addPatient(a);
  await settled(a, { pending: false, saved: true });
  const remembered = (p: Page) => p.evaluate((store) => window.testApi.readDeviceState(store), STORE);
  expect(await remembered(a)).toMatchObject({ connected: true, last: { time: expect.any(String) } });

  // Neither by merging nor by opening the backup as the whole database.
  const file = await exportFrom(a);
  await importInto(b, file);
  expect(await remembered(b)).toEqual({});
  await b.evaluate(
    async ({ file, code }) => window.database.replace((await window.testApi.encryption.openBackup(new Uint8Array(file), { recoveryCode: code })).content),
    { file, code },
  );
  expect(await remembered(b)).toEqual({});
  await startSession(b);
  await settled(b, { pending: true, saved: false });
});

const lastMerge = (p: Page) => p.evaluate(() => window.testApi.backup.lastMerge(window.database));
/** Undoes that merge; returns "undone" or the error message. */
const undoLast = (p: Page, name: string, first = true) =>
  p.evaluate(async ({ name, first }) => {
    try {
      window.keys = (await window.testApi.backup.undoMerge({ database: window.database, drive: window.drive, keys: window.keys, name, first })).keys;
      return "undone";
    } catch (e) {
      return (e as Error).message;
    }
  }, { name, first });

test("undoing the last merge backs up first, can be done once and Drive gives everything back", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await addPayment(a, id, 100);
  await sync(a);
  await addPatient(b, undefined, "Fulana Ficticia");
  const before = await snapshot(b);
  expect(await lastMerge(b)).toBeUndefined();
  const start = Date.now();
  await sync(b);
  const merge = (await lastMerge(b))!;
  expect(merge.otherPassword).toBe(false);
  expect(Date.parse(merge.time)).toBeGreaterThanOrEqual(start);
  expect(Date.parse(merge.time)).toBeLessThanOrEqual(Date.now());
  await addPayment(b, id, 23);
  const full = await snapshot(b);

  // The upload fails, or is left cut: nothing is undone.
  for (const failure of [{ upload: "error" }, { upload: "truncate" }, { list: "error" }] as const) {
    drive.failures = failure;
    expect(await undoLast(b, merge.name)).not.toBe("undone");
    expect(await snapshot(b)).toEqual(full);
  }
  drive.failures = {};
  const uploads = drive.received.length;
  expect(await undoLast(b, merge.name)).toBe("undone");
  expect(drive.received).toHaveLength(uploads + 1);
  expect(await snapshot(b)).toEqual(before);
  // What was here stays in the device too.
  expect((await copies(b)).filter((n) => n.startsWith("/copy-before-replace-"))).toHaveLength(1);

  // What is captured now is safe from undoing the same thing again.
  expect(await lastMerge(b)).toBeUndefined();
  const later = await addPatient(b, undefined, "Mengana Ficticia");
  const kept = await snapshot(b);
  expect(await undoLast(b, merge.name)).toBe("Esa unión ya no se puede deshacer; no se cambió nada.");
  expect(await snapshot(b)).toEqual(kept);

  // Looking offers it again without merging; accepting brings everything back.
  expect(await look(b)).toMatchObject({ newer: { both: false } }); // the refused attempt already backed up what is here
  expect(await snapshot(b)).toEqual(kept);
  expect(await sync(b)).toMatchObject({ changed: true, conflicts: [] });
  const again = await snapshot(b);
  expect(total(again)).toBe(123);
  expect(again.patients.map((p) => p[0])).toContain(later);
  expect(again.patients).toHaveLength(3);
  expect((await lastMerge(b))!.name).not.toBe(merge.name);
  drive.checkPrivacy();
});

test("undoing with only Drive ahead uploads nothing, and what was here is in Drive", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  await sync(a);
  await sync(b);
  await addPayment(b, id, 7);
  await sync(b);
  await sync(a);
  await addPayment(a, id, 1);
  await sync(a);
  const uploads = drive.received.length;
  expect(await undoLast(b, (await lastMerge(b))!.name)).toBe("undone");
  expect(drive.received).toHaveLength(uploads);
  expect((await snapshot(b)).patients).toEqual([]);
  await sync(b);
  expect(total(await snapshot(b))).toBe(8);
});

test("an undo that fails halfway or is cut by closing changes nothing, and can be tried again", async ({ launch }) => {
  const drive = new FakeDrive();
  const breakable: Launch = async (name) => {
    const context = await launch(name);
    if (name === "computer") await breakableDisk(context);
    return context;
  };
  const [a, b] = (await team(breakable, drive, ["phone", "computer"])).pages as [Page, Page];
  // Enough volume for several writes to the file.
  for (let i = 0; i < 5; i++) await addPatient(b, undefined, "x".repeat(50_000));
  const before = await snapshot(b);
  await addPatient(a);
  await importInto(b, await exportFrom(a));
  const { name } = (await lastMerge(b))!;
  await addPatient(b, undefined, "Fulana Ficticia");
  const full = await snapshot(b);
  const device = await identity(b);

  // The incoming file, and the database itself after some pages were already written.
  for (const [file, after] of [["", 0], ["/database.sqlite3", 2]] as const) {
    await breakDisk(b, file, after);
    expect(await undoLast(b, name, false)).toContain("no se cambió nada");
    await breakDisk(b);
    expect(await snapshot(b)).toEqual(full);
    expect(await identity(b)).toBe(device);
    expect((await lastMerge(b))!.name).toBe(name);
  }
  await closeDb(b);
  expect(await openDb(b)).toBe("opened");
  expect(await snapshot(b)).toEqual(full);
  expect(await undoLast(b, name, false)).toBe("undone");
  expect(await snapshot(b)).toEqual(before);
});

test("only a merge that is here can be undone: not one that failed, a migration or a replacement", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await addPatient(a);
  await addPatient(b, undefined, "Fulana Ficticia");
  const file = await exportFrom(a);
  // It fails after its copy was made.
  await b.evaluate(() => window.database.db.run(window.testApi.sql`CREATE TEMP TRIGGER boom BEFORE INSERT ON patient BEGIN SELECT RAISE(ABORT, 'boom'); END`));
  expect(await importInto(b, file)).toHaveProperty("error");
  await b.evaluate(() => window.database.db.run(window.testApi.sql`DROP TRIGGER boom`));
  expect(await copies(b)).toEqual([]);
  expect(await lastMerge(b)).toBeUndefined();

  await a.evaluate(async () => window.database.replace(await window.database.exportBytes()));
  await closeDb(a);
  expect(await openDb(a, ["CREATE TABLE extra (id INTEGER) STRICT"])).toBe("opened");
  expect(await copies(a)).toEqual([expect.stringContaining("/copy-before-migrate-"), expect.stringContaining("/copy-before-replace-")]);
  expect(await lastMerge(a)).toBeUndefined();
});

/** Imports, from now on failing when it writes a patient. */
const failingImport = async (p: Page, file: number[]) => {
  await p.evaluate(() => window.database.db.run(window.testApi.sql`CREATE TEMP TRIGGER boom BEFORE INSERT ON patient BEGIN SELECT RAISE(ABORT, 'boom'); END`));
  expect(await importInto(p, file)).toHaveProperty("error");
  await p.evaluate(() => window.database.db.run(window.testApi.sql`DROP TRIGGER boom`));
};

test("a merge that fails halfway does not take away the undo of the previous one", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await addPatient(a);
  await addPatient(b, undefined, "Fulana Ficticia");
  const before = await snapshot(b);
  await importInto(b, await exportFrom(a));
  const { name } = (await lastMerge(b))!;

  await addPatient(a, undefined, "Mengana Ficticia");
  await failingImport(b, await exportFrom(a));
  expect(await copies(b)).toEqual([name]);
  expect((await lastMerge(b))!.name).toBe(name);
  expect(await undoLast(b, name, false)).toBe("undone");
  expect(await snapshot(b)).toEqual(before);
});

test("copies left by interrupted merges do not hide the last one, and the next merge removes them", async ({ launch }) => {
  const drive = new FakeDrive();
  const initialTeam = await team(launch, drive, ["phone", "computer"]);
  const [a, b] = initialTeam.pages as [Page, Page];
  await addPatient(a);
  await importInto(b, await exportFrom(a));
  const { name: first } = (await lastMerge(b))!;

  // Closed after the copy of the next merge and before it got in.
  await addPatient(a, undefined, "Fulana Ficticia");
  const file = await exportFrom(a);
  await b.evaluate((file) => {
    const slow: typeof window.database = {
      ...window.database,
      withCopy: (work) =>
        window.database.withCopy((tx, copy) =>
          work(tx, async () => {
            await copy();
            window.halfway = true;
            await new Promise(() => {});
          })),
    };
    void window.testApi.backup.importFile({ database: slow, keys: window.keys, file: new Uint8Array(file) });
  }, file);
  await b.waitForFunction(() => window.halfway);
  await b.context().close();
  const other = await withDatabase(await launch("computer"));
  expect(await openDb(other)).toBe("opened");
  await openKeys(other, initialTeam.file, initialTeam.code);
  expect(await copies(other)).toHaveLength(2);
  expect((await lastMerge(other))!.name).toBe(first);

  // The merge gets in but the cleanup after it fails: it still counts, and it is the one to undo.
  await other.evaluate(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: { op: string }) {
      post.call(this, message.op === "settleCopy" ? { ...message, op: "broken" } : message);
    } as typeof post;
  });
  expect(await importInto(other, file)).toEqual({ changed: true, conflicts: [] });
  const left = await copies(other);
  expect(left).toHaveLength(3);
  expect((await lastMerge(other))!.name).toBe(left.at(-1));

  await closeDb(other);
  await other.reload();
  await other.waitForFunction(() => !!window.testApi);
  expect(await openDb(other)).toBe("opened");
  await openKeys(other, initialTeam.file, initialTeam.code);
  await addPatient(a, undefined, "Mengana Ficticia");
  expect(await importInto(other, await exportFrom(a))).toEqual({ changed: true, conflicts: [] });
  expect(await copies(other)).toEqual([(await lastMerge(other))!.name]);
});

test("undoing a merge that changed the password brings back the previous one", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await a.evaluate(() => window.database.db.transaction((tx) => window.testApi.backup.saveBackupPassword(tx, window.keys)));
  await syncAll([a, b]);
  await a.evaluate(async (current) => {
    window.keys = await window.testApi.backup.changeBackupPassword({ database: window.database, keys: window.keys, current: { password: current }, next: "contraseña nueva ficticia" });
  }, PASSWORD);
  await sync(a);
  await sync(b);
  const opens = (file: number[], password: string) =>
    b.evaluate(({ file, password }) => window.testApi.encryption.openBackup(new Uint8Array(file), { password }).then(() => true, () => false), { file, password });
  expect(await opens(await exportFrom(b), PASSWORD)).toBe(false);

  const merge = (await lastMerge(b))!;
  expect(merge.otherPassword).toBe(true);
  expect(await undoLast(b, merge.name)).toBe("undone");
  // The keys in memory and the ones of the next unlock are the same.
  expect(await b.evaluate(async () => {
    const stored = (await window.testApi.backup.readBackupPassword(window.database))!;
    return stored.join() === window.keys.password.join();
  })).toBe(true);
  expect(await opens(await exportFrom(b), PASSWORD)).toBe(true);
  expect(await opens(await exportFrom(b), "contraseña nueva ficticia")).toBe(false);
});

test("after undoing, the automatic backup uploads what is captured and never merges", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await addPatient(a);
  await sync(a);
  await addPatient(b, undefined, "Fulana Ficticia");
  await sync(b);
  await startSession(b);
  await addPatient(b, undefined, "Mengana Ficticia");
  await settled(b, { pending: false, saved: true });

  const { name } = (await lastMerge(b))!;
  await b.evaluate((name) => window.session.run((context) => window.testApi.backup.undoMerge({ ...context, name, first: true })), name);
  // Everything here is backed up, and what was undone is not offered by itself.
  expect(await sessionState(b)).toEqual({ pending: false, busy: false, failed: false, both: undefined, saved: true });
  const uploads = drive.received.length;
  await b.waitForTimeout(800);
  expect(drive.received).toHaveLength(uploads);
  expect((await snapshot(b)).patients).toHaveLength(1);

  await addPatient(b, undefined, "Perengana Ficticia");
  await settled(b, { pending: false, both: true });
  expect(drive.of(await identity(b))).toHaveLength(1);
  expect((await snapshot(b)).patients.map((p) => p[1]).sort()).toEqual(["Fulana Ficticia", "Perengana Ficticia"]);
});

const voidExam = (p: Page, opened: Exam) => p.evaluate((opened) => window.testApi.exams.voidExam(window.database, opened.id, opened), opened);

test("an exam voided on one device reaches the other as voided", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addPatient(a);
  const opened = await addExam(a, id, examDraft());
  await syncAll([a, b]);

  const voided = await voidExam(a, opened);
  await syncAll([a, b]);
  for (const p of [a, b]) expect(await examsOf(p, id)).toEqual([voided]);
  expect(await examRows(a)).toEqual(await examRows(b));
});

for (const keeps of ["voided", "corrected"] as const)
  test(`an exam voided on one device and corrected on the other is one conflict: the ${keeps} one can stay`, async ({ launch }) => {
    const drive = new FakeDrive();
    const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
    const id = await addPatient(a);
    const opened = await addExam(a, id, examDraft());
    await syncAll([a, b]);

    const voided = await voidExam(a, opened);
    const corrected = await changeExam(b, opened, examDraft({ notes: "Corregido ficticio" }));
    await sync(a);
    const { conflicts } = await sync(b);
    expect(conflicts.map((c) => c.key)).toEqual([`exam/${id}/${opened.id}`]);
    const options = conflicts[0]!.options;
    const whole = ({ id: _id, patientId: _patientId, ...exam }: Exam) => exam;
    expect(options.map((o) => JSON.parse(o.value))).toEqual(expect.arrayContaining([whole(voided), whole(corrected)]));
    expect(options).toHaveLength(2);

    const stays = keeps === "voided" ? voided : corrected;
    await sync(b, choose(conflicts, options.find((o) => ("voided" in JSON.parse(o.value)) === (keeps === "voided"))!.value));
    await syncAll([a, b]);
    for (const p of [a, b]) expect(await examsOf(p, id)).toEqual([stays]);
    expect(await examRows(a)).toEqual(await examRows(b));
  });

const PRODUCT = { sku: "AR-01", category: "", description: "Armazón ficticio", model: "", cost: null as number | null, price: 50000, minimum: 0, active: true };
const addProduct = (p: Page, initial = 0, changes: Partial<typeof PRODUCT> = {}) =>
  p.evaluate(
    async ({ data, initial }) => (await window.testApi.inventory.createProduct(window.database, data, "2026-12-23", initial)).id,
    { data: { ...PRODUCT, ...changes }, initial },
  );
const editProduct = (p: Page, id: string, price: number) =>
  p.evaluate(async ({ id, price }) => {
    const { product } = await window.testApi.inventory.readProduct(window.database, id);
    await window.testApi.inventory.updateProduct(window.database, id, product, { ...product, price });
  }, { id, price });
const enter = (p: Page, productId: string, quantity: number) =>
  p.evaluate(async (v) => void (await window.testApi.inventory.recordMovement(window.database, { ...v, kind: "Entrada" }, "2026-12-23")), { productId, quantity });
const stock = async (p: Page) =>
  (await p.evaluate(() => window.testApi.inventory.listProducts(window.database))).products.map((x) => [x.id, x.price, x.stock]).sort();
const inventoryRows = (p: Page) =>
  p.evaluate(async () => {
    const rows = async (c: string) => (await window.database.db.values(window.testApi.sql.raw(c))) as unknown as (string | number)[][];
    return { products: await rows("SELECT * FROM product ORDER BY id"), movements: await rows("SELECT * FROM stock_movement ORDER BY id") };
  });

test("updating from version 5 keeps everything, writes nothing and an old backup still imports", async ({ launch }) => {
  const [a, b] = await pairAt(launch, 5);
  const old = await b.evaluate(async () => Array.from(await window.testApi.encryption.encrypt(window.keys, await window.database.exportBytes())));
  const before = await history(a);
  await upgrade(a);
  expect(await history(a)).toEqual(before);
  expect(await inventoryRows(a)).toEqual({ products: [], movements: [] });
  const id = await addProduct(a, 2);
  expect(await importInto(a, old)).toEqual({ changed: false, conflicts: [] });
  expect(await stock(a)).toEqual([[id, 50000, 2]]);
});

test("products and movements of two devices are merged, and the same file twice changes nothing", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addProduct(a, 5);
  await syncAll([a, b]);
  await enter(a, id, 2);
  await enter(b, id, 3);
  const second = await addProduct(b, 1, { sku: "AR-02" });
  await syncAll([a, b]);
  for (const p of [a, b]) expect(await stock(p)).toEqual([[id, 50000, 10], [second, 50000, 1]].sort());
  expect(await inventoryRows(a)).toEqual(await inventoryRows(b));

  await enter(b, id, 1);
  const file = await exportFrom(b);
  expect(await importInto(a, file)).toEqual({ changed: true, conflicts: [] });
  const after = await fingerprint(a);
  expect(await importInto(a, file)).toEqual({ changed: false, conflicts: [] });
  expect(await fingerprint(a)).toBe(after);
  drive.checkPrivacy();
});

test("two changes to the same product ask which one stays, keeping the movements of both", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addProduct(a, 5);
  await syncAll([a, b]);
  await editProduct(a, id, 60000);
  await editProduct(b, id, 70000);
  await enter(a, id, 1);
  await sync(a);
  const before = await inventoryRows(b);
  const { conflicts } = await sync(b);
  expect(conflicts.map((c) => c.key)).toEqual([`product/${id}`]);
  expect(await inventoryRows(b)).toEqual(before);
  await sync(b, choose(conflicts, conflicts[0]!.options.find((o) => !o.here)!.value));
  await syncAll([a, b]);
  for (const p of [a, b]) expect(await stock(p)).toEqual([[id, 60000, 6]]);
});

test("a movement that cannot be written, or with the same id and other data, changes nothing", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const id = await addProduct(a);
  await syncAll([a, b]);
  const move = (p: Page, quantity: number) =>
    p.evaluate(
      async (v) => void (await window.database.db.run(window.testApi.sql`INSERT INTO stock_movement VALUES ('same', ${v.id}, ${v.quantity}, 'Entrada', '2026-12-23', NULL, '')`)),
      { id, quantity },
    );
  // The file brings a new product and then the movement: neither gets in.
  await addProduct(a, 1, { sku: "AR-02" });
  await move(a, 1);
  const file = await exportFrom(a);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`CREATE TEMP TRIGGER boom BEFORE INSERT ON stock_movement BEGIN SELECT RAISE(ABORT, 'boom'); END`));
  const before = await fingerprint(b);
  const message = await b.evaluate(
    (file) => window.testApi.backup.importFile({ database: window.database, keys: window.keys, file: new Uint8Array(file) }).then(() => "ok", (e: Error) => e.message),
    file,
  );
  expect(message).toBe("No se pudieron unir los movimientos de inventario; no se cambió nada.");
  expect(await fingerprint(b)).toBe(before);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`DROP TRIGGER boom`));

  await move(b, 2);
  const unchanged = await fingerprint(b);
  const mismatch = await b.evaluate(
    (file) => window.testApi.backup.importFile({ database: window.database, keys: window.keys, file: new Uint8Array(file) }).then(() => "ok", (e: Error) => e.message),
    file,
  );
  expect(mismatch).toBe("Un mismo movimiento de inventario aparece con datos distintos; no se cambió nada.");
  expect(await fingerprint(b)).toBe(unchanged);
});

const importOf = (p: Page, skus: string[]) =>
  p.evaluate(async (skus) => {
    const rows = skus.map((sku, i) => ({
      row: i + 4, state: "doubtful" as const, importable: true, stock: 2, reasons: [],
      draft: { sku, category: "", description: `Producto ficticio ${sku}`, model: "", cost: null, price: null, minimum: 0, active: true },
    }));
    return window.testApi.inventory.importProducts(window.database, rows, "2026-12-23");
  }, skus);

test("what was imported reaches the other device once, and importing it there adds nothing", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  expect(await importOf(a, ["F-1", "F-2"])).toEqual({ added: 2, skipped: 0 });
  await syncAll([a, b]);
  expect(await importOf(b, ["F-1", "F-2"])).toEqual({ added: 0, skipped: 2 });
  await syncAll([a, b]);
  expect((await stock(b)).map((p) => p[2])).toEqual([2, 2]);
  expect(await inventoryRows(a)).toEqual(await inventoryRows(b));
  drive.checkPrivacy();
});

test("an import is not offered as a merge to undo, and leaves the undo of the last merge", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await importOf(b, ["F-0"]);
  expect(await lastMerge(b)).toBeUndefined();
  await addPatient(a);
  await importInto(b, await exportFrom(a));
  const { name } = (await lastMerge(b))!;
  const before = await inventoryRows(b);

  await importOf(b, ["F-1"]);
  await importOf(b, ["F-2"]);
  expect((await lastMerge(b))!.name).toBe(name);
  expect((await copies(b)).map((n) => n.split("-")[2])).toEqual(["import", "merge"]);
  expect(await undoLast(b, name, false)).toBe("undone");
  expect((await snapshot(b)).patients).toEqual([]);
  // Undoing goes back to before the merge, so what was imported after it goes too.
  expect(await inventoryRows(b)).toEqual(before);
});

const newSale = (p: Page, productId: string, id: string = crypto.randomUUID(), paid = 0) =>
  p.evaluate(
    async ({ productId, id, paid }) =>
      window.testApi.sales.createSale(window.database, { id, lines: [{ productId, quantity: 1 }], ...(paid && { payment: { cents: paid, method: "Efectivo" as const } }) }, "2026-12-23"),
    { productId, id, paid },
  );
const salesOf = (p: Page) => p.evaluate(async () => (await window.testApi.sales.listSales(window.database, "2026-12-23")).sales);
const stocks = async (p: Page) => (await stock(p)).map((x) => x[2]);
const charge = (p: Page, saleId: string, cents: number) =>
  p.evaluate(async (v) => void (await window.testApi.sales.addPayment(window.database, { id: crypto.randomUUID(), ...v, method: "Efectivo" }, "2026-12-23")), { saleId, cents });
const work = (p: Page, saleId: string, laboratory: string) =>
  p.evaluate(async ({ saleId, laboratory }) => {
    const { sales } = window.testApi;
    const { sale } = await sales.readSale(window.database, saleId, "2026-12-23");
    await sales.updateProgress(window.database, saleId, sale.progress, { ...sale.progress, laboratory }, "2026-12-23");
  }, { saleId, laboratory });
const saleRows = (p: Page) =>
  p.evaluate(async () => {
    const rows = async (c: string) => (await window.database.db.values(window.testApi.sql.raw(c))) as unknown as (string | number)[][];
    return Promise.all(["sale", "sale_progress", "sale_return", "payment"].map((t) => rows(`SELECT * FROM ${t} ORDER BY id`)));
  });

test("two devices sell the last unit and both charge: the stock shows -1 and the payments add up", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const product = await addProduct(a, 1);
  const first = await newSale(a, product, crypto.randomUUID(), 100);
  await syncAll([a, b]);
  await charge(a, first.id, 1000);
  await charge(b, first.id, 2000);
  await syncAll([a, b]);
  for (const p of [a, b]) expect((await salesOf(p))[0]).toMatchObject({ paid: 3100, owed: 46900 });
  expect(await saleRows(a)).toEqual(await saleRows(b));

  const other = await addProduct(a, 1, { sku: "AR-02" });
  await syncAll([a, b]);
  await newSale(a, other);
  await newSale(b, other);
  await syncAll([a, b]);
  for (const p of [a, b]) {
    expect((await stock(p)).find((x) => x[0] === other)![2]).toBe(-1);
    expect(await salesOf(p)).toHaveLength(3);
  }
  drive.checkPrivacy();
});

test("returned on one device and cancelled on the other, the item goes back to stock once", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const product = await addProduct(a, 2);
  const sale = await newSale(a, product, crypto.randomUUID(), 500);
  await syncAll([a, b]);
  await a.evaluate(async ({ saleId, productId }) => void (await window.testApi.sales.addReturn(window.database,
    { id: crypto.randomUUID(), saleId, credited: 50000, products: [{ productId, quantity: 1 }], reason: "Motivo ficticio" }, "2026-12-23")), { saleId: sale.id, productId: product });
  await b.evaluate(async ({ sale, productId }) => void (await window.testApi.sales.cancelSale(window.database, sale.id, sale.progress, { restock: [productId] }, "2026-12-23")), { sale, productId: product });
  await syncAll([a, b]);
  for (const p of [a, b]) {
    expect(await stocks(p)).toEqual([2]);
    expect((await salesOf(p))[0]).toMatchObject({ status: "Cancelado", owed: 0, toRefund: 500 });
  }
  drive.checkPrivacy();
});

test("the same return recorded on two devices is asked about, and voiding it counts once on both", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const product = await addProduct(a, 3);
  const sale = await a.evaluate(async (productId) => window.testApi.sales.createSale(window.database,
    { id: crypto.randomUUID(), lines: [{ productId, quantity: 3 }], payment: { cents: 150000, method: "Efectivo" } }, "2026-12-23"), product);
  await syncAll([a, b]);
  const returnOne = (p: Page, seen: string[] = []) => p.evaluate(async ({ saleId, productId, seen }) => void (await window.testApi.sales.addReturn(window.database,
    { id: crypto.randomUUID(), saleId, credited: 50000, products: [{ productId, quantity: 1 }], reason: "Motivo ficticio", seen }, "2026-12-23")), { saleId: sale.id, productId: product, seen });
  const read = (p: Page) => p.evaluate(async (id) => {
    const { sale, returns, voided, repeated } = await window.testApi.sales.readSale(window.database, id, "2026-12-23");
    const closing = await window.testApi.closings.readClosing(window.database, { from: "2026-12-23", to: "2026-12-23" }, "2026-12-23");
    return { returns: returns.length, voided: voided.length, repeated, toRefund: sale.toRefund, closed: closing.result.returns };
  }, sale.id);
  const answer = (p: Page, returnId: string, isRepeated: boolean) => p.evaluate(async ({ saleId, returnId, isRepeated }) =>
    void (await window.testApi.sales.reviewReturn(window.database, saleId, returnId, { voided: isRepeated }, "2026-12-23")), { saleId: sale.id, returnId, isRepeated });

  await returnOne(a);
  await returnOne(b);
  await syncAll([a, b]);
  const both = await read(a);
  expect(both).toMatchObject({ returns: 2, voided: 0, toRefund: 100000, closed: 100000 });
  expect(both.repeated).toHaveLength(1);
  expect((await read(b)).repeated).toEqual(both.repeated);
  expect(await stocks(a)).toEqual([2]);

  // Answered the same on both before syncing: no conflict.
  await answer(a, both.repeated[0]!, true);
  await answer(b, both.repeated[0]!, true);
  await syncAll([a, b]);
  for (const p of [a, b]) {
    expect(await read(p)).toEqual({ returns: 1, voided: 1, repeated: [], toRefund: 50000, closed: 50000 });
    expect(await stocks(p)).toEqual([1]);
  }

  // One typed on purpose, with the other in sight, is not asked about, also after it travels.
  await returnOne(a, await a.evaluate(async (id) => (await window.testApi.sales.readSale(window.database, id, "2026-12-23")).returns.map((r) => r.id), sale.id));
  await syncAll([a, b]);
  expect((await read(b)).repeated).toEqual([]);
  drive.checkPrivacy();
});

test("a repeated return answered in opposite ways on two devices is one conflict", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const product = await addProduct(a, 3);
  const sale = await a.evaluate(async (productId) => window.testApi.sales.createSale(window.database,
    { id: crypto.randomUUID(), lines: [{ productId, quantity: 3 }] }, "2026-12-23"), product);
  await syncAll([a, b]);
  for (const p of [a, b]) await p.evaluate(async ({ saleId, productId }) => void (await window.testApi.sales.addReturn(window.database,
    { id: crypto.randomUUID(), saleId, credited: 50000, products: [{ productId, quantity: 1 }], reason: "Motivo ficticio" }, "2026-12-23")), { saleId: sale.id, productId: product });
  await syncAll([a, b]);
  const [first] = await a.evaluate(async (id) => (await window.testApi.sales.readSale(window.database, id, "2026-12-23")).repeated, sale.id);
  for (const [p, voided] of [[a, true], [b, false]] as const) await p.evaluate(async ({ saleId, returnId, voided }) =>
    void (await window.testApi.sales.reviewReturn(window.database, saleId, returnId, { voided }, "2026-12-23")), { saleId: sale.id, returnId: first!, voided });
  await sync(a);
  const { conflicts } = await sync(b);
  expect(conflicts.map((c) => c.key)).toEqual([`return_review/${first}`]);
  drive.checkPrivacy();
});

test("the progress of a sale edited on two devices is one conflict, and the same file twice changes nothing", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const sale = await newSale(a, await addProduct(a, 1));
  await syncAll([a, b]);
  await work(a, sale.id, "Laboratorio A ficticio");
  await work(b, sale.id, "Laboratorio B ficticio");
  await sync(a);
  const before = await saleRows(b);
  const { conflicts } = await sync(b);
  expect(conflicts.map((c) => c.key)).toEqual([`sale_progress/${sale.id}`]);
  expect(await saleRows(b)).toEqual(before);
  await sync(b, choose(conflicts, conflicts[0]!.options.find((o) => !o.here)!.value));
  await syncAll([a, b]);
  for (const p of [a, b]) expect((await salesOf(p))[0]!.progress.laboratory).toBe("Laboratorio A ficticio");

  await newSale(a, await addProduct(a, 1, { sku: "AR-02" }), crypto.randomUUID(), 100);
  const file = await exportFrom(a);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`CREATE TEMP TRIGGER boom BEFORE INSERT ON payment BEGIN SELECT RAISE(ABORT, 'boom'); END`));
  const untouched = await fingerprint(b);
  // The sale and its progress come before the payment that fails: none of it stays.
  expect(await importInto(b, file)).toHaveProperty("error");
  expect(await fingerprint(b)).toBe(untouched);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`DROP TRIGGER boom`));
  expect(await importInto(b, file)).toEqual({ changed: true, conflicts: [] });
  const after = await fingerprint(b);
  expect(await importInto(b, file)).toEqual({ changed: false, conflicts: [] });
  expect(await fingerprint(b)).toBe(after);
});

test("updating from version 6 writes nothing and an old backup still imports", async ({ launch }) => {
  const [a, b] = await pairAt(launch, 6);
  const old = await b.evaluate(async () => Array.from(await window.testApi.encryption.encrypt(window.keys, await window.database.exportBytes())));
  const before = await history(a);
  await upgrade(a);
  expect(await history(a)).toEqual(before);
  expect(await importInto(a, old)).toEqual({ changed: false, conflicts: [] });
  const sale = await newSale(a, await addProduct(a, 1), crypto.randomUUID(), 100);
  expect(await importInto(a, old)).toEqual({ changed: false, conflicts: [] });
  await upgrade(b);
  expect(await history(b)).toEqual(before);
  expect(await importInto(b, await exportFrom(a))).toEqual({ changed: true, conflicts: [] });
  expect((await salesOf(b)).map((s) => s.id)).toEqual([sale.id]);
  expect(await saleRows(b)).toEqual(await saleRows(a));
});

/** An expense, a fixed one, a movement and a count, each with ids of its own. */
const moneyOn = (p: Page, id: string, amount = 100) =>
  p.evaluate(
    async ({ id, amount }) => {
      const { expenses, closings } = window.testApi;
      await expenses.createFixedExpense(window.database, { id, description: "Renta ficticia", amount, firstDay: "2026-01-01" });
      await expenses.createExpense(window.database, { id, description: "Luz ficticia", amount, method: "Efectivo", paidDate: "2026-12-23", affectsResult: false, fixedId: id }, "2026-12-23");
      await closings.addCashMovement(window.database, { id, cents: amount * 10, reason: "Fondo ficticio" }, "2026-12-23");
      await closings.countCash(window.database, { id, counted: amount }, "2026-12-23", new Date(`2026-12-23T1${amount % 10}:00:00.000Z`));
    },
    { id, amount },
  );
const moneyRows = (p: Page) =>
  p.evaluate(async () => {
    const rows = async (c: string) => (await window.database.db.values(window.testApi.sql.raw(c))) as unknown as (string | number)[][];
    return Promise.all(["fixed_expense", "expense", "cash_movement", "cash_count"].map((t) => rows(`SELECT * FROM ${t} ORDER BY id`)));
  });
const editMoney = (p: Page, id: string, description: string) =>
  p.evaluate(
    async ({ id, description }) => {
      const { expenses } = window.testApi;
      const [expense] = (await expenses.listExpenses(window.database)).values.filter((e) => e.id === id);
      await expenses.updateExpense(window.database, id, expense!, { ...expense!, description }, "2026-12-23");
      const [fixed] = (await expenses.listFixedExpenses(window.database)).values.filter((e) => e.id === id);
      await expenses.updateFixedExpense(window.database, id, fixed!, { ...fixed!, description });
    },
    { id, description },
  );

test("money of two devices merges, both counts of a day stay, and the same edit on both asks", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const [one, two] = [crypto.randomUUID(), crypto.randomUUID()];
  await moneyOn(a, one, 101);
  await moneyOn(b, two, 202);
  await syncAll([a, b]);
  const both = await moneyRows(a);
  expect(both.map((t) => t.length)).toEqual([2, 2, 2, 2]);
  expect(await moneyRows(b)).toEqual(both);
  // The last moment of the day is what the next day starts from: 202 was counted later than 101.
  const next = await a.evaluate(async () => (await window.testApi.closings.countCash(window.database, { id: crypto.randomUUID(), counted: 0 }, "2026-12-24", new Date("2026-12-24T10:00:00.000Z"))).count.expected);
  expect(next).toBe(202);
  await syncAll([a, b]);

  await editMoney(a, one, "Del teléfono ficticio");
  await editMoney(b, one, "De la computadora ficticia");
  await sync(a);
  const before = await moneyRows(b);
  const { conflicts } = await sync(b);
  expect(conflicts.map((c) => c.key).sort()).toEqual([`expense/${one}`, `fixed_expense/${one}`]);
  expect(await moneyRows(b)).toEqual(before);
  await sync(b, Object.fromEntries(conflicts.map((c) => [c.id, c.options.find((o) => !o.here)!.value])));
  await syncAll([a, b]);
  expect(await moneyRows(a)).toEqual(await moneyRows(b));
  expect(JSON.stringify(await moneyRows(b))).toContain("Del teléfono ficticio");

  await moneyOn(a, crypto.randomUUID(), 303);
  const file = await exportFrom(a);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`CREATE TEMP TRIGGER boom BEFORE INSERT ON cash_count BEGIN SELECT RAISE(ABORT, 'boom'); END`));
  const untouched = await fingerprint(b);
  // The expenses come before the count that fails: none of it stays.
  expect(await importInto(b, file)).toHaveProperty("error");
  expect(await fingerprint(b)).toBe(untouched);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`DROP TRIGGER boom`));
  expect(await importInto(b, file)).toEqual({ changed: true, conflicts: [] });
  const after = await fingerprint(b);
  expect(await importInto(b, file)).toEqual({ changed: false, conflicts: [] });
  expect(await fingerprint(b)).toBe(after);
});

/** A rent of $310 a month, on both devices; each then raises it without having seen the other. */
async function raised(launch: Launch, one: [number, string], two: [number, string]) {
  const [a, b] = (await team(launch, new FakeDrive(), ["phone", "computer"])).pages as [Page, Page];
  const id = crypto.randomUUID();
  await a.evaluate(async (id) => void (await window.testApi.expenses.createFixedExpense(window.database, { id, description: "Renta ficticia", amount: 31000, firstDay: "2026-01-01" })), id);
  await syncAll([a, b]);
  for (const [p, [amount, from]] of [[a, one], [b, two]] as const) {
    await p.evaluate(async ({ id, amount, from }) => {
      const { expenses } = window.testApi;
      const opened = (await expenses.listFixedExpenses(window.database)).values.find((f) => f.id === id)!;
      // Twice, as a retry: it saves once.
      for (let i = 0; i < 2; i++) await expenses.changeFixedAmount(window.database, id, opened, { amount, from });
    }, { id, amount, from });
  }
  await sync(a);
  return { a, b, id };
}
const fixedRows = (p: Page) => p.evaluate(async () => (await window.testApi.expenses.listFixedExpenses(window.database)).values);
/** What December takes for fixed expenses. */
const december = (p: Page) => p.evaluate(async () =>
  (await window.testApi.closings.readClosing(window.database, { from: "2026-12-01", to: "2026-12-31" }, "2026-12-31")).result.fixed);
/** Takes what the other device said in every conflict, and leaves both alike. */
async function theirs(a: Page, b: Page, conflicts: Conflict[]) {
  await sync(b, Object.fromEntries(conflicts.map((c) => [c.id, c.options.find((o) => !o.here)!.value])));
  await syncAll([a, b]);
  expect(await fixedRows(b)).toEqual(await fixedRows(a));
}

test("the same new amount of a fixed expense on two devices is one row", async ({ launch }) => {
  const { a, b } = await raised(launch, [62000, "2026-12-16"], [62000, "2026-12-16"]);
  expect((await sync(b)).conflicts).toEqual([]);
  await syncAll([a, b]);
  expect(await fixedRows(a)).toHaveLength(2);
  expect(await december(a)).toBe(15000 + 32000);
});

test("different new amounts of a fixed expense ask, and the month takes it once", async ({ launch }) => {
  const { a, b, id } = await raised(launch, [62000, "2026-12-16"], [93000, "2026-12-16"]);
  const { conflicts } = await sync(b);
  expect(conflicts).toHaveLength(1);
  expect(conflicts[0]!.key).toMatch(/^fixed_expense\//);
  expect(conflicts[0]!.key).not.toBe(`fixed_expense/${id}`);
  await theirs(a, b, conflicts);
  expect(await fixedRows(b)).toHaveLength(2);
  expect(await december(b)).toBe(15000 + 32000);
});

test("new amounts of a fixed expense from different days ask about both rows", async ({ launch }) => {
  const { a, b, id } = await raised(launch, [62000, "2026-12-16"], [62000, "2026-12-21"]);
  const { conflicts } = await sync(b);
  expect(conflicts).toHaveLength(2);
  expect(conflicts.map((c) => c.key)).toContain(`fixed_expense/${id}`);
  await theirs(a, b, conflicts);
  expect(await fixedRows(b)).toHaveLength(2);
  expect(await december(b)).toBe(15000 + 32000);
});

const book = (p: Page, id: string, patientId: string, start: string) =>
  p.evaluate(
    async (v) => void (await window.testApi.appointments.createAppointment(window.database, { ...v, date: "2026-12-23", minutes: 30 })),
    { id, patientId, start },
  );
const agenda = (p: Page) => p.evaluate(async () => (await window.testApi.appointments.listAppointments(window.database, "2026-12-23", "2026-12-23")).values);
const reasonFor = (p: Page, id: string, reason: string) =>
  p.evaluate(
    async ({ id, reason }) => {
      const { appointments } = window.testApi;
      const found = (await appointments.listAppointments(window.database, "2026-12-23", "2026-12-23")).values.find((a) => a.id === id)!;
      await appointments.updateAppointment(window.database, id, found, { reason });
    },
    { id, reason },
  );

test("appointments of two devices at the same time both stay and overlap; the same one edited on both asks", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const patient = await addPatient(a);
  await syncAll([a, b]);
  const [one, two] = [crypto.randomUUID(), crypto.randomUUID()];
  await book(a, one, patient, "10:00");
  await book(b, two, patient, "10:15");
  await syncAll([a, b]);
  const both = await agenda(a);
  expect(await agenda(b)).toEqual(both);
  expect(overlapping(both).map((x) => x.id)).toEqual([one, two]);

  await reasonFor(a, one, "Del teléfono ficticio");
  await reasonFor(b, one, "De la computadora ficticia");
  await sync(a);
  const before = await agenda(b);
  const { conflicts } = await sync(b);
  expect(conflicts.map((c) => c.key)).toEqual([`appointment/${one}`]);
  expect(await agenda(b)).toEqual(before);
  await sync(b, Object.fromEntries(conflicts.map((c) => [c.id, c.options.find((o) => !o.here)!.value])));
  await syncAll([a, b]);
  expect(await agenda(a)).toEqual(await agenda(b));
  expect((await agenda(b))[0]!.reason).toBe("Del teléfono ficticio");

  await book(a, crypto.randomUUID(), patient, "12:00");
  const file = await exportFrom(a);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`CREATE TEMP TRIGGER boom BEFORE INSERT ON appointment BEGIN SELECT RAISE(ABORT, 'boom'); END`));
  const untouched = await fingerprint(b);
  expect(await importInto(b, file)).toHaveProperty("error");
  expect(await fingerprint(b)).toBe(untouched);
  await b.evaluate(() => window.database.db.run(window.testApi.sql`DROP TRIGGER boom`));
  expect(await importInto(b, file)).toEqual({ changed: true, conflicts: [] });
  const after = await fingerprint(b);
  expect(await importInto(b, file)).toEqual({ changed: false, conflicts: [] });
  expect(await fingerprint(b)).toBe(after);
});

test("what was sent to Google Calendar stays on its device and is no change to back up", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  await addPatient(a);
  await syncAll([a, b]);
  const uploads = drive.received.length;
  await a.evaluate(() => window.database.db.run(window.testApi.sql`INSERT INTO invitation (appointment_id, sent) VALUES ('una', 'huella')`));
  expect(await sync(a)).toMatchObject({ comparison: "same", changed: false, uploaded: false });
  expect(drive.received).toHaveLength(uploads);
  await addPatient(a);
  await syncAll([a, b]);
  const sent = (p: Page) => p.evaluate(() => window.database.db.values(window.testApi.sql`SELECT appointment_id, sent FROM invitation`));
  expect(await sent(a)).toEqual([["una", "huella"]]);
  expect(await sent(b)).toEqual([]);
});

test("a charge voided on two devices is voided once, also beside a new payment", async ({ launch }) => {
  const drive = new FakeDrive();
  const [a, b] = (await team(launch, drive, ["phone", "computer"])).pages as [Page, Page];
  const sale = await newSale(a, await addProduct(a, 1), crypto.randomUUID(), 500);
  await syncAll([a, b]);
  for (const p of [a, b]) await p.evaluate(async (id) => void (await window.testApi.sales.voidPayment(window.database, id, id, "2026-12-23")), sale.id);
  await charge(b, sale.id, 70);
  await syncAll([a, b]);
  for (const p of [a, b]) expect((await salesOf(p))[0]).toMatchObject({ paid: 70 });
  expect(await snapshot(a)).toEqual(await snapshot(b));
  drive.checkPrivacy();
});
