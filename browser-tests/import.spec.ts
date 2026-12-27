/** Reading the store's Excel and importing it, against the real database. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import type { ImportEntry, ImportRow } from "../src/modules/inventory/import";
import { breakableDisk, breakDisk, closeDb, fingerprint, openDb, test, withDatabase } from "./helpers";
import { fictionalFile, inventory, type Value, workbook, zip } from "./xlsx";

const TODAY = "2026-12-23";

const DATA: Value[][] = [
  // 4: ready.
  ["F-1", "Armazón", "Armazón ficticio", "Azul", 32.4, 100, 2, 1, 1, 0, 0, 2, 64.8, "OK"],
  // 5: rich text with a phonetic guide, inline text, noise in the decimals and no price.
  ["F-2", { xml: "<is><t>Lentes</t></is>", attributes: 't="inlineStr"' }, { xml: '<f>A1</f><v>Caja ficticia</v>', attributes: 't="str"' }, null, { xml: "<v>32.399999999999999</v>" }, { xml: "<f>E5*2</f>" }, 5, null, null, null, null, 5],
  // 6: a note beside the product, no SKU, no cost, stock computed.
  [null, null, "Mica ficticia", null, null, "progresivo $1950", 4, null, 1],
  // 7: only a note.
  [null, null, null, null, null, "cil hasta -2.00"],
  // 8 and 9: the same SKU twice.
  ["F-3", null, "Estuche ficticio", null, 10, null, 1, null, null, null, null, 1],
  ["f-3", null, "Otro estuche ficticio", null, 10, null, 1, null, null, null, null, 1],
  // 10: it does not add up.
  ["F-4", "Armazón", "Armazón ficticio rojo", null, 50, null, 3, null, null, null, null, 1],
  // 11: nothing on the shelf.
  ["F-5", "Accesorios", "Paño ficticio", null, 1.5, null, 0, null, null, null, null, 0],
];

const read = (p: Page, file: Buffer) =>
  p.evaluate(
    async (base64) => {
      try {
        const entries = await window.testApi.inventory.readImport(window.database, Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
        return { entries, code: "", message: "" };
      } catch (e) {
        return { entries: [] as ImportEntry[], code: (e as { code?: string }).code ?? "", message: (e as Error).message };
      }
    },
    file.toString("base64"),
  );
const chosen = (entries: ImportEntry[]) => entries.filter((e): e is ImportRow => e.state !== "ignored" && e.importable);
const importRows = (p: Page, rows: ImportRow[]) =>
  p.evaluate(
    ({ rows, today }) => window.testApi.inventory.importProducts(window.database, rows, today).then((r) => ({ ...r, message: "" }), (e: Error) => ({ added: 0, skipped: 0, message: e.message })),
    { rows, today: TODAY },
  );
const list = async (p: Page) => (await p.evaluate(() => window.testApi.inventory.listProducts(window.database))).products;
const copies = (p: Page) => p.evaluate(() => window.database.copies());
const productsIn = (p: Page, copy: string) =>
  p.evaluate(async (name) => (await window.database.read(await window.database.exportCopy(name), ["SELECT count(*) FROM product"]))[0]![0]![0], copy);
const open = async (p: Page) => {
  expect(await openDb(p)).toBe("opened");
  return p;
};

test("reads the report from the inventory sheet alone", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const bytes = await fingerprint(page);
  const parts = workbook(inventory(DATA, 200), { sheet: " INVENTÁRIO ", target: "/xl/worksheets/sheet2.xml" });
  // Shared text with runs and a phonetic guide; rows and cells that do not say where they are.
  parts["xl/sharedStrings.xml"] = (parts["xl/sharedStrings.xml"] as string).replace(
    '<t xml:space="preserve">Armazón ficticio</t>', '<r><t>Armazón </t></r><r><t xml:space="preserve">ficticio</t></r><rPh sb="0" eb="1"><t>guía</t></rPh>');
  parts["xl/worksheets/sheet2.xml"] = { stored: true, text: (parts["xl/worksheets/sheet2.xml"] as string).replace('<row r="1">', "<row>").replace(/ r="[A-N]1"/g, "") };
  const { entries, message } = await read(page, zip(parts));
  expect(message).toBe("");
  expect(entries.map((e) => [e.row, e.state, e.state !== "ignored" && e.importable])).toEqual([
    [2, "ignored", false], [3, "ignored", false], [4, "ready", true], [5, "doubtful", true], [6, "doubtful", true], [7, "ignored", false],
    [8, "doubtful", false], [9, "doubtful", false], [10, "doubtful", true], [11, "doubtful", true],
  ]);
  const rows = entries as ImportRow[];
  expect(rows[2]).toMatchObject({ stock: 2, draft: { sku: "F-1", category: "Armazón", description: "Armazón ficticio", model: "Azul", cost: 3240, price: 10000 } });
  expect(rows[3]).toMatchObject({ stock: 5, draft: { category: "Lentes", description: "Caja ficticia", cost: 3240, price: null }, reasons: [{ code: "no-price" }] });
  expect(rows[4]).toMatchObject({ stock: 3, draft: { price: null }, reasons: [{ code: "no-sku" }, { code: "no-cost" }, { code: "price-note", note: "progresivo $1950" }, { code: "stock-computed" }] });
  expect(entries[5]).toMatchObject({ reason: "note", note: "cil hasta -2.00" });
  expect(rows[8]).toMatchObject({ stock: 1, reasons: [{ code: "no-price" }, { code: "stock-mismatch", stated: 1, computed: 3 }] });
  // Reading writes nothing.
  expect(await fingerprint(page)).toBe(bytes);
});

test("refuses what it cannot read, saying why and without the contents of the cells", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const good = fictionalFile(DATA);
  const sheetOf = (rows: Value[][]) => zip(workbook(rows));
  const withSheet = (xml: string) => zip({ ...workbook(inventory(DATA)), "xl/worksheets/sheet2.xml": xml });
  const cases: [string, Buffer, string][] = [
    ["not-xlsx", Buffer.from("SKU,Descripción"), ".xlsx"],
    ["not-xlsx", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), "contraseña"],
    ["not-xlsx", zip({ "word/document.xml": "<a/>" }), ".xlsx"],
    ["not-xlsx", zip({ ...workbook(inventory(DATA)), "xl/workbook.xml": { text: "<a/>", flags: 1 } }), "contraseña"],
    ["damaged", good.subarray(0, good.length >> 1), "dañado"],
    ["damaged", withSheet("<worksheet><sheetData>secreto ficticio"), "dañado"],
    ["damaged", withSheet('<!DOCTYPE a [<!ENTITY b "bbbb">]><worksheet/>'), "dañado"],
    ["damaged", zip({ ...workbook(inventory(DATA)), "xl/worksheets/sheet2.xml": { text: "", raw: Buffer.from("basura sin comprimir") } }), "dañado"],
    ["no-sheet", zip(workbook(inventory(DATA), { sheet: "Productos secretos ficticios" })), "«Inventario»"],
    ["missing-columns", sheetOf([["SKU", "secreto ficticio"]]), "«Descripción»"],
    // Small on disk, huge once inflated.
    ["too-large", withSheet(" ".repeat(31 * 1024 * 1024)), "demasiado grande"],
    ["too-large", Buffer.alloc(11 * 1024 * 1024, "PK"), "demasiado grande"],
    ["too-large", sheetOf(Array.from({ length: 5001 }, () => [1])), "demasiado grande"],
  ];
  for (const [code, file, says] of cases) {
    const result = await read(page, file);
    expect([result.code, result.message.includes(says)], `${code}: ${result.message}`).toEqual([code, true]);
    expect(result.message).not.toContain("secreto");
  }
});

test("imports with its initial stock, and again adds nothing", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const file = fictionalFile(DATA);
  const rows = chosen((await read(page, file)).entries);
  expect(await importRows(page, rows)).toEqual({ added: 5, skipped: 0, message: "" });

  const products = await list(page);
  expect(products.map((p) => [p.sku, p.stock, p.cost, p.price]).sort()).toEqual([
    ["", 3, null, null], ["F-1", 2, 3240, 10000], ["F-2", 5, 3240, null], ["F-4", 1, 5000, null], ["F-5", 0, 150, null],
  ]);
  const movements = await page.evaluate(() => window.database.db.values(window.testApi.sql`SELECT kind, quantity, unit_cost, date FROM stock_movement ORDER BY quantity`));
  expect(movements).toEqual([["Inicial", 1, 5000, TODAY], ["Inicial", 2, 3240, TODAY], ["Inicial", 3, null, TODAY], ["Inicial", 5, 3240, TODAY]]);
  const [copy, ...others] = await copies(page);
  expect([copy!.startsWith("/copy-before-import-"), others, await productsIn(page, copy!)]).toEqual([true, [], 0]);

  // Deactivating and editing one does not let it in again.
  await page.evaluate(async (id) => {
    const { product } = await window.testApi.inventory.readProduct(window.database, id);
    await window.testApi.inventory.updateProduct(window.database, id, product, { ...product, price: 1, active: false });
  }, products.find((p) => p.sku === "F-4")!.id);
  const bytes = await fingerprint(page);
  expect(await importRows(page, rows)).toEqual({ added: 0, skipped: 5, message: "" });
  expect(await importRows(page, [...rows, ...rows])).toEqual({ added: 0, skipped: 10, message: "" });
  expect(chosen((await read(page, file)).entries)).toEqual([]);
  expect(await fingerprint(page)).toBe(bytes);
  // Nothing was added, so the copy from before the first one stays.
  expect(await copies(page)).toEqual([copy]);

  await closeDb(page);
  await open(page);
  expect(await list(page)).toHaveLength(5);
});

test("a row like a product captured without SKU is imported only by choice", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  await page.evaluate((today) => window.testApi.inventory.createProduct(window.database,
    { sku: "", category: "Armazón", description: "Armazón ficticio", model: "Azul", cost: null, price: null, minimum: 0, active: true }, today, 2), TODAY);
  const row = chosen((await read(page, fictionalFile(DATA))).entries)[0]!;
  expect(row).toMatchObject({ row: 4, state: "doubtful", reasons: [{ code: "same-without-sku" }] });
  expect(await importRows(page, [row])).toEqual({ added: 1, skipped: 0, message: "" });
  expect((await list(page)).map((p) => p.sku).sort()).toEqual(["", "F-1"]);
  expect(await importRows(page, [row])).toEqual({ added: 0, skipped: 1, message: "" });
});

test("what fails halfway imports nothing and keeps the copy of the previous import", async ({ launch }) => {
  const page = await open(await withDatabase(await launch()));
  const rows = chosen((await read(page, fictionalFile(DATA))).entries);
  expect(await importRows(page, rows.slice(0, 1))).toMatchObject({ added: 1 });
  const previous = await copies(page);
  const bytes = await fingerprint(page);
  // The third product's movement fails, with others already written.
  await page.evaluate(() => window.database.db.run(window.testApi.sql`CREATE TEMP TRIGGER boom AFTER INSERT ON stock_movement WHEN (SELECT count(*) FROM stock_movement) > 2 BEGIN SELECT RAISE(ABORT, 'boom'); END`));
  expect((await importRows(page, rows)).message).toBe("No se pudo guardar el movimiento; no se cambió nada.");
  await page.evaluate(() => window.database.db.run(window.testApi.sql`DROP TRIGGER boom`));
  expect(await fingerprint(page)).toBe(bytes);
  expect(await copies(page)).toEqual(previous);
  // Neither does a row that cannot be imported, wherever it comes.
  expect((await importRows(page, [...rows, { ...rows[1]!, importable: false }])).message).toContain("no se importó nada");
  expect((await importRows(page, [...rows, { ...rows[1]!, draft: { ...rows[1]!.draft, sku: "F-9", description: "" } }])).added).toBe(0);
  expect(await fingerprint(page)).toBe(bytes);

  expect(await importRows(page, rows)).toMatchObject({ added: 4, skipped: 1 });
  const [copy, ...others] = await copies(page);
  expect([copy === previous[0], others, await productsIn(page, copy!)]).toEqual([false, [], 1]);
});

test("without the local copy nothing is imported", async ({ launch }) => {
  const context = await launch();
  await breakableDisk(context);
  const page = await open(await withDatabase(context));
  const rows = chosen((await read(page, fictionalFile(DATA))).entries);
  const bytes = await fingerprint(page);
  // The copy is a file being imported into the storage.
  await breakDisk(page, "");
  expect((await importRows(page, rows)).message).not.toBe("");
  await breakDisk(page);
  expect(await fingerprint(page)).toBe(bytes);
  expect(await list(page)).toEqual([]);
  expect(await importRows(page, rows)).toMatchObject({ added: 5 });
});
