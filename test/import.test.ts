import { describe, expect, it } from "vitest";
import type { ProductDraft } from "../src/modules/inventory/domain";
import { centsOf, classify, groupRows, type ImportRow, onlyLacksPrice, reasonText } from "../src/modules/inventory/import";
import type { Cell, SheetRow } from "../src/shared/xlsx";

const HEADERS = ["SKU", "Categoría", "Descripción", "Modelo / color", "Costo unitario", "Precio venta", "Stock inicial", "Entradas", "Salidas por venta", "Salidas extraordinarias", "Ajustes netos", "Stock actual", "Valor inventario", "Alerta"];
type Value = string | number | Cell | null;
const num = (value: string): Cell => ({ type: "number", value });
const row = (number: number, values: Value[]): SheetRow => ({
  number,
  cells: new Map(values.flatMap((v, i) => (v === null || v === "" ? [] : [[i, typeof v === "object" ? v : { type: typeof v === "number" ? "number" : "text", value: String(v) }]] as [number, Cell][]))),
});
/** A sheet with the given data rows from row 4 on. */
const sheet = (...data: Value[][]) => [row(1, HEADERS), row(2, ["Instrucción ficticia"]), row(3, ["INVENTARIO MAESTRO"]), ...data.map((values, i) => row(i + 4, values))];
type Values = { sku?: Value; category?: Value; description?: Value; model?: Value; cost?: Value; price?: Value; initial?: Value; entries?: Value; sales?: Value; extra?: Value; adjustments?: Value; current?: Value };
const line = (v: Values): Value[] => [v.sku, v.category, v.description, v.model, v.cost, v.price, v.initial, v.entries, v.sales, v.extra, v.adjustments, v.current].map((x) => x ?? null);
const good: Values = { sku: "F-1", category: "Armazón", description: "Armazón ficticio", model: "Azul", cost: 32.4, price: 100, initial: 2, current: 2 };
const one = (v: Values, existing: ProductDraft[] = []) => classify(sheet(line(v)), existing).filter((e) => e.row === 4)[0] as ImportRow;
const codes = (v: Values) => one(v).reasons.map((r) => r.code + ("field" in r ? `:${r.field}` : ""));

describe("money in a cell", () => {
  it("is exact whole cents, without the noise of binary decimals", () => {
    const cases = { "32.4": 3240, "9.9": 990, "32.399999999999999": 3240, "1.2E+3": 120000, "0.30000000000000004": 30, "0": 0, "1234567.89": 123456789 };
    for (const [value, cents] of Object.entries(cases)) expect(centsOf(num(value))).toBe(cents);
  });
  it("does not round a third decimal, nor take a negative or anything that is not an amount", () => {
    expect(centsOf(num("32.405"))).toBe("unreadable");
    expect(centsOf(num("0.001"))).toBe("unreadable");
    expect(centsOf(num("1E+30"))).toBe("unreadable");
    expect(centsOf(num("-5"))).toBe("negative");
    expect(centsOf({ type: "text", value: " $1,250.50 " })).toBe(125050);
    for (const value of ["progresivo $1950", "ambos $600", "cil hasta -2.00", "-3", "1.234"]) expect(centsOf({ type: "text", value })).toBe("unreadable");
    expect(centsOf({ type: "error", value: "#REF!" })).toBe("unreadable");
    expect(centsOf(undefined)).toBeNull();
  });
});

describe("classifying the sheet", () => {
  it("takes a complete row as ready and cleans its texts", () => {
    expect(one({ ...good, sku: num("7.50123E+12"), description: "  Armazón   ficticio " })).toEqual({
      row: 4, state: "ready", importable: true, stock: 2, reasons: [],
      draft: { sku: "7501230000000", category: "Armazón", description: "Armazón ficticio", model: "Azul", cost: 3240, price: 10000, minimum: 0, active: true },
    });
  });

  it("tells apart the rows that only lack a price", () => {
    const unpriced = one({ ...good, price: null });
    expect(unpriced).toMatchObject({ state: "doubtful", importable: true, draft: { price: null } });
    expect(onlyLacksPrice(unpriced)).toBe(true);
    expect(onlyLacksPrice(one({ ...good, price: null, sku: null }))).toBe(false);
    // A zero is what a formula leaves for an empty cell: no price, so the sale asks for it.
    for (const price of [0, "$0.00"]) expect(one({ ...good, price })).toMatchObject({ draft: { price: null }, reasons: [{ code: "no-price" }] });
    expect(one({ ...good, cost: 0 })).toMatchObject({ state: "ready", draft: { cost: 0 } });
  });

  it("flags what is missing and still imports it", () => {
    expect(codes({ ...good, sku: null, cost: null, price: null })).toEqual(["no-sku", "no-cost", "no-price"]);
    expect(one({ ...good, sku: null, cost: null, price: null }).importable).toBe(true);
  });

  it("never guesses a price from a note, and shows the note", () => {
    const entry = one({ ...good, price: "progresivo $1950" });
    expect(entry).toMatchObject({ importable: true, draft: { price: null }, reasons: [{ code: "price-note", note: "progresivo $1950" }] });
    expect(reasonText(entry.reasons[0]!)).toContain("«progresivo $1950»");
    expect(one({ ...good, price: "$1,250.50" })).toMatchObject({ state: "ready", draft: { price: 125050 } });
  });

  it("uses the current stock, computes it when empty and says when it does not add up", () => {
    const parts = { initial: 10, entries: 5, sales: 3, extra: 2, adjustments: -1 };
    expect(one({ ...good, ...parts, current: 9 })).toMatchObject({ state: "ready", stock: 9 });
    expect(one({ ...good, ...parts, current: 7 })).toMatchObject({ importable: true, stock: 7, reasons: [{ code: "stock-mismatch", stated: 7, computed: 9 }] });
    expect(one({ ...good, ...parts, current: null })).toMatchObject({ importable: true, stock: 9, reasons: [{ code: "stock-computed" }] });
    // With only the current one there is nothing to compare it with.
    expect(one({ ...good, initial: null, current: 4 })).toMatchObject({ state: "ready", stock: 4 });
    expect(one({ ...good, initial: null, current: null })).toMatchObject({ stock: 0, reasons: [{ code: "stock-computed" }] });
  });

  it("does not import a stock that is negative, broken or not whole", () => {
    for (const current of [-1, 1.5, "varios", { type: "error", value: "#VALUE!" } as Cell, 2_000_000]) expect(one({ ...good, current }).importable).toBe(false);
    expect(codes({ ...good, initial: 1, sales: 3, current: null })).toEqual(["stock-computed", "negative:stock"]);
    expect(codes({ ...good, initial: "dos", current: null })).toEqual(["unreadable:stock"]);
    expect(one({ ...good, initial: "dos" })).toMatchObject({ importable: false });
  });

  it("does not import what the product rules refuse, and truncates nothing", () => {
    const long = "x".repeat(201);
    expect(one({ ...good, description: long })).toMatchObject({ importable: false, draft: { description: long }, reasons: [{ code: "too-long", field: "description" }] });
    expect(codes({ ...good, description: null })).toEqual(["no-description"]);
    expect(codes({ ...good, cost: -1 })).toEqual(["negative:cost"]);
    expect(codes({ ...good, cost: "no sé" })).toEqual(["unreadable:cost"]);
    expect(codes({ ...good, price: 1.005 })).toEqual(["unreadable:price"]);
    expect(codes({ ...good, category: { type: "error", value: "#N/A" } })).toEqual(["unreadable:category"]);
    for (const v of [{ description: null }, { cost: -1 }, { price: 1.005 }]) expect(one({ ...good, ...v }).importable).toBe(false);
  });

  it("marks every repeated row, by SKU or else by description, model and category", () => {
    const entries = classify(sheet(line(good), line({ ...good, sku: " f-1 ", description: "Otro" }), line({ ...good, sku: null }), line({ ...good, sku: null, description: "ARMAZON ficticio" }), line({ ...good, sku: null, model: "Rojo" })), []).filter((e): e is ImportRow => e.state !== "ignored");
    expect(entries.map((e) => e.reasons.some((r) => r.code === "repeated"))).toEqual([true, true, true, true, false]);
    expect(entries.map((e) => e.importable)).toEqual([false, false, false, false, true]);
  });

  it("knows what the app already has, deactivated or not", () => {
    const there: ProductDraft = { sku: "F-1", category: "Armazón", description: "Armazón ficticio", model: "Azul", cost: null, price: null, minimum: 0, active: false };
    for (const v of [good, { ...good, sku: "f-1", description: "Otra descripción" }, { ...good, sku: null, description: "armazon FICTICIO" }])
      expect(one(v, [there])).toMatchObject({ importable: false, reasons: expect.arrayContaining([{ code: "exists" }]) });
    expect(one({ ...good, sku: "F-2" }, [there]).importable).toBe(true);
  });

  it("sends to review, not chosen, a row with SKU that is like a product without one", () => {
    const hand: ProductDraft = { sku: "", category: "Armazón", description: "armazon FICTICIO", model: "azul", cost: null, price: null, minimum: 0, active: true };
    for (const price of [100, null]) {
      const groups = groupRows(classify(sheet(line({ ...good, price })), [hand]));
      expect([groups.ready.length, groups.review.filter((r) => r.row === 4).map((r) => r.importable)]).toEqual([0, [true]]);
      expect(groups.review[0]!.reasons).toContainEqual({ code: "same-without-sku" });
    }
    // Another SKU is another variant; another model is another product.
    expect(one(good, [{ ...hand, sku: "F-2" }])).toMatchObject({ state: "ready", reasons: [] });
    expect(one(good, [{ ...hand, model: "Rojo" }])).toMatchObject({ state: "ready", reasons: [] });
  });

  it("groups the report: chosen from the start, to review, blocked, already there and ignored", () => {
    const there: ProductDraft = { sku: "F-9", category: "", description: "Producto ficticio que ya está", model: "", cost: null, price: null, minimum: 0, active: true };
    const had: Values = { sku: "F-9", description: "Producto ficticio que ya está", current: 1 };
    const groups = groupRows(classify(sheet(
      line(good), line({ ...good, sku: "F-2", price: null }), line({ ...good, sku: "F-3", cost: null }), line({ ...good, sku: "F-4", cost: -1 }),
      line(had), line({ price: "nota ficticia" }), line({ ...had, current: -1 }),
    ), [there]));
    const numbers = Object.fromEntries(Object.entries(groups).map(([name, rows]) => [name, rows.map((r) => r.row)]));
    // Rows 8 and 10 repeat each other, so being there already is not all that stops them.
    expect(numbers).toEqual({ ready: [4, 5], review: [6], blocked: [7, 8, 10], existing: [], ignored: [2, 3, 9] });
    expect(groupRows(classify(sheet(line(had)), [there])).existing.map((r) => r.row)).toEqual([4]);
  });

  it("skips the rows with only formulas and lists titles and loose notes", () => {
    const formulas = line({ current: 0 }).concat([0, ""]);
    const entries = classify(sheet(line(good), formulas, line({ price: "ambos $600", current: 0 }), line({ price: 0, cost: 0, current: 0 }), formulas), []);
    expect(entries.map((e) => [e.row, e.state])).toEqual([[2, "ignored"], [3, "ignored"], [4, "ready"], [6, "ignored"]]);
    expect(entries.at(-1)).toMatchObject({ reason: "note", note: "ambos $600" });
  });

  it("finds the columns by their header, in any order", () => {
    const rows = [row(1, ["Título"]), row(2, [" stock  ACTUAL", "descripcion"]), row(3, [3, "Producto ficticio"])];
    expect(classify(rows, [])).toMatchObject([{ row: 3, stock: 3, draft: { description: "Producto ficticio", sku: "" } }]);
    for (const headers of [["SKU", "Descripción"], ["SKU", "Stock actual"], []])
      expect(() => classify([row(1, headers)], [])).toThrow("necesita las columnas");
  });
});
