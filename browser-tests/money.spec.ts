/** Expenses and cash against the real database. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import type { ExpenseData } from "../src/modules/expenses/domain";
import { closeDb, fingerprint, openDb, seed, test, withDatabase } from "./helpers";

const TODAY = "2026-12-23";
const NOW = "2026-12-23T18:00:00.000Z";
const uuid = () => crypto.randomUUID();
const EXPENSE: ExpenseData = {
  date: TODAY, category: "Servicios", description: "Luz ficticia", supplier: "", amount: 3000, method: "Efectivo", paidDate: TODAY, affectsResult: true, fixedId: null, voided: false,
};
const FIXED = { category: "", description: "Renta ficticia", amount: 30000, firstDay: "2026-01-01", lastDay: "" };

/** What it returns, or the error. */
const attempt = (p: Page, module: "expenses" | "closings" | "sales", action: string, ...args: unknown[]) =>
  p.evaluate(
    async ({ module, action, args }) => {
      try {
        const run = (window.testApi[module] as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[action]!;
        // A moment travels as text.
        const real = args.map((a) => (typeof a === "string" && a.endsWith("Z") ? new Date(a) : a));
        return { value: (await run(window.database, ...real)) as any, message: "", code: "", all: "" }; // eslint-disable-line @typescript-eslint/no-explicit-any
      } catch (e) {
        const { message, code = "", cause, stack } = e as Error & { code?: string };
        return { value: undefined, message, code, all: `${message} ${String(cause)} ${stack}` };
      }
    },
    { module, action, args },
  );
/** What it returns; it fails if the action does. */
const run = async (p: Page, module: "expenses" | "closings" | "sales", action: string, ...args: unknown[]) => {
  const r = await attempt(p, module, action, ...args);
  expect(r.message).toBe("");
  return r.value;
};
const sqlRun = (p: Page, q: string) => p.evaluate(async (q) => void (await window.database.db.run(window.testApi.sql.raw(q))), q);
const rows = (p: Page, q: string) => p.evaluate((q) => window.database.db.values(window.testApi.sql.raw(q)) as Promise<unknown[]>, q);
const opened = async (launch: () => Promise<Parameters<typeof withDatabase>[0]>) => {
  const page = await withDatabase(await launch());
  expect(await openDb(page)).toBe("opened");
  return page;
};

test("updating from version 7 keeps every row and counts no write; a failure halfway changes nothing", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await page.evaluate(async () => {
    window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, 7));
  });
  await seed(page);
  const snapshot = async () => Promise.all(["patient", "payment", "version", "mark"].map((t) => rows(page, `SELECT rowid, * FROM ${t} ORDER BY rowid`)));
  const before = await snapshot();
  // The last table of the migration cannot be created: none of the others stays.
  await sqlRun(page, "CREATE TABLE cash_count (x)");
  await closeDb(page);
  expect(await openDb(page)).toBe("migration");
  await page.evaluate(async () => {
    window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, 7));
  });
  expect(await snapshot()).toEqual(before);
  expect(await rows(page, "SELECT name FROM sqlite_master WHERE name IN ('expense', 'fixed_expense', 'cash_movement')")).toEqual([]);
  await sqlRun(page, "DROP TABLE cash_count");
  await closeDb(page);
  expect(await openDb(page)).toBe("opened");
  expect(await snapshot()).toEqual(before);
});

test("the database refuses editing or deleting what is only added, and deleting what is whole", async ({ launch }) => {
  const page = await opened(launch);
  await run(page, "expenses", "createExpense", { ...EXPENSE, id: uuid() }, TODAY);
  await run(page, "expenses", "createFixedExpense", { ...FIXED, id: uuid() });
  await run(page, "closings", "addCashMovement", { id: uuid(), cents: 500, reason: "Fondo ficticio" }, TODAY);
  await run(page, "closings", "countCash", { id: uuid(), counted: 0 }, TODAY, NOW);
  const bytes = await fingerprint(page);
  const refused = await page.evaluate(async () => {
    const out: string[] = [];
    for (const q of [
      "UPDATE cash_movement SET cents = 9", "DELETE FROM cash_movement", "UPDATE cash_count SET counted = 9", "DELETE FROM cash_count",
      "INSERT OR REPLACE INTO cash_movement SELECT id, date, 9, reason FROM cash_movement",
      "DELETE FROM expense", "UPDATE expense SET id = 'otro'", "DELETE FROM fixed_expense", "UPDATE fixed_expense SET id = 'otro'",
      "INSERT INTO cash_movement VALUES ('z', '2026-12-23', 0, 'x')", "INSERT INTO cash_movement VALUES ('z', '2026-12-23', 1, ' ')",
      "INSERT INTO cash_count VALUES ('z', '2026-12-23', '', -1, 0, '')", "INSERT INTO expense VALUES ('z', 'no es json')",
    ]) out.push(await window.database.db.run(window.testApi.sql.raw(q)).then(() => `allowed: ${q}`, () => "refused"));
    return out;
  });
  expect(refused).toEqual(Array(13).fill("refused"));
  expect(await fingerprint(page)).toBe(bytes);
});

test("saving twice saves once, a stale edit writes nothing and a fixed payment needs its fixed expense", async ({ launch }) => {
  const page = await opened(launch);
  const id = uuid();
  const draft = { ...EXPENSE, id, date: "" };
  const first = await run(page, "expenses", "createExpense", draft, TODAY);
  const movement = { id: uuid(), cents: -100, reason: "Retiro ficticio" };
  const count = { id: uuid(), counted: 100 };
  await run(page, "closings", "addCashMovement", movement, TODAY);
  const counted = await run(page, "closings", "countCash", count, TODAY, NOW);
  let bytes = await fingerprint(page);
  // A late retry, another day.
  expect(await run(page, "expenses", "createExpense", draft, "2026-12-24")).toEqual(first);
  await run(page, "closings", "addCashMovement", movement, "2026-12-24");
  expect((await run(page, "closings", "countCash", count, "2026-12-24", "2026-12-24T10:00:00.000Z")).count).toEqual(counted.count);
  expect((await attempt(page, "expenses", "createExpense", { ...draft, amount: 1 }, TODAY)).code).toBe("expense");
  expect((await attempt(page, "closings", "addCashMovement", { ...movement, cents: 1 }, TODAY)).code).toBe("cash");
  expect((await attempt(page, "closings", "countCash", { ...count, counted: 1 }, TODAY, NOW)).code).toBe("cash");
  expect((await attempt(page, "expenses", "createExpense", { ...EXPENSE, id: uuid(), fixedId: "no-existe", affectsResult: false }, TODAY)).message).toContain("gasto fijo");
  expect(await fingerprint(page)).toBe(bytes);

  await run(page, "expenses", "updateExpense", id, EXPENSE, { ...EXPENSE, voided: true }, TODAY);
  bytes = await fingerprint(page);
  expect((await attempt(page, "expenses", "updateExpense", id, EXPENSE, { ...EXPENSE, amount: 1 }, TODAY)).code).toBe("stale");
  expect(await fingerprint(page)).toBe(bytes);
});

test("a new amount closes one and opens another, both or neither", async ({ launch }) => {
  const page = await opened(launch);
  const id = uuid();
  await run(page, "expenses", "createFixedExpense", { ...FIXED, id });
  const change = { amount: 45000, from: "2026-04-16" };
  let bytes = await fingerprint(page);
  await sqlRun(page, "CREATE TEMP TRIGGER fails AFTER INSERT ON fixed_expense BEGIN SELECT RAISE(ABORT, 'fails'); END");
  const failed = await attempt(page, "expenses", "changeFixedAmount", id, FIXED, change);
  expect(failed.message).toBe("No se pudo guardar el gasto fijo; no se cambió nada.");
  expect(failed.all).not.toContain("Renta");
  await sqlRun(page, "DROP TRIGGER fails");
  for (const from of ["2026-01-01", "2025-12-01"])
    expect((await attempt(page, "expenses", "changeFixedAmount", id, FIXED, { ...change, from })).code).toBe("expense");
  expect(await fingerprint(page)).toBe(bytes);

  await run(page, "expenses", "changeFixedAmount", id, FIXED, change);
  const stored = (await run(page, "expenses", "listFixedExpenses")).values;
  expect(stored).toHaveLength(2);
  expect(stored).toEqual(expect.arrayContaining([
    { ...FIXED, id, lastDay: "2026-04-15" },
    { ...FIXED, id: expect.not.stringMatching(id), amount: 45000, firstDay: "2026-04-16" },
  ]));
  bytes = await fingerprint(page);
  await run(page, "expenses", "changeFixedAmount", id, FIXED, change);
  expect((await attempt(page, "expenses", "changeFixedAmount", id, FIXED, { ...change, amount: 1 })).code).toBe("stale");
  expect((await attempt(page, "expenses", "updateFixedExpense", id, FIXED, { ...FIXED, description: "Otra" })).code).toBe("stale");
  expect(await fingerprint(page)).toBe(bytes);
});

test("a later change inside an ended row gets its own row; a row reopened after a change refuses another", async ({ launch }) => {
  const page = await opened(launch);
  const id = uuid();
  await run(page, "expenses", "createFixedExpense", { ...FIXED, id });
  await run(page, "expenses", "changeFixedAmount", id, FIXED, { amount: 45000, from: "2026-07-01" });
  const ended = { ...FIXED, lastDay: "2026-06-30" };
  await run(page, "expenses", "changeFixedAmount", id, ended, { amount: 36000, from: "2026-03-01" });
  expect((await run(page, "expenses", "listFixedExpenses")).values).toHaveLength(3);

  // Reopened by hand: the next amount would be a second row over the one that is there.
  const short = { ...FIXED, lastDay: "2026-02-28" };
  await run(page, "expenses", "updateFixedExpense", id, short, FIXED);
  const bytes = await fingerprint(page);
  const refused = await attempt(page, "expenses", "changeFixedAmount", id, FIXED, { amount: 99000, from: "2026-05-01" });
  expect(refused).toMatchObject({ code: "expense", message: "Ese gasto fijo ya tiene un monto posterior; cámbialo ahí." });
  expect(await fingerprint(page)).toBe(bytes);
  // The very same change again only closes the reopened one.
  await run(page, "expenses", "changeFixedAmount", id, FIXED, { amount: 45000, from: "2026-07-01" });
  expect((await run(page, "expenses", "listFixedExpenses")).values).toHaveLength(3);
});

test("cash recorded after the last count, with its date or an earlier one, is reported the days after", async ({ launch }) => {
  const page = await opened(launch);
  const enter = (date: string, cents: number) => run(page, "closings", "addCashMovement", { id: uuid(), date, cents, reason: "Fondo ficticio" }, TODAY);
  const drawer = () => run(page, "closings", "listCash", TODAY);
  // The starting point: what was recorded then is its expected amount.
  await enter("2026-12-21", 40000);
  await run(page, "closings", "countCash", { id: uuid(), date: "2026-12-21", counted: 50000 }, TODAY, "2026-12-21T20:00:00.000Z");
  expect(await drawer()).toMatchObject({ expected: 50000, after: 0 });
  await enter("2026-12-20", 30000);
  expect(await drawer()).toMatchObject({ expected: 50000, after: 30000 });
  // A later count, then one more of its day.
  await run(page, "closings", "countCash", { id: uuid(), date: "2026-12-22", counted: 80000 }, TODAY, "2026-12-22T20:00:00.000Z");
  expect(await drawer()).toMatchObject({ expected: 80000, after: 0 });
  await enter("2026-12-22", -1000);
  await enter(TODAY, 700);
  expect(await drawer()).toMatchObject({ expected: 80700, after: -1000 });
});

test("expected cash: sales, a refund, expenses, a voided one, movements and the count of an earlier day", async ({ launch }) => {
  const page = await opened(launch);
  await run(page, "sales", "saveFees", await run(page, "sales", "readFees"), { "Efectivo": 0, "Tarjeta de débito": 250, "Tarjeta de crédito": 0, "Transferencia": 0 });
  const line = [{ description: "Mica ficticia", quantity: 1, unitPrice: 50000 }];
  const sale = uuid();
  await run(page, "sales", "createSale", { id: sale, lines: line, payment: { cents: 20000, method: "Efectivo" } }, TODAY);
  await run(page, "sales", "createSale", { id: uuid(), lines: line, payment: { cents: 50000, method: "Tarjeta de débito" } }, TODAY);
  await run(page, "sales", "cancelSale", sale, (await run(page, "sales", "readSale", sale, TODAY)).sale.progress, { restock: [] }, TODAY);
  await run(page, "sales", "refund", { id: uuid(), saleId: sale, cents: 5000, method: "Efectivo" }, TODAY);
  await run(page, "expenses", "createExpense", { ...EXPENSE, id: uuid() }, TODAY);
  await run(page, "expenses", "createExpense", { ...EXPENSE, id: uuid(), amount: 9999, voided: true }, TODAY);
  await run(page, "expenses", "createExpense", { ...EXPENSE, id: uuid(), amount: 9999, paidDate: "" }, TODAY);
  await run(page, "closings", "addCashMovement", { id: uuid(), cents: 1000, reason: "Fondo ficticio" }, TODAY);

  const count = await run(page, "closings", "countCash", { id: uuid(), counted: 12000, note: "Corte ficticio" }, TODAY, NOW);
  expect(count).toMatchObject({ unreadable: 0, count: { date: TODAY, expected: 20000 - 5000 - 3000 + 1000, counted: 12000, moment: NOW } });
  // A second count of the day does not start from the first.
  expect((await run(page, "closings", "countCash", { id: uuid(), counted: 13000 }, TODAY, "2026-12-23T20:00:00.000Z")).count.expected).toBe(13000);
  // The next day starts from the last one.
  await run(page, "closings", "addCashMovement", { id: uuid(), cents: -500, reason: "Retiro ficticio" }, "2026-12-24");
  expect((await run(page, "closings", "countCash", { id: uuid(), counted: 0 }, "2026-12-24", "2026-12-24T20:00:00.000Z")).count.expected).toBe(13000 - 500);

  await sqlRun(page, "INSERT INTO expense VALUES ('damaged', '{}')");
  expect((await run(page, "closings", "countCash", { id: uuid(), counted: 0 }, "2026-12-24", "2026-12-24T21:00:00.000Z")).unreadable).toBe(1);
  expect((await run(page, "expenses", "listExpenses")).unreadable).toBe(1);

  const bytes = await fingerprint(page);
  await sqlRun(page, "CREATE TEMP TRIGGER fails AFTER INSERT ON cash_count BEGIN SELECT RAISE(ABORT, 'fails'); END");
  const failed = await attempt(page, "closings", "countCash", { id: uuid(), counted: 777, note: "secreto ficticio" }, TODAY, NOW);
  expect(failed.message).toBe("No se pudo guardar el corte de caja; no se cambió nada.");
  for (const secret of ["secreto", "777"]) expect(failed.all).not.toContain(secret);
  await sqlRun(page, "DROP TRIGGER fails");
  expect(await fingerprint(page)).toBe(bytes);
});

test("the drawer lists movements and counts and what there should be today, also before any count", async ({ launch }) => {
  const page = await opened(launch);
  expect(await run(page, "closings", "listCash", TODAY)).toEqual({ movements: [], counts: [], expected: 0, after: 0, unreadable: 0 });
  await run(page, "closings", "addCashMovement", { id: uuid(), date: "2026-12-20", cents: 1000, reason: "Fondo ficticio" }, TODAY);
  await run(page, "expenses", "createExpense", { ...EXPENSE, id: uuid(), amount: 300 }, TODAY);
  await run(page, "closings", "countCash", { id: uuid(), counted: 900 }, TODAY, NOW);
  await sqlRun(page, "INSERT INTO expense VALUES ('damaged', '{}')");
  let bytes = await fingerprint(page);
  const drawer = await run(page, "closings", "listCash", TODAY);
  expect(drawer).toMatchObject({ expected: 700, unreadable: 1, movements: [{ cents: 1000 }], counts: [{ counted: 900, expected: 700 }] });
  // With no count of an earlier day, a count is the starting point; later ones are not.
  expect((await run(page, "closings", "countCash", { id: uuid(), counted: 800 }, TODAY, NOW)).starting).toBe(true);
  expect((await run(page, "closings", "countCash", { id: uuid(), counted: 900 }, "2026-12-24", "2026-12-24T18:00:00.000Z")).starting).toBe(false);
  // The next day starts from the count.
  expect((await run(page, "closings", "listCash", "2026-12-25")).expected).toBe(900);
  bytes = await fingerprint(page);
  await run(page, "closings", "listCash", TODAY);
  expect(await fingerprint(page)).toBe(bytes);
});

test("a closing reads everything at once, counts a damaged row and writes nothing", async ({ launch }) => {
  const page = await opened(launch);
  const sale = uuid();
  const line = [{ description: "Mica ficticia", quantity: 1, unitPrice: 50000, unitCost: 10000 }];
  await run(page, "sales", "createSale", { id: sale, date: "2026-12-10", lines: line, payment: { cents: 20000, method: "Efectivo" }, progress: { laboratoryCost: 5000 } }, TODAY);
  await run(page, "sales", "cancelSale", sale, (await run(page, "sales", "readSale", sale, TODAY)).sale.progress, { restock: [] }, TODAY);
  await run(page, "sales", "refund", { id: uuid(), saleId: sale, cents: 5000, method: "Efectivo" }, TODAY);
  await run(page, "expenses", "createExpense", { ...EXPENSE, id: uuid() }, TODAY);
  await run(page, "expenses", "createFixedExpense", { ...FIXED, id: uuid(), amount: 31000, firstDay: "2026-12-01" });
  await sqlRun(page, "INSERT INTO expense VALUES ('damaged', '{}')");
  await sqlRun(page, "INSERT INTO sale (id, date, data) VALUES ('damaged', '2026-12-10', '{}')");

  const bytes = await fingerprint(page);
  const closing = await run(page, "closings", "readClosing", { from: "2026-12-01", to: "2026-12-31" }, TODAY);
  expect(closing.cash.total).toEqual({ received: 20000, refunded: 5000, fees: 0, expenses: 3000, net: 12000 });
  expect(closing.result).toEqual({
    sales: 50000, returns: 0, cancellations: 50000, productCost: 10000, costPutBack: 0, laboratory: 5000, fees: 0, expenses: 3000, fixed: 23000,
    total: -41000, linesWithoutCost: 0, salesWithoutLaboratoryCost: 0,
  });
  expect(closing.unreadable).toEqual({ sales: 1, returns: 0, payments: 0, expenses: 1, fixedExpenses: 0 });
  expect(await fingerprint(page)).toBe(bytes);
});
