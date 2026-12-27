/** The access against the real database and encryption in Edge. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import { breakableDisk, breakDisk, closeDb, fingerprint, openDb, readState, seed, test, withDatabase } from "./helpers";

const PASSWORD = "clave ficticia 1";
const NEXT = "otra clave ficticia 2";

/** Creates the access as the screens do and returns the recovery code. */
const create = (p: Page, password = PASSWORD) =>
  p.evaluate(async (password) => {
    const { access } = window.testApi;
    const draft = await access.prepareAccess({ email: "persona@example.com", password, repeat: password });
    await access.saveAccess(window.database, draft, draft.recoveryCode.slice(-4));
    return draft.recoveryCode;
  }, password);
/** "opened", or the message the person would see. */
const unlock = (p: Page, password: string) =>
  p.evaluate((password) => window.testApi.access.unlock(window.database, password).then(() => "opened", (e: Error) => e.message), password);
const recover = (p: Page, code: string, password: string) =>
  p.evaluate(
    ({ code, password }) => window.testApi.access.recover(window.database, { code, password, repeat: password }).then(() => "opened", (e: Error) => e.message),
    { code, password },
  );
/** The version after every migration. */
const latest = (p: Page) => p.evaluate(() => String(window.testApi.MIGRATIONS.length));
const saved = (p: Page) =>
  p.evaluate(async () => {
    const { sql } = window.testApi;
    const count = async (q: string) => ((await window.database.db.values(sql.raw(q))) as unknown[]).length;
    return { access: await count("SELECT 1 FROM access"), settings: await count("SELECT 1 FROM setting") };
  });

test("migrating from version 2 keeps the data and the password, with no access yet", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await page.evaluate(async () => {
    window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, 2));
  });
  await seed(page);
  await page.evaluate(() => window.database.db.run(window.testApi.sql`INSERT INTO setting VALUES ('password', 'ab')`));
  const before = await readState(page);
  expect(before.version).toBe("2");
  await closeDb(page);

  expect(await openDb(page)).toBe("opened");
  const added = ["email", "birth_date", "guardian_name", "guardian_phone"];
  expect(await readState(page)).toEqual({ ...before, version: await latest(page), columns: [...before.columns, ...added] });
  expect(await saved(page)).toEqual({ access: 0, settings: 1 });
});

test("is still there after closing the browser; only the right password opens it", async ({ launch }) => {
  let context = await launch();
  let page = await withDatabase(context);
  await openDb(page);
  await create(page);
  await context.close();

  context = await launch();
  page = await withDatabase(context);
  await openDb(page);
  expect(await page.evaluate(() => window.testApi.access.findAccess(window.database))).toEqual({ email: "persona@example.com" });
  expect(await unlock(page, "clave equivocada")).toBe("La contraseña no es correcta.");
  expect(await unlock(page, `${PASSWORD} `)).toBe("La contraseña no es correcta.");
  expect(await unlock(page, PASSWORD)).toBe("opened");
});

test("the code sets a new password, the old one stops working and the code stays valid", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const code = await create(page);

  expect(await recover(page, "2222-2222", NEXT)).toBe("El código de recuperación no es correcto.");
  expect(await recover(page, code, "corta")).toContain("Usa al menos 10 caracteres");
  expect(await unlock(page, PASSWORD)).toBe("opened");

  expect(await recover(page, code.toLowerCase().replaceAll("-", " "), NEXT)).toBe("opened");
  expect(await unlock(page, PASSWORD)).toBe("La contraseña no es correcta.");
  expect(await unlock(page, NEXT)).toBe("opened");
  expect(await recover(page, code, PASSWORD)).toBe("opened");
  expect(await unlock(page, PASSWORD)).toBe("opened");
});

test("nothing is saved without the confirmation, when saving fails halfway or a second time", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const result = await page.evaluate(async (password) => {
    const { access, sql } = window.testApi;
    const draft = () => access.prepareAccess({ email: "persona@example.com", password, repeat: password });
    const first = await draft();
    const confirm = first.recoveryCode.slice(-4);
    const attempt = (typed: string) => access.saveAccess(window.database, first, typed).then(() => "saved", () => "rejected");
    const rows = async () => ((await window.database.db.values(sql`SELECT 1 FROM access UNION ALL SELECT 1 FROM setting`)) as unknown[]).length;

    const unconfirmed = [await attempt("0000"), await rows()];
    // The second write of the transaction fails.
    await window.database.db.run(sql`CREATE TRIGGER boom BEFORE INSERT ON setting BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    const halfway = [await attempt(confirm), await rows()];
    await window.database.db.run(sql`DROP TRIGGER boom`);

    const other = await draft();
    const double = await Promise.all([
      attempt(confirm),
      access.saveAccess(window.database, other, other.recoveryCode.slice(-4)).then(() => "saved", () => "rejected"),
    ]);
    return { unconfirmed, halfway, double };
  }, PASSWORD);
  expect(result).toEqual({ unconfirmed: ["rejected", 0], halfway: ["rejected", 0], double: ["saved", "rejected"] });
  expect(await saved(page)).toEqual({ access: 1, settings: 1 });
  expect(await unlock(page, PASSWORD)).toBe("opened");
});

test("neither the password nor the recovery code is written anywhere", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  const code = await create(page);
  expect(await recover(page, code, NEXT)).toBe("opened");
  const file = await page.evaluate(async () => new TextDecoder().decode(await window.database.exportBytes()));
  // The email shows that text in the tables can be found this way.
  expect(file).toContain("persona@example.com");
  for (const secret of [PASSWORD, NEXT, code, code.replaceAll("-", "")]) expect(file).not.toContain(secret);
});

/** Creates the access and returns the backup file of this device, as Respaldo saves it, and the code. */
const backupOf = async (p: Page) => {
  const code = await create(p);
  return { code, file: await fileOf(p) };
};
const fileOf = (p: Page) =>
  p.evaluate(async (password) => {
    const keys = await window.testApi.access.unlock(window.database, password);
    return Array.from(await window.testApi.backup.exportFile(window.database, keys));
  }, PASSWORD);
/** "opened", or where and what the person would see. */
const openFile = (p: Page, file: number[] | undefined, secret: { password: string } | { code: string }) =>
  p.evaluate(
    ({ file, secret }) =>
      window.testApi.access.openFromBackup(window.database, { file: file && new Blob([new Uint8Array(file)]), ...secret }).then(
        () => "opened",
        (e: { field?: string; message: string; issues?: { path: string[] }[] }) => e.issues?.map((i) => i.path[0]).join() ?? `${e.field}: ${e.message}`,
      ),
    { file, secret },
  );
const merge = (p: Page, file: number[]) =>
  p.evaluate(
    async ({ file, password }) => {
      const keys = await window.testApi.access.unlock(window.database, password);
      const { conflicts } = await window.testApi.backup.importFile({ database: window.database, keys, file: new Uint8Array(file) });
      return conflicts.length;
    },
    { file, password: PASSWORD },
  );
const rows = (p: Page, query: string) =>
  p.evaluate(async (query) => ((await window.database.db.values(window.testApi.sql.raw(query))) as unknown[][]).map((r) => r.join("|")), query);
const run = (p: Page, query: string) => p.evaluate(async (query) => void (await window.database.db.run(window.testApi.sql.raw(query))), query);
const PATIENTS = "SELECT name, phone FROM patient ORDER BY name";

for (const by of ["password", "code"] as const)
  test(`another device opens the backup with the ${by}, keeps both secrets and merges both ways`, async ({ launch }) => {
    const a = await withDatabase(await launch("a"));
    await openDb(a);
    const code = await create(a);
    await seed(a);
    const b = await withDatabase(await launch("b"));
    await openDb(b);
    expect(await openFile(b, await fileOf(a), by === "password" ? { password: PASSWORD } : { code: code.toLowerCase().replaceAll("-", " ") })).toBe("opened");

    expect(await b.evaluate(() => window.testApi.access.findAccess(window.database))).toEqual({ email: "persona@example.com" });
    expect(await rows(b, PATIENTS)).toEqual(["Persona Ficticia|449"]);
    expect((await rows(b, "SELECT device FROM local"))[0]).not.toBe((await rows(a, "SELECT device FROM local"))[0]);
    expect(await unlock(b, PASSWORD)).toBe("opened");
    expect(await unlock(b, "clave equivocada")).toBe("La contraseña no es correcta.");

    // A change on each device, to different fields of the same patient and a new one.
    await run(a, "UPDATE patient SET phone = '4495550111'");
    await run(b, "UPDATE patient SET name = 'Persona Corregida'");
    await seed(b, "Zutana Ficticia");
    expect(await merge(a, await fileOf(b))).toBe(0);
    expect(await merge(b, await fileOf(a))).toBe(0);
    for (const page of [a, b]) expect(await rows(page, PATIENTS)).toEqual(["Persona Corregida|4495550111", "Zutana Ficticia|449"]);
    // Last, because it changes the password: the recovery code is still the same.
    expect(await recover(b, code, NEXT)).toBe("opened");
  });

test("a file of an older version is migrated while opening it", async ({ launch }) => {
  const a = await withDatabase(await launch("a"));
  await a.evaluate(async () => {
    window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, 3));
  });
  await create(a);
  await seed(a);
  const file = await a.evaluate(async (password) => {
    const keys = await window.testApi.access.unlock(window.database, password);
    return Array.from(await window.testApi.encryption.encrypt(keys, await window.database.exportBytes()));
  }, PASSWORD);
  const b = await withDatabase(await launch("b"));
  await openDb(b);
  expect(await openFile(b, file, { password: PASSWORD })).toBe("opened");
  expect(await readState(b)).toMatchObject({ version: await latest(b), patients: ["Persona Ficticia"] });
  expect(await unlock(b, PASSWORD)).toBe("opened");
});

test("a backup that cannot be used leaves the new device untouched", async ({ launch }) => {
  // About 20 key derivations, slow on purpose (600,000 iterations), on a slow CI runner.
  test.slow();
  const a = await withDatabase(await launch("a"));
  await openDb(a);
  const { file } = await backupOf(a);
  const context = await launch("b");
  await breakableDisk(context);
  const b = await withDatabase(context);
  await openDb(b);

  /** Authentic files of the store with content that the app would never save. */
  const keys = await a.evaluateHandle((password) => window.testApi.access.unlock(window.database, password), PASSWORD);
  const sealed = (content: number[]) =>
    a.evaluate(async ({ keys, content }) => Array.from(await window.testApi.encryption.encrypt(keys, new Uint8Array(content))), { keys, content });
  const noAccess = await sealed(await b.evaluate(async () => Array.from(await window.database.exportBytes())));
  await run(a, "UPDATE access SET store = '11111111-2222-4333-8444-555555555555'");
  const otherStore = await sealed(await a.evaluate(async () => Array.from(await window.database.exportBytes())));
  await run(a, "PRAGMA user_version = 99");
  const newerData = await sealed(await a.evaluate(async () => Array.from(await window.database.exportBytes())));
  const notDatabase = await sealed([1, 2, 3]);

  const before = await fingerprint(b);
  const attempt = async (input: number[] | undefined, password = PASSWORD) => {
    const result = await openFile(b, input, { password });
    expect(await fingerprint(b)).toBe(before);
    return result;
  };
  const notValid = "file: El archivo no es una copia válida del gestor; no se cambió nada.";
  const noRow = "file: Este archivo no trae el acceso de tu óptica; no se cambió nada.";
  expect(await attempt(undefined, "")).toBe("file,password");
  expect(await attempt(file, "clave equivocada")).toMatch(/^password: La contraseña no es correcta/);
  expect(await openFile(b, file, { code: "2222-2222" })).toMatch(/^code: El código de recuperación no es correcto/);
  expect(await attempt([...new TextEncoder().encode("no soy un respaldo")])).toContain("file: ");
  expect(await attempt(file.slice(0, 100))).toContain("Está dañado o incompleto");
  expect(await attempt(file.with(-1, file.at(-1)! ^ 1))).toContain("Está dañado");
  expect(await attempt(file.with(9, 2))).toContain("versión más nueva");
  expect(await attempt(newerData)).toContain("versión más nueva");
  expect(await attempt(notDatabase)).toBe(notValid);
  expect(await attempt(noAccess)).toBe(noRow);
  expect(await attempt(otherStore)).toBe(noRow);

  // The disk fills while reading the file, and then while writing it over the database.
  for (const target of ["", "/database.sqlite3"]) {
    await breakDisk(b, target);
    expect(await openFile(b, file, { password: PASSWORD })).toMatch(/^form: No se pudo (usar el almacenamiento|reemplazar la base).*no se cambió nada/);
    await breakDisk(b);
    expect(await fingerprint(b)).toBe(before);
  }
  expect(await openFile(b, file, { password: PASSWORD })).toBe("opened");

  // Once there is an access, no file replaces it.
  const opened = await fingerprint(b);
  expect(await openFile(b, file, { password: PASSWORD })).toBe("form: Este dispositivo ya tiene un acceso. Recarga la app para entrar.");
  expect(await fingerprint(b)).toBe(opened);
});
