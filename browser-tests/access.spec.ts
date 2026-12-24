/** The access against the real database and encryption in Edge. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import { closeDb, openDb, readState, seed, test, withDatabase } from "./helpers";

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
  expect(await readState(page)).toEqual({ ...before, version: "5", columns: [...before.columns, ...added] });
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
