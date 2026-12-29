/** Sales against the real database. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import type { Progress, SaleDraft } from "../src/modules/sales/domain";
import { closeDb, fingerprint, openDb, test, withDatabase } from "./helpers";

const TODAY = "2026-12-23";
const PRODUCT = { sku: "AR-01", category: "Armazón", description: "Armazón ficticio", model: "", cost: 15000 as number | null, price: 50000 as number | null, minimum: 0, active: true };

type Action = "createSale" | "updateProgress" | "cancelSale" | "addPayment" | "refund" | "addReturn" | "saveFees" | "readFees" | "readSale" | "listSales" | "salesOfPatient" | "overdueSales" | "voidPayment";
/** What it returns, or the error. */
const attempt = (p: Page, action: Action, ...args: unknown[]) =>
  p.evaluate(
    async ({ action, args }) => {
      try {
        const run = window.testApi.sales[action] as (...a: unknown[]) => Promise<unknown>;
        return { value: (await run(window.database, ...args)) as any, message: "", code: "", all: "" }; // eslint-disable-line @typescript-eslint/no-explicit-any
      } catch (e) {
        const { message, code = "", cause, stack } = e as Error & { code?: string };
        return { value: undefined, message, code, all: `${message} ${String(cause)} ${stack}` };
      }
    },
    { action, args },
  );
/** What it returns; it fails if the action does. */
const run = async (p: Page, action: Action, ...args: unknown[]) => {
  const r = await attempt(p, action, ...args);
  expect(r.message).toBe("");
  return r.value;
};
const open = async (p: Page) => {
  await openDb(p);
  return p;
};
const addProduct = (p: Page, initial = 3, changes: Partial<typeof PRODUCT> = {}) =>
  p.evaluate(
    async ({ data, initial, today }) => (await window.testApi.inventory.createProduct(window.database, data, today, initial)).id,
    { data: { ...PRODUCT, ...changes }, initial, today: TODAY },
  );
const addPatient = (p: Page) =>
  p.evaluate(async () => (await window.testApi.patients.createPatient(window.database, { name: "Persona Ficticia", phone: "4495550101", email: "", birthDate: "", guardianName: "", guardianPhone: "" }, "2026-12-23")).id);
const inventory = (p: Page) => p.evaluate(() => window.testApi.inventory.listProducts(window.database));
const stockOf = async (p: Page, id: string) => (await inventory(p)).products.find((x) => x.id === id)!.stock;
const rows = (p: Page, query: string) => p.evaluate((q) => window.database.db.values(window.testApi.sql.raw(q)) as Promise<unknown[]>, query);
const uuid = () => crypto.randomUUID();
const sell = (productId: string, changes: Partial<SaleDraft> = {}): SaleDraft => ({ id: uuid(), lines: [{ productId, quantity: 1 }], ...changes });
const breakInserts = (p: Page, table: string, when = "INSERT") =>
  p.evaluate(
    async (q) => void (await window.database.db.run(window.testApi.sql.raw(q))),
    `CREATE TEMP TRIGGER fails_${table} AFTER ${when} ON ${table} BEGIN SELECT RAISE(ABORT, 'fails'); END`,
  );
const mend = (p: Page, table: string) => p.evaluate(async (q) => void (await window.database.db.run(window.testApi.sql.raw(q))), `DROP TRIGGER fails_${table}`);

test("updating from version 6 keeps every row and counts no write", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await page.evaluate(async () => {
    window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, 6));
    for (const q of [
      "INSERT INTO patient (id, name, phone) VALUES ('uno', 'Uno Ficticio', '4495550101'), ('dos', 'Dos Ficticio', '4495550102')",
      "INSERT INTO payment VALUES ('b', 'uno', 500, '2026-12-23'), ('a', 'uno', -200, '2026-12-22'), ('c', 'dos', 1, '2026-12-01')",
      `INSERT INTO product VALUES ('p', '${JSON.stringify({ sku: "", category: "", description: "Armazón ficticio", model: "", cost: null, price: 100, minimum: 0, active: true })}')`,
      "INSERT INTO stock_movement VALUES ('m', 'p', 4, 'Inicial', '2026-12-01', NULL, '')",
    ]) await window.database.db.run(window.testApi.sql.raw(q));
  });
  const tables = ["patient", "product", "stock_movement", "version", "mark"];
  const snapshot = async () => ({
    payments: await rows(page, "SELECT rowid, id, patient_id, cents, date FROM payment ORDER BY rowid"),
    rest: await Promise.all(tables.map((t) => rows(page, `SELECT rowid, * FROM ${t} ORDER BY rowid`))),
  });
  const before = await snapshot();
  await closeDb(page);
  expect(await openDb(page)).toBe("opened");
  expect(await snapshot()).toEqual(before);
  expect(await rows(page, "SELECT sale_id, method, fee FROM payment")).toEqual(Array(3).fill([null, "", 0]));
  expect(await page.evaluate(() => window.database.copies())).toHaveLength(1);

  const bytes = await fingerprint(page);
  const refused = await page.evaluate(async () => {
    const out: string[] = [];
    for (const q of [
      "UPDATE payment SET cents = 9",
      "DELETE FROM payment",
      "INSERT OR REPLACE INTO payment (id, patient_id, cents, date) VALUES ('a', 'uno', 9, '2026-12-23')",
      "DELETE FROM patient WHERE id = 'uno'",
      "DELETE FROM patient WHERE id = 'dos'",
      "INSERT INTO payment (id, patient_id, cents, date) VALUES ('d', 'no-existe', 1, '2026-12-23')",
      "INSERT INTO payment (id, cents, date) VALUES ('d', 1, '2026-12-23')",
      "INSERT INTO payment (id, patient_id, cents, date, sale_id) VALUES ('d', 'uno', 1, '2026-12-23', 'no-existe')",
      "INSERT INTO payment (id, patient_id, cents, date, fee) VALUES ('d', 'uno', 1, '2026-12-23', -1)",
      "INSERT INTO payment (id, patient_id, cents, date) VALUES ('d', 'uno', 0, '2026-12-23')",
    ]) out.push(await window.database.db.run(window.testApi.sql.raw(q)).then(() => `allowed: ${q}`, () => "refused"));
    return out;
  });
  expect(refused).toEqual(Array(10).fill("refused"));
  // A patient without payments is still not deleted, and a new payment counts as a write.
  expect(await fingerprint(page)).toBe(bytes);
  const version = async () => Number(((await rows(page, "SELECT number FROM version")) as number[][])[0]![0]);
  const counted = await version();
  await rows(page, "INSERT INTO payment (id, patient_id, cents, date) VALUES ('new', 'uno', 1, '2026-12-23')");
  expect(await version()).toBe(counted + 1);
});

test("a sale takes its snapshot, its stock and its first payment with the fee", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page);
  const patient = await addPatient(page);
  await run(page, "saveFees", await run(page, "readFees"), { "Efectivo": 0, "Tarjeta de débito": 250, "Tarjeta de crédito": 350, "Transferencia": 0 });
  const draft: SaleDraft = {
    id: uuid(), patientId: patient, discount: 1000,
    lines: [{ productId: product, quantity: 2, description: "no vale", unitCost: 1 }, { productId: null, description: "Mica ficticia", quantity: 1, unitPrice: 30000 }],
    progress: { dueDates: [{ date: "2026-12-30", cents: 29000 }] },
    payment: { cents: 100000, method: "Tarjeta de crédito" },
  };
  const sale = await run(page, "createSale", draft, TODAY);
  expect(sale).toMatchObject({ date: TODAY, total: 129000, paid: 100000, owed: 29000, toRefund: 0, overdue: 0, status: "Solicitado", folio: expect.stringMatching(/^261223-[0-9A-V]{4}$/) });
  expect(sale.lines[0]).toEqual({ productId: product, description: "Armazón ficticio", quantity: 2, unitPrice: 50000, unitCost: 15000 });
  expect(sale.progress.duePaid).toBe(100000);
  expect(await stockOf(page, product)).toBe(1);
  expect(await rows(page, "SELECT kind, quantity FROM stock_movement")).toEqual([["Inicial", 3]]);
  expect((await run(page, "readSale", sale.id, TODAY)).payments).toEqual([{ id: sale.id, patientId: patient, saleId: sale.id, cents: 100000, date: TODAY, method: "Tarjeta de crédito", fee: 3500 }]);
  expect((await run(page, "salesOfPatient", patient, TODAY)).sales).toHaveLength(1);

  // The down payment does not cover what was scheduled afterwards.
  expect((await run(page, "overdueSales", "2026-12-30")).sales).toEqual([]);
  expect((await run(page, "overdueSales", "2026-12-31")).sales[0].overdue).toBe(29000);
  await run(page, "addPayment", { id: uuid(), saleId: sale.id, cents: 9000, method: "Efectivo" }, TODAY);
  expect((await run(page, "overdueSales", "2026-12-31")).sales[0].overdue).toBe(20000);

  // The stock of an exit or a count includes what was sold.
  const move = (kind: string, quantity: number) =>
    page.evaluate(async (m) => window.testApi.inventory.recordMovement(window.database, m as never, "2026-12-23").then((r) => r?.quantity ?? 0, (e: { code: string }) => e.code), { productId: product, kind, quantity, reason: "Motivo ficticio" });
  expect(await move("Salida", 2)).toBe("not-enough-stock");
  expect(await move("Ajuste", 1)).toBe(0);
  expect((await page.evaluate((id) => window.testApi.inventory.readProduct(window.database, id), product)).product.stock).toBe(1);
});

test("what cannot be sold writes nothing", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page, 1);
  const unpriced = await addProduct(page, 5, { sku: "AR-02", price: null });
  const off = await addProduct(page, 5, { sku: "AR-03", active: false });
  const bytes = await fingerprint(page);
  const refused = async (changes: Partial<SaleDraft>) => (await attempt(page, "createSale", sell(product, changes), TODAY)).message;
  // Lines of one product add up.
  expect(await refused({ lines: [{ productId: product, quantity: 1 }, { productId: product, quantity: 1 }] })).toContain("existencia suficiente");
  expect(await refused({ lines: [{ productId: unpriced, quantity: 1 }] })).toContain("precio");
  expect(await refused({ lines: [{ productId: unpriced, quantity: 1, unitPrice: 0 }] })).toContain("precio");
  expect(await refused({ lines: [{ productId: off, quantity: 1 }] })).toContain("ya no está disponible");
  expect(await refused({ lines: [{ productId: "no-existe", quantity: 1 }] })).toContain("ya no está disponible");
  expect(await refused({ patientId: "no-existe" })).toContain("paciente");
  expect(await refused({ warrantyOf: "no-existe" })).toContain("garantía");
  expect(await refused({ discount: 50001 })).toContain("descuento");
  expect(await refused({ payment: { cents: 50001, method: "Efectivo" } })).toContain("mayor que el total");
  expect(await refused({ payment: { cents: 40000, method: "Efectivo" }, progress: { dueDates: [{ date: TODAY, cents: 10001 }] } })).toContain("suman más");
  expect(await fingerprint(page)).toBe(bytes);
});

test("what fails halfway leaves nothing, and its error carries no data", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page);
  const draft = sell(product, { note: "secreto ficticio", payment: { cents: 12345, method: "Efectivo" } });
  for (const table of ["payment", "sale_progress", "sale"]) {
    const bytes = await fingerprint(page);
    await breakInserts(page, table);
    const { message, all } = await attempt(page, "createSale", draft, TODAY);
    expect(message).toMatch(/^No se pudo guardar .*no se cambió nada\.$/);
    for (const secret of ["secreto", "12345", draft.id]) expect(all).not.toContain(secret);
    await mend(page, table);
    expect(await fingerprint(page)).toBe(bytes);
  }
  const sale = await run(page, "createSale", draft, TODAY);
  const bytes = await fingerprint(page);
  await breakInserts(page, "payment");
  await breakInserts(page, "sale_return");
  await breakInserts(page, "sale_progress", "UPDATE");
  expect((await attempt(page, "addPayment", { id: uuid(), saleId: sale.id, cents: 1, method: "Efectivo" }, TODAY)).message).toContain("No se pudo guardar el pago");
  expect((await attempt(page, "addReturn", { id: uuid(), saleId: sale.id, credited: 1, products: [], reason: "x" }, TODAY)).message).toContain("No se pudo guardar la devolución");
  expect((await attempt(page, "cancelSale", sale.id, sale.progress, { restock: [product] }, TODAY)).message).toContain("No se pudo guardar la venta");
  for (const table of ["payment", "sale_return", "sale_progress"]) await mend(page, table);
  expect(await fingerprint(page)).toBe(bytes);
});

test("saving twice saves once, and with other data it fails", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page, 1);
  // With a fee charged, so that the refund can give some back.
  await run(page, "saveFees", await run(page, "readFees"), { "Efectivo": 0, "Tarjeta de débito": 100, "Tarjeta de crédito": 0, "Transferencia": 0 });
  const draft = sell(product, { payment: { cents: 1000, method: "Tarjeta de débito" }, progress: { dueDates: [{ date: TODAY, cents: 100 }] } });
  // At once, as a double tap: the last unit is sold once.
  const [first, second] = await Promise.all([attempt(page, "createSale", draft, TODAY), attempt(page, "createSale", draft, TODAY)]);
  expect([first.message, second.message]).toEqual(["", ""]);
  expect(second.value).toEqual(first.value);
  const payment = { id: uuid(), saleId: draft.id, cents: 2000, method: "Tarjeta de débito" };
  const returned = { id: uuid(), saleId: draft.id, credited: 49000, products: [{ productId: product, quantity: 1 }], reason: "Motivo ficticio" };
  await run(page, "addPayment", payment, TODAY);
  await run(page, "addReturn", returned, TODAY);
  const money = { id: uuid(), saleId: draft.id, cents: 2000, method: "Efectivo", feeReturned: 5 };
  await run(page, "refund", money, TODAY);
  // The product changes and another day comes before a late retry.
  await page.evaluate(async (id) => {
    const { inventory } = window.testApi;
    const { product } = await inventory.readProduct(window.database, id);
    await inventory.updateProduct(window.database, id, product, { ...product, price: 1, description: "Otra ficticia", active: false });
  }, product);
  const bytes = await fingerprint(page);
  await run(page, "createSale", draft, "2026-12-24");
  await run(page, "addPayment", payment, "2026-12-24");
  await run(page, "addReturn", returned, "2026-12-24");
  await run(page, "refund", money, "2026-12-24");
  const repeated = "ya se había guardado con otros datos";
  for (const changes of [
    { discount: 1 }, { note: "otra" }, { lines: [{ productId: product, quantity: 2 }] }, { payment: { cents: 1001, method: "Tarjeta de débito" as const } },
    { payment: undefined }, { progress: {} },
  ]) expect((await attempt(page, "createSale", { ...draft, ...changes }, TODAY)).message, JSON.stringify(changes)).toContain(repeated);
  expect((await attempt(page, "addPayment", { ...payment, cents: 2001 }, TODAY)).message).toContain(repeated);
  expect((await attempt(page, "addPayment", { ...money, feeReturned: 0 }, TODAY)).message).toContain(repeated);
  expect((await attempt(page, "refund", { ...money, cents: 1999 }, TODAY)).message).toContain(repeated);
  expect((await attempt(page, "addReturn", { ...returned, credited: 1 }, TODAY)).message).toContain(repeated);
  expect(await fingerprint(page)).toBe(bytes);
  expect(await rows(page, "SELECT count(*) FROM payment")).toEqual([[3]]);
});

test("progress is edited against what was opened; charges, returns and refunds have limits", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page, 3);
  const sale = await run(page, "createSale", sell(product, { lines: [{ productId: product, quantity: 2 }], payment: { cents: 60000, method: "Efectivo" } }), TODAY);
  const fields = ({ status, laboratory, laboratoryCost, lens, treatments, promisedDate, dueDates, note }: Progress) =>
    ({ status, laboratory, laboratoryCost, lens, treatments, promisedDate, dueDates, note });
  const next = await run(page, "updateProgress", sale.id, sale.progress, { ...fields(sale.progress), status: "En proceso", laboratoryCost: 700, dueDates: [{ date: TODAY, cents: 40000 }] }, TODAY);
  expect(next).toMatchObject({ status: "En proceso", duePaid: 60000 });
  expect(await attempt(page, "updateProgress", sale.id, sale.progress, fields(sale.progress), TODAY)).toMatchObject({ code: "stale" });
  expect((await attempt(page, "updateProgress", sale.id, next, { ...fields(next), dueDates: [{ date: TODAY, cents: 40001 }] }, TODAY)).message).toContain("suman más");

  const id = () => ({ id: uuid(), saleId: sale.id, method: "Efectivo" });
  expect((await attempt(page, "addPayment", { ...id(), cents: 40001 }, TODAY)).message).toContain("mayor que lo que se debe");
  expect((await attempt(page, "addPayment", { ...id(), cents: 0 }, TODAY)).message).toContain("mayor que cero");
  expect((await attempt(page, "refund", { ...id(), cents: 1 }, TODAY)).message).toContain("a favor");
  await run(page, "addPayment", { ...id(), cents: 10000 }, TODAY);
  // Changing something else keeps what the schedule counts from.
  expect(await run(page, "updateProgress", sale.id, next, { ...fields(next), status: "Listo" }, TODAY)).toMatchObject({ duePaid: 60000 });

  const back = (changes: object) => attempt(page, "addReturn", { id: uuid(), saleId: sale.id, credited: 0, products: [], reason: "Motivo ficticio", ...changes }, TODAY);
  expect((await back({ products: [{ productId: product, quantity: 3 }] })).message).toContain("por devolver");
  expect((await back({ products: [{ productId: product, quantity: 1 }, { productId: product, quantity: 2 }] })).message).toContain("por devolver");
  expect((await back({ credited: 100001 })).message).toContain("abono");
  expect((await back({ credited: 80000, products: [{ productId: product, quantity: 1 }] })).message).toBe("");
  expect((await back({ products: [{ productId: product, quantity: 2 }] })).message).toContain("por devolver");
  expect((await back({ credited: 20001 })).message).toContain("abono");
  expect(await stockOf(page, product)).toBe(2);
  expect((await run(page, "readSale", sale.id, TODAY)).sale).toMatchObject({ returned: 80000, owed: 0, toRefund: 50000, overdue: 0 });
  expect((await attempt(page, "refund", { ...id(), cents: 50001 }, TODAY)).message).toContain("a favor");
  expect(await run(page, "refund", { ...id(), cents: 50000 }, TODAY)).toMatchObject({ cents: -50000, fee: 0 });
  expect((await run(page, "readSale", sale.id, TODAY)).sale).toMatchObject({ paid: 20000, owed: 0, toRefund: 0 });
});

test("a cancelled sale is final: it owes nothing and only takes refunds", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page, 3);
  const free = { productId: null, description: "Mica ficticia", quantity: 1, unitPrice: 500 };
  const sale = await run(page, "createSale", { id: uuid(), lines: [{ productId: product, quantity: 2 }, free], payment: { cents: 30000, method: "Efectivo" } }, TODAY);
  expect((await attempt(page, "cancelSale", sale.id, sale.progress, { restock: ["otro"] }, TODAY)).message).toContain("no está en la venta");
  const cancelled = await run(page, "cancelSale", sale.id, sale.progress, { restock: [product] }, TODAY);
  expect(cancelled.cancelled).toEqual({ date: TODAY, restock: [product] });
  expect(await stockOf(page, product)).toBe(3);
  const bytes = await fingerprint(page);
  // The same tap twice.
  expect(await run(page, "cancelSale", sale.id, sale.progress, { restock: [product] }, "2026-12-24")).toEqual(cancelled);
  for (const r of [
    await attempt(page, "cancelSale", sale.id, cancelled, { restock: [] }, TODAY),
    await attempt(page, "updateProgress", sale.id, cancelled, { ...cancelled }, TODAY),
    await attempt(page, "addPayment", { id: uuid(), saleId: sale.id, cents: 1, method: "Efectivo" }, TODAY),
    await attempt(page, "addReturn", { id: uuid(), saleId: sale.id, credited: 1, products: [], reason: "x" }, TODAY),
  ]) expect(r.message).toContain("cancelada");
  expect(await fingerprint(page)).toBe(bytes);
  expect((await run(page, "readSale", sale.id, TODAY)).sale).toMatchObject({ status: "Cancelado", owed: 0, toRefund: 30000 });
  await run(page, "refund", { id: uuid(), saleId: sale.id, cents: 30000, method: "Efectivo" }, TODAY);
  expect((await run(page, "readSale", sale.id, TODAY)).sale).toMatchObject({ owed: 0, toRefund: 0, paid: 0 });
});

test("a refund gives back no more fee than the sale still carries", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page);
  await run(page, "saveFees", await run(page, "readFees"), { "Efectivo": 0, "Tarjeta de débito": 0, "Tarjeta de crédito": 350, "Transferencia": 0 });
  const sale = await run(page, "createSale", sell(product, { payment: { cents: 50000, method: "Tarjeta de crédito" } }), TODAY);
  await run(page, "cancelSale", sale.id, sale.progress, { restock: [product] }, TODAY);
  const money = (cents: number, feeReturned: number) => ({ id: uuid(), saleId: sale.id, cents, method: "Efectivo", feeReturned });
  const refused = async (draft: object) => {
    const bytes = await fingerprint(page);
    expect((await attempt(page, "refund", draft, TODAY)).message).toBe("La comisión devuelta es mayor que la cobrada en esta venta; no se guardó nada.");
    expect(await fingerprint(page)).toBe(bytes);
  };
  await refused(money(20000, 1751));
  await run(page, "refund", money(20000, 1000), TODAY);
  await refused(money(10000, 751));
  const last = money(10000, 750);
  await run(page, "refund", last, TODAY);
  // Saved twice, when nothing is left to give back.
  expect(await run(page, "refund", last, TODAY)).toMatchObject({ fee: -750 });
  await refused(money(1000, 1));
});

test("a warranty is a sale at zero with its cost, linked to the original", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page, 2);
  const original = await run(page, "createSale", sell(product), TODAY);
  const warranty = await run(page, "createSale", sell(product, { warrantyOf: original.id }), TODAY);
  expect(warranty).toMatchObject({ total: 0, owed: 0, warrantyOf: original.id });
  expect(warranty.lines[0]).toMatchObject({ unitPrice: 0, unitCost: 15000 });
  expect(await stockOf(page, product)).toBe(0);
  expect((await run(page, "readSale", original.id, TODAY)).warranties.map((s: { id: string }) => s.id)).toEqual([warranty.id]);
});

test("one damaged sale does not break the lists or the inventory, and is counted", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page, 5);
  const good = await run(page, "createSale", sell(product), TODAY);
  await rows(page, "INSERT INTO sale VALUES ('damaged', NULL, '2026-12-23', '{}')");
  await rows(page, "INSERT INTO sale_progress VALUES ('damaged', 'null')");
  expect(await run(page, "listSales", TODAY)).toMatchObject({ sales: [{ id: good.id }], unreadable: 1 });
  expect(await inventory(page)).toMatchObject({ products: [{ stock: 4 }], unreadable: 0, unreadableSales: 1 });
  expect((await attempt(page, "readSale", "damaged", TODAY)).message).toContain("No se puede mostrar");
  expect((await attempt(page, "addPayment", { id: uuid(), saleId: "damaged", cents: 1, method: "Efectivo" }, TODAY)).message).toContain("No se puede mostrar");
});

test("sales, returns and their progress are not edited or deleted as the tables forbid", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page);
  const sale = await run(page, "createSale", sell(product), TODAY);
  await run(page, "addReturn", { id: uuid(), saleId: sale.id, credited: 1, products: [], reason: "x" }, TODAY);
  const bytes = await fingerprint(page);
  const out = await page.evaluate(async () => {
    const results: string[] = [];
    for (const q of [
      "UPDATE sale SET date = '2026-01-01'", "DELETE FROM sale", "UPDATE sale_return SET credited = 9", "DELETE FROM sale_return",
      "DELETE FROM sale_progress", "UPDATE sale_progress SET id = 'q'", "UPDATE sale_progress SET data = 'x'",
      "INSERT INTO sale_progress VALUES ('no-existe', '{}')", "INSERT INTO sale_return VALUES ('q', 'no-existe', '2026-12-23', 1, '[]', '')",
    ]) results.push(await window.database.db.run(window.testApi.sql.raw(q)).then(() => `allowed: ${q}`, () => "refused"));
    return results;
  });
  expect(out).toEqual(Array(9).fill("refused"));
  expect(await fingerprint(page)).toBe(bytes);
});

test("fees saved against what was opened; a stale value saves nothing", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const none = await run(page, "readFees");
  const mine = { ...none, "Tarjeta de débito": 250 };
  await run(page, "saveFees", none, mine);
  const bytes = await fingerprint(page);
  // Another form that still shows what was there before.
  const stale = await attempt(page, "saveFees", none, { ...none, "Transferencia": 100 });
  expect(stale).toMatchObject({ code: "stale", message: "Las comisiones cambiaron desde que las abriste; no se guardó nada." });
  // Saving again what is stored is not a change, whatever was opened.
  await run(page, "saveFees", none, mine);
  expect(await fingerprint(page)).toBe(bytes);
  expect(await run(page, "readFees")).toEqual(mine);
  await run(page, "saveFees", mine, { ...mine, "Transferencia": 100 });
  expect(await run(page, "readFees")).toEqual({ ...mine, "Transferencia": 100 });
  // A fee stored for cash is read as none, does not make a form stale, and is never written again.
  await rows(page, `UPDATE setting SET value = '{"Efectivo":500,"Transferencia":100}' WHERE key = 'payment-fees'`);
  const read = await run(page, "readFees");
  expect(read).toEqual({ ...none, "Transferencia": 100 });
  await run(page, "saveFees", read, { ...read, "Efectivo": 300, "Transferencia": 200 });
  expect(await rows(page, "SELECT value FROM setting WHERE key = 'payment-fees'")).toEqual([[JSON.stringify({ ...none, "Transferencia": 200 })]]);
});

test("each sale of a list gets only its own payments and returns", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page, 5);
  const one = await run(page, "createSale", sell(product, { payment: { cents: 100, method: "Efectivo" } }), TODAY);
  const two = await run(page, "createSale", sell(product, { payment: { cents: 200, method: "Efectivo" } }), TODAY);
  await run(page, "addPayment", { id: uuid(), saleId: one.id, cents: 30, method: "Efectivo" }, TODAY);
  await run(page, "addReturn", { id: uuid(), saleId: two.id, credited: 7, products: [], reason: "x" }, TODAY);
  const list = (await run(page, "listSales", TODAY)).sales as { id: string; paid: number; returned: number }[];
  expect(Object.fromEntries(list.map((s) => [s.id, [s.paid, s.returned]]))).toEqual({ [one.id]: [130, 0], [two.id]: [200, 7] });
});

test("a return is only voided when it looks repeated, whole or not at all, and the original stays", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page);
  const sale = await run(page, "createSale", sell(product, { lines: [{ productId: product, quantity: 3 }] }), TODAY);
  const give = () => ({ id: uuid(), saleId: sale.id, credited: 50000, products: [{ productId: product, quantity: 1 }], reason: "Motivo ficticio" });
  const first = give();
  await run(page, "addReturn", first, TODAY);
  const review = (returnId: string, voided: boolean) => page.evaluate(async ({ saleId, returnId, voided, today }) => {
    try {
      await window.testApi.sales.reviewReturn(window.database, saleId, returnId, { voided }, today);
      return "";
    } catch (e) {
      return (e as Error).message;
    }
  }, { saleId: sale.id, returnId, voided, today: TODAY });
  const read = () => run(page, "readSale", sale.id, TODAY);
  expect(await review(first.id, true)).toContain("cambió desde que la viste");

  // What a merge would bring: the same one with another id.
  await rows(page, `INSERT INTO sale_return SELECT 'ffffffff', sale_id, date, credited, products, reason FROM sale_return RETURNING id`);
  expect((await read()).repeated).toEqual(["ffffffff"]);
  expect((await attempt(page, "addReturn", give(), TODAY)).message).toContain("Primero revisa");

  await breakInserts(page, "return_review");
  const before = await fingerprint(page);
  expect(await review("ffffffff", true)).toContain("No se pudo guardar");
  expect(await review("ffffffff", false)).toContain("No se pudo guardar");
  expect(await fingerprint(page)).toBe(before);
  await mend(page, "return_review");

  // An answer that cannot be read does not block answering.
  await rows(page, `INSERT INTO return_review VALUES ('ffffffff', '{}') RETURNING id`);
  expect(await review("ffffffff", true)).toBe("");
  const bytes = await fingerprint(page);
  // Again the same way writes nothing; the other way is refused.
  expect(await review("ffffffff", true)).toBe("");
  expect(await fingerprint(page)).toBe(bytes);
  expect(await review("ffffffff", false)).toContain("cambió desde que la viste");
  const detail = await read();
  expect([detail.returns.length, detail.voided.length, detail.sale.returned]).toEqual([1, 1, 50000]);
  expect(await rows(page, "SELECT count(*) FROM sale_return")).toEqual([[2]]);

  // One like another that the form did not show, because it arrived while typing, is asked about.
  await run(page, "addReturn", give(), TODAY);
  expect((await read()).repeated).toHaveLength(1);
});

test("updating from version 10 keeps every row and counts no write; a failure halfway changes nothing", async ({ launch }) => {
  const page = await withDatabase(await launch());
  const openTen = () =>
    page.evaluate(async () => {
      window.database = await window.testApi.openDatabase(window.testApi.MIGRATIONS.slice(0, 10));
    });
  await openTen();
  const sql = (q: string) => page.evaluate(async (q) => void (await window.database.db.run(window.testApi.sql.raw(q))), q);
  await sql("INSERT INTO patient (id, name, phone) VALUES ('uno', 'Uno Ficticio', '4495550101')");
  await sql("INSERT INTO appointment VALUES ('a', '{}')");
  const snapshot = async () => Promise.all(["patient", "appointment", "version", "mark"].map((t) => rows(page, `SELECT rowid, * FROM ${t} ORDER BY rowid`)));
  const before = await snapshot();
  // The last trigger of the migration cannot be created: the table does not stay either.
  await sql("CREATE TRIGGER return_review_no_delete BEFORE DELETE ON patient BEGIN SELECT 1; END");
  await closeDb(page);
  expect(await openDb(page)).toBe("migration");
  await openTen();
  expect(await snapshot()).toEqual(before);
  expect(await rows(page, "SELECT name FROM sqlite_master WHERE name = 'return_review'")).toEqual([]);
  await sql("DROP TRIGGER return_review_no_delete");
  await closeDb(page);
  expect(await openDb(page)).toBe("opened");
  expect(await snapshot()).toEqual(before);
  await sql(`INSERT INTO return_review VALUES ('r', '{"voided":true}')`);
  const refused = await page.evaluate(async () => {
    const out: string[] = [];
    for (const q of ["UPDATE return_review SET id = 'x'", "DELETE FROM return_review"])
      out.push(await window.database.db.run(window.testApi.sql.raw(q)).then(() => "done", () => "refused"));
    return out;
  });
  expect(refused).toEqual(["refused", "refused"]);
});

test("a charge typed wrong is voided: balance, cash and closing are those of a day without it", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const product = await addProduct(page);
  await run(page, "saveFees", await run(page, "readFees"), { "Efectivo": 0, "Tarjeta de débito": 0, "Tarjeta de crédito": 1000, "Transferencia": 0 });
  const sale = await run(page, "createSale", sell(product, { lines: [{ productId: product, quantity: 2 }], payment: { cents: 10000, method: "Tarjeta de crédito" } }), TODAY);
  const wrong = uuid();
  await run(page, "addPayment", { id: wrong, saleId: sale.id, cents: 50000, method: "Efectivo" }, TODAY);
  const read = () => run(page, "readSale", sale.id, TODAY);
  const money = () => page.evaluate(async (day) => {
    const { cash } = await window.testApi.closings.readClosing(window.database, { from: day, to: day }, day);
    return { received: cash.total.received, fees: cash.total.fees };
  }, TODAY);
  const before = await money();

  await breakInserts(page, "payment");
  const bytes = await fingerprint(page);
  expect((await attempt(page, "voidPayment", sale.id, wrong, TODAY)).message).toContain("No se pudo guardar");
  expect(await fingerprint(page)).toBe(bytes);
  await mend(page, "payment");

  await run(page, "voidPayment", sale.id, wrong, TODAY);
  const after = await read();
  expect([after.sale.paid, after.payments.length, after.voidedPayments.map((p: { id: string }) => p.id)]).toEqual([10000, 1, [wrong]]);
  expect(await money()).toEqual({ received: before.received - 50000, fees: before.fees });
  const once = await fingerprint(page);
  await run(page, "voidPayment", sale.id, wrong, TODAY);
  // Repeating the save that was voided does not bring it back.
  await run(page, "addPayment", { id: wrong, saleId: sale.id, cents: 50000, method: "Efectivo" }, TODAY);
  expect(await fingerprint(page)).toBe(once);

  // The first payment, with its fee.
  await run(page, "voidPayment", sale.id, sale.id, TODAY);
  expect((await read()).sale.paid).toBe(0);
  expect(await money()).toEqual({ received: 0, fees: 0 });

  // Not what was already refunded, nor a refund, nor what is not of this sale.
  const paid = uuid();
  await run(page, "addPayment", { id: paid, saleId: sale.id, cents: 50000, method: "Efectivo" }, TODAY);
  await run(page, "cancelSale", sale.id, (await read()).sale.progress, { restock: [] }, TODAY);
  const back = uuid();
  await run(page, "refund", { id: back, saleId: sale.id, cents: 100, method: "Efectivo" }, TODAY);
  const kept = await fingerprint(page);
  expect((await attempt(page, "voidPayment", sale.id, paid, TODAY)).message).toContain("Ya se reembolsó");
  expect((await attempt(page, "voidPayment", sale.id, back, TODAY)).message).toContain("No se encontró ese cobro");
  expect((await attempt(page, "voidPayment", sale.id, uuid(), TODAY)).message).toContain("No se encontró ese cobro");
  expect(await fingerprint(page)).toBe(kept);
});

test("after voiding the down payment, confirming the same dates makes what is overdue right again", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const sale = await run(page, "createSale", sell(await addProduct(page), { progress: { dueDates: [{ date: "2026-12-30", cents: 25000 }] }, payment: { cents: 5000, method: "Efectivo" } }), TODAY);
  await run(page, "voidPayment", sale.id, sale.id, TODAY);
  await run(page, "addPayment", { id: uuid(), saleId: sale.id, cents: 25000, method: "Efectivo" }, TODAY);
  const overdue = async () => (await run(page, "readSale", sale.id, "2026-12-31")).sale.overdue;
  expect(await overdue()).toBe(5000);
  const { progress } = (await run(page, "readSale", sale.id, TODAY)).sale;
  await run(page, "updateProgress", sale.id, progress, progress, TODAY);
  expect(await overdue()).toBe(5000);
  await run(page, "updateProgress", sale.id, progress, progress, TODAY, true);
  expect(await overdue()).toBe(25000);
});
