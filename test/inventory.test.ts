import { describe, expect, it } from "vitest";
import {
  initialStockSchema, isLow, movementSchema, parseProduct, type ProductDraft, productData, productSchema, repeatedSkus, searchProducts, stockByProduct,
} from "../src/modules/inventory/domain";
import { pesos } from "../src/shared/money";

const TODAY = "2026-12-23";
const draft: ProductDraft = { sku: "AR-01", category: "Armazón", description: "Armazón ficticio", model: "M1", cost: 15000, price: 50000, minimum: 2, active: true };
const messages = (r: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) => r.error?.issues.map((i) => [i.path.join("."), i.message]) ?? [];

describe("a product", () => {
  it("is cleaned, and an unknown cost is not zero", () => {
    expect(productSchema.parse({ ...draft, sku: "  AR-01 ", description: " Armazón   ficticio ", cost: null })).toEqual({ ...draft, cost: null });
    expect(productSchema.parse({ ...draft, sku: "", category: "", model: "", cost: 0, price: 0 })).toMatchObject({ cost: 0, price: 0 });
  });
  it("may have no price, which is not zero, and stores and reads it back as such", () => {
    const unpriced = productSchema.parse({ ...draft, price: null });
    expect(unpriced.price).toBeNull();
    expect(parseProduct(productData(unpriced))).toEqual(unpriced);
    expect(productData(unpriced)).toBe(productData({ ...unpriced }));
    expect(productData(unpriced)).toContain('"price":null');
  });
  it("is refused with messages in Spanish", () => {
    expect(messages(productSchema.safeParse({ ...draft, description: "  ", cost: -1, price: 10.5, minimum: -1 }))).toEqual([
      ["description", "Escribe la descripción"],
      ["cost", "No puede ser negativo"],
      ["price", "Escribe una cantidad válida"],
      ["minimum", "No puede ser negativo"],
    ]);
    expect(messages(productSchema.safeParse({ ...draft, price: NaN }))).toEqual([["price", "Escribe una cantidad válida"]]);
    for (const quantity of [-1, 1.5]) expect(initialStockSchema.safeParse(quantity).success).toBe(false);
  });
  it("reads back what was stored and nothing from a damaged text", () => {
    expect(parseProduct(productData(draft))).toEqual(draft);
    for (const data of ["", "{", "null", "[]", "{}", JSON.stringify({ ...draft, price: 1.5 }), JSON.stringify({ ...draft, cost: -1 })]) expect(parseProduct(data)).toBeUndefined();
  });
});

describe("a movement", () => {
  const parse = (changes: object) => movementSchema(TODAY).safeParse({ productId: "p", kind: "Entrada", quantity: 1, reason: "Conteo", ...changes });
  it("takes a positive quantity, or for an adjustment what was counted", () => {
    for (const kind of ["Entrada", "Salida"]) expect(messages(parse({ kind, quantity: 0 }))).toEqual([["quantity", "La cantidad debe ser mayor que cero"]]);
    expect(parse({ kind: "Ajuste", quantity: 0 }).success).toBe(true);
    expect(messages(parse({ kind: "Ajuste", quantity: -1 }))).toEqual([["quantity", "Lo contado no puede ser negativo"]]);
    expect(parse({ quantity: 1.5 }).success).toBe(false);
    expect(parse({ kind: "Inicial" }).success).toBe(false);
  });
  it("asks for the reason of exits and adjustments, and refuses future or impossible dates", () => {
    for (const kind of ["Salida", "Ajuste"]) expect(messages(parse({ kind, reason: "  " }))).toEqual([["reason", "Escribe el motivo"]]);
    expect(parse({ reason: "" }).success).toBe(true);
    expect(parse({ date: TODAY }).success).toBe(true);
    expect(messages(parse({ date: "2026-12-24" }))).toEqual([["date", "La fecha no puede ser futura"]]);
    for (const date of ["2026-02-30", "ayer", "1899-12-31"]) expect(messages(parse({ date }))).toEqual([["date", "Fecha no válida"]]);
  });
});

describe("stock", () => {
  it("is the sum of the changes, and may be negative", () => {
    const change = (productId: string, quantity: number) => ({ productId, quantity });
    expect(stockByProduct([change("a", 3), change("b", -2), change("a", -1)])).toEqual(new Map([["a", 2], ["b", -2]]));
    expect(stockByProduct([])).toEqual(new Map());
  });
  it("is low at the minimum or under, only for active products that ask for the alert", () => {
    expect([3, 2, -1].map((stock) => isLow(draft, stock))).toEqual([false, true, true]);
    expect(isLow({ ...draft, minimum: 0 }, -1)).toBe(false);
    expect(isLow({ ...draft, active: false }, 0)).toBe(false);
  });
});

it("searches SKU, category, description and model without accents or case", () => {
  const list = [draft, { ...draft, sku: "LC-9", category: "Lentes de contacto", description: "Caja mensual", model: "Ópalo" }];
  const found = (typed: string) => searchProducts(typed, list).map((p) => p.sku);
  expect(found("ARMAZON")).toEqual(["AR-01"]);
  expect(found("opalo contacto")).toEqual(["LC-9"]);
  expect(found("lc-9")).toEqual(["LC-9"]);
  expect(found("m1")).toEqual(["AR-01"]);
  expect(found("opalo armazon")).toEqual([]);
  expect(found("  ")).toEqual(["AR-01", "LC-9"]);
});

it("reports the repeated SKUs, ignoring case and spaces, but not the empty ones", () => {
  const list = [" ar-01 ", "AR-01", "", "", "other"].map((sku) => ({ ...draft, sku }));
  expect(repeatedSkus(list)).toEqual([[list[0], list[1]]]);
});

it("shows cents as pesos", () => {
  expect(pesos(123456)).toBe("$1,234.56");
  expect(pesos(0)).toBe("$0.00");
});
