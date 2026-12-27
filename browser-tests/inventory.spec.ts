/** Products and stock movements against the real database. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import type { MovementDraft, Product, ProductDraft } from "../src/modules/inventory/domain";
import { closeDb, fingerprint, openDb, test, withDatabase } from "./helpers";

const TODAY = "2026-12-23";
const draft: ProductDraft = { sku: "AR-01", category: "Armazón", description: "Armazón ficticio", model: "", cost: 15000, price: 50000, minimum: 2, active: true };

const create = (p: Page, data: ProductDraft = draft, initial = 0) =>
  p.evaluate(({ data, initial, today }) => window.testApi.inventory.createProduct(window.database, data, today, initial), { data, initial, today: TODAY });
/** What it returns, or the error. */
const attempt = (p: Page, action: { create?: ProductDraft; initial?: number; opened?: Product; draft?: ProductDraft; move?: MovementDraft; allow?: boolean }) =>
  p.evaluate(
    async ({ create, initial, opened, draft, move, allow, today }) => {
      const { inventory } = window.testApi;
      try {
        const value = move
          ? await inventory.recordMovement(window.database, move, today, allow)
          : opened
            ? await inventory.updateProduct(window.database, opened.id, opened, draft!)
            : await inventory.createProduct(window.database, create!, today, initial);
        return { value, message: "", code: "", all: "" };
      } catch (e) {
        const { message, code = "", cause, stack } = e as Error & { code?: string };
        return { value: undefined, message, code, all: `${message} ${String(cause)} ${stack}` };
      }
    },
    { ...action, today: TODAY },
  );
const list = (p: Page) => p.evaluate(() => window.testApi.inventory.listProducts(window.database));
const read = (p: Page, id: string) => p.evaluate((id) => window.testApi.inventory.readProduct(window.database, id), id);
const open = async (p: Page) => {
  await openDb(p);
  return p;
};
const breakInserts = (p: Page, table: string, when = "INSERT") =>
  p.evaluate(
    async ({ table, when }) =>
      void (await window.database.db.run(window.testApi.sql.raw(`CREATE TEMP TRIGGER fails_${table}_${when} AFTER ${when} ON ${table} BEGIN SELECT RAISE(ABORT, 'fails'); END`))),
    { table, when },
  );

test("creates with its initial stock, moves it and keeps after reopening", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const created = await create(page, draft, 5);
  const other = await create(page, { ...draft, sku: "", cost: null }, 0);
  const move = (m: Partial<MovementDraft>) => attempt(page, { move: { productId: created.id, kind: "Entrada", quantity: 1, reason: "Motivo ficticio", ...m } });

  expect((await move({ quantity: 3, unitCost: 17000, date: "2026-12-01" })).value).toMatchObject({ quantity: 3, unitCost: 17000, date: "2026-12-01" });
  expect((await move({ kind: "Salida", quantity: 6, unitCost: 1 })).value).toMatchObject({ quantity: -6, unitCost: null, date: TODAY });
  // 2 by the records and 7 on the shelf.
  expect((await move({ kind: "Ajuste", quantity: 7 })).value).toMatchObject({ quantity: 5, kind: "Ajuste" });
  const bytes = await fingerprint(page);
  expect(await move({ kind: "Ajuste", quantity: 7 })).toMatchObject({ value: null, message: "" });
  expect(await fingerprint(page)).toBe(bytes);

  await closeDb(page);
  await openDb(page);
  const { product, movements, unreadable } = await read(page, created.id);
  // The entry's cost does not change the product's.
  expect(product).toEqual({ ...created, stock: 7, low: false });
  expect(unreadable).toBe(0);
  expect(movements.map((m) => m.date)).toEqual([TODAY, TODAY, TODAY, "2026-12-01"]);
  expect(movements.find((m) => m.kind === "Inicial")).toMatchObject({ quantity: 5, unitCost: 15000, date: TODAY });
  expect((await list(page)).products).toEqual(expect.arrayContaining([product, { ...other, stock: 0, low: true }]));
});

test("movements of the same day come out with the last recorded first", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const { id } = await create(page, draft, 1);
  const reasons = ["uno", "dos", "tres", "cuatro", "cinco", "seis"];
  for (const reason of reasons) await attempt(page, { move: { productId: id, kind: "Entrada", quantity: 1, reason } });
  await attempt(page, { move: { productId: id, kind: "Entrada", quantity: 1, reason: "antes", date: "2026-12-01" } });
  expect((await read(page, id)).movements.map((m) => m.reason)).toEqual([...reasons].reverse().concat("", "antes"));
});

test("an exit larger than the stock is recorded only when confirmed", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const { id } = await create(page, draft, 2);
  const move: MovementDraft = { productId: id, kind: "Salida", quantity: 3, reason: "Motivo ficticio" };
  const bytes = await fingerprint(page);
  expect(await attempt(page, { move })).toMatchObject({ code: "not-enough-stock" });
  expect(await fingerprint(page)).toBe(bytes);
  expect((await attempt(page, { move, allow: true })).value).toMatchObject({ quantity: -3 });
  expect((await list(page)).products[0]).toMatchObject({ stock: -1, low: true });
  // Counting puts it right.
  expect((await attempt(page, { move: { ...move, kind: "Ajuste", quantity: 0 } })).value).toMatchObject({ quantity: 1 });
});

test("an edit against an old value, a repeated SKU and an unchanged edit write nothing", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const opened = await create(page);
  const second = await create(page, { ...draft, sku: "AR-02" });
  const { value: newer } = await attempt(page, { opened, draft: { ...draft, price: 60000 } });
  const bytes = await fingerprint(page);
  for (let i = 0; i < 2; i++) expect(await attempt(page, { opened, draft: { ...draft, price: 1 } })).toMatchObject({ code: "stale" });
  expect(await attempt(page, { create: { ...draft, sku: " ar-01 " }, initial: 4 })).toMatchObject({ code: "repeated-sku", message: "Ya hay un producto con ese SKU; no se guardó nada." });
  expect((await attempt(page, { opened: second, draft: { ...second, sku: "ar-01" } })).message).toContain("Ya hay un producto con ese SKU");
  expect((await attempt(page, { opened: newer as Product, draft: { ...(newer as Product), description: "  Armazón ficticio " } })).message).toBe("");
  expect(await fingerprint(page)).toBe(bytes);
  // Its own SKU is not repeated, and deactivating is an edit.
  expect((await attempt(page, { opened: newer as Product, draft: { ...(newer as Product), sku: "ar-01", active: false } })).message).toBe("");
});

test("a SKU that a merge repeated does not stop editing the rest", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const opened = await create(page);
  await page.evaluate(() => window.database.db.run(window.testApi.sql`INSERT INTO product SELECT 'twin', data FROM product`));
  expect((await attempt(page, { opened, draft: { ...draft, price: 1 } })).message).toBe("");
});

test("what fails halfway changes nothing and its error does not carry what was typed", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const opened = await create(page, draft, 1);
  const bytes = await fingerprint(page);
  const secret = { ...draft, sku: "SECRETO", description: "secreto ficticio" };
  const move: MovementDraft = { productId: opened.id, kind: "Entrada", quantity: 1, reason: "secreto ficticio" };

  // The product is written and the movement fails: neither stays.
  await breakInserts(page, "stock_movement");
  const halfway = await attempt(page, { create: secret, initial: 3 });
  const moved = await attempt(page, { move });
  expect(halfway.message).toBe("No se pudo guardar el movimiento; no se cambió nada.");
  expect(moved.message).toBe(halfway.message);
  await breakInserts(page, "product");
  await breakInserts(page, "product", "UPDATE");
  const updated = await attempt(page, { opened, draft: secret });
  const inserted = await attempt(page, { create: secret });
  for (const { message } of [updated, inserted]) expect(message).toBe("No se pudo guardar el producto; no se cambió nada.");
  for (const { all } of [halfway, moved, updated, inserted]) expect(all.toLowerCase()).not.toContain("secreto");
  expect((await attempt(page, { move: { ...move, productId: "no-existe" } })).message).toContain("No se encontró");
  expect(await fingerprint(page)).toBe(bytes);
  expect((await list(page)).products).toHaveLength(1);
});

test("a movement is not edited or deleted, a product keeps its id, and the table checks signs", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const { id } = await create(page, draft, 1);
  const bytes = await fingerprint(page);
  const results = await page.evaluate(async (id) => {
    const { sql } = window.testApi;
    const movement = (kind: string, quantity: number) => sql`INSERT INTO stock_movement VALUES (${kind + quantity}, ${id}, ${quantity}, ${kind}, '2026-12-23', NULL, '')`;
    const queries = [
      sql`UPDATE stock_movement SET quantity = 9`,
      sql`DELETE FROM stock_movement`,
      sql`INSERT OR REPLACE INTO stock_movement SELECT id, product_id, 9, kind, date, unit_cost, reason FROM stock_movement`,
      sql`UPDATE product SET id = 'q'`,
      sql`DELETE FROM product`,
      sql`UPDATE product SET data = 'not json'`,
      movement("Inicial", -1),
      movement("Entrada", -1),
      movement("Salida", 1),
      movement("Ajuste", 0),
      movement("Venta", 1),
      sql`INSERT INTO stock_movement VALUES ('q', 'no-existe', 1, 'Entrada', '2026-12-23', NULL, '')`,
    ];
    const out: string[] = [];
    for (const q of queries) out.push(await window.database.db.run(q).then(() => "allowed", () => "rejected"));
    return out;
  }, id);
  expect(results).toEqual(Array(12).fill("rejected"));
  expect(await fingerprint(page)).toBe(bytes);
});

test("unreadable rows are left out and counted, and stay stored", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const good = await create(page, draft, 1);
  await page.evaluate(async (id) => {
    const { sql } = window.testApi;
    for (const [i, data] of ["{}", "null", '{"description":"x","price":-1}'].entries())
      await window.database.db.run(sql`INSERT INTO product VALUES (${"damaged" + i}, ${data})`);
    await window.database.db.run(sql`INSERT INTO stock_movement VALUES ('odd', ${id}, 2, 'Entrada', '2026-13-45', NULL, '')`);
  }, good.id);
  expect(await list(page)).toEqual({ products: [{ ...good, stock: 3, low: false }], unreadable: 3, unreadableSales: 0 });
  // A date that cannot be shown is left out of the list of movements, not of the stock.
  expect(await read(page, good.id)).toMatchObject({ product: { stock: 3 }, movements: [{ kind: "Inicial" }], unreadable: 1 });
  await expect(read(page, "damaged0")).rejects.toThrow("No se puede mostrar");
});
