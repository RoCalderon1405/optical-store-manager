import { describe, expect, test } from "vitest";
import { subjectOf, textOf, unknownSale } from "../src/modules/backup/screens/describe";
import { balanceOf as balance, overdueOf as overdue, splitVoided, voidOf,
  balanceOf, checkDueDates, checkTotal, feeOf, feesSchema, folio, lineOf, type Line, NO_FEES, overdueOf, parseFees, parseSale, type Progress, returnSchema, saleData,
  distinctWith, repeatedReturns, type Review, saleSchema, soldStock, progressData, balanceText, inFilter, nextStatus, returnable, searchSales, suggestedCredit,
} from "../src/modules/sales/domain";

const TODAY = "2026-12-23";
const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const line = (changes: Partial<Line> = {}): Line => ({ productId: "a", description: "Armazón ficticio", quantity: 1, unitPrice: 100, unitCost: 40, ...changes });
const sale = (lines: Line[], discount = 0) => ({ lines, discount, note: "", warrantyOf: null });
const progress = (changes: Partial<Progress> = {}): Progress => ({
  status: "Solicitado", laboratory: "", laboratoryCost: null, lens: "", treatments: "", promisedDate: "", dueDates: [], duePaid: 0, note: "", cancelled: null, ...changes,
});

describe("totals", () => {
  test("the discount may take the whole total, not more", () => {
    expect(checkTotal(sale([line({ quantity: 3 }), line({ unitPrice: 50 })], 350))).toBe(0);
    expect(() => checkTotal(sale([line()], 101))).toThrow("descuento");
  });
  test("an amount that does not fit is refused, also as stored", () => {
    const huge = sale([line({ unitPrice: Number.MAX_SAFE_INTEGER, quantity: 2 })]);
    expect(() => checkTotal(huge)).toThrow("demasiado grande");
    expect(parseSale(saleData(huge))).toBeUndefined();
    expect(parseSale(saleData(sale([line()])))).toEqual(sale([line()]));
    for (const damaged of ["", "null", "{}", '{"lines":[]']) expect(parseSale(damaged)).toBeUndefined();
  });
  test("a product without price needs a typed one, and only a warranty goes at zero", () => {
    const typed = { productId: "a", description: "otra", quantity: 1, unitPrice: null, unitCost: 1 };
    const stored = { description: "Guardada", price: 500, cost: 200 };
    const none = { ...stored, price: null };
    // Description and cost are the stored ones, never the caller's.
    expect(lineOf(typed, stored, false)).toEqual({ productId: "a", description: "Guardada", quantity: 1, unitPrice: 500, unitCost: 200 });
    expect(lineOf({ ...typed, unitPrice: 450 }, stored, false).unitPrice).toBe(450);
    expect(() => lineOf(typed, none, false)).toThrow("precio");
    expect(() => lineOf({ ...typed, unitPrice: 0 }, none, false)).toThrow("precio");
    expect(lineOf({ ...typed, unitPrice: 7 }, none, false).unitPrice).toBe(7);
    expect(lineOf(typed, none, true)).toMatchObject({ unitPrice: 0, unitCost: 200 });
    expect(() => lineOf({ ...typed, unitPrice: 1 }, stored, true)).toThrow("garantía");
  });
});

describe("balance", () => {
  const balance = (credited: number[], payments: number[], cancelled = false) => balanceOf({ total: 1000, credited, payments, cancelled });
  test("owed or to refund, never both", () => {
    expect(balance([], [300])).toMatchObject({ paid: 300, owed: 700, toRefund: 0 });
    expect(balance([], [1000])).toMatchObject({ owed: 0, toRefund: 0 });
    expect(balance([600], [1000])).toMatchObject({ returned: 600, owed: 0, toRefund: 600 });
    expect(balance([600], [1000, -600])).toMatchObject({ paid: 400, owed: 0, toRefund: 0 });
    // Two payments from two devices can add up to more than the total.
    expect(balance([], [800, 800])).toMatchObject({ owed: 0, toRefund: 600 });
  });
  test("returns credited on two devices never give back more than the total", () => {
    expect(balance([1000, 1000], [])).toMatchObject({ returned: 1000, owed: 0, toRefund: 0 });
    expect(balance([1000, 1000], [200])).toMatchObject({ toRefund: 200 });
  });
  test("a cancelled sale owes nothing and what was paid is to refund", () => {
    expect(balance([], [], true)).toMatchObject({ owed: 0, toRefund: 0 });
    expect(balance([500], [300, 100], true)).toMatchObject({ owed: 0, toRefund: 400 });
    expect(balance([], [300, -300, -300], true)).toMatchObject({ paid: -300, owed: 0, toRefund: 0 });
  });
});

describe("overdue", () => {
  const dueDates = [{ date: "2026-12-22", cents: 300 }, { date: TODAY, cents: 200 }, { date: "2027-01-10", cents: 100 }];
  const overdue = (payments: number[], duePaid = 0, today = TODAY, cancelled = false, credited: number[] = []) =>
    overdueOf({ dueDates, duePaid }, balanceOf({ total: 1000, credited, payments, cancelled }), today);
  test("what was asked up to yesterday and not paid", () => {
    expect(overdue([])).toBe(300);
    expect(overdue([], 0, "2026-12-22")).toBe(0);
    expect(overdue([], 0, "2026-12-24")).toBe(500);
    expect(overdue([100])).toBe(200);
    expect(overdue([900])).toBe(0);
  });
  test("what was paid before the dates were set does not count for them", () => {
    expect(overdue([400], 400)).toBe(300);
    expect(overdue([400, 300], 400)).toBe(0);
  });
  test("never more than what is owed, and nothing if cancelled", () => {
    expect(overdue([], 0, TODAY, false, [900])).toBe(100);
    expect(overdue([], 0, TODAY, true)).toBe(0);
  });
  test("the dates may add up to what is owed, not more", () => {
    expect(() => checkDueDates(dueDates, 600)).not.toThrow();
    expect(() => checkDueDates(dueDates, 599)).toThrow("suman más");
  });
});

test("fees are rounded to the nearest cent, halves up", () => {
  expect([feeOf(1000, 0), feeOf(100, 350), feeOf(100, 349), feeOf(1, 4999), feeOf(1, 5000), feeOf(12345, 10_000)]).toEqual([0, 4, 3, 0, 1, 12345]);
  expect(feeOf(Number.MAX_SAFE_INTEGER, 10_000)).toBe(Number.MAX_SAFE_INTEGER);
  expect(parseFees(undefined)).toEqual(NO_FEES);
  for (const damaged of ["x", "null", "[]", '{"Efectivo":-1,"Transferencia":1.5}']) expect(parseFees(damaged)).toEqual(NO_FEES);
  expect(parseFees('{"Tarjeta de débito":250}')).toEqual({ ...NO_FEES, "Tarjeta de débito": 250 });
  // Cash has no fee, whatever is stored or typed.
  expect(parseFees('{"Efectivo":500,"Transferencia":100}')).toEqual({ ...NO_FEES, "Transferencia": 100 });
  expect(feesSchema.parse({ ...NO_FEES, "Efectivo": 500 })).toEqual(NO_FEES);
});

test("the folio comes from the date and the id", () => {
  expect(folio(TODAY, ID)).toBe("261223-1U7Q");
  expect(folio(TODAY, ID)).toBe(folio(TODAY, ID));
  expect(folio(TODAY, "fffff000-0000-4000-8000-000000000000")).toBe("261223-VVVV");
});

describe("what sales take from the stock", () => {
  const take = (lines: Line[], returned: number[] = [], restock: string[] | null = null) =>
    soldStock({
      sales: [{ id: "s", data: saleData(sale(lines)) }],
      progress: [{ id: "s", data: progressData(progress({ cancelled: restock && { date: TODAY, restock } })) }],
      reviews: [],
      returns: returned.map((quantity, i) => ({ id: `r${i}`, saleId: "s", products: JSON.stringify([{ productId: "a", quantity }]) })),
    }).changes;
  const out = (quantity: number) => [{ productId: "a", quantity: -quantity }];

  test("lines of one product add up, and free lines take nothing", () => {
    expect(take([line(), line({ quantity: 2 }), line({ productId: null })])).toEqual(out(3));
  });
  test("cancellation and returns put back at most what was sold", () => {
    expect(take([line({ quantity: 2 })], [1])).toEqual(out(1));
    expect(take([line({ quantity: 2 })], [], ["a"])).toEqual([]);
    expect(take([line({ quantity: 2 })], [], [])).toEqual(out(2));
    // Returned on one device, cancelled with restock on another, or returned on both.
    expect(take([line()], [1], ["a"])).toEqual([]);
    expect(take([line()], [1, 1])).toEqual([]);
  });
  test("what cannot be read is counted", () => {
    const data = saleData(sale([line()]));
    const read = soldStock({
      sales: [{ id: "bad", data: "{}" }, { id: "no-progress", data }, { id: "bad-return", data }, { id: "good", data }],
      progress: [{ id: "bad-return", data: progressData(progress()) }, { id: "good", data: progressData(progress()) }],
      returns: [{ id: "r", saleId: "bad-return", products: "{}" }],
      reviews: [],
    });
    expect(read.unreadable).toBe(3);
    // Only the sale whose lines cannot be read is left out.
    expect(read.changes).toHaveLength(3);
  });
});

describe("returns that may be the same one twice", () => {
  const back = (id: string, credited = 500, ...products: [string, number][]) => ({ id, date: TODAY, credited, products: products.map(([productId, quantity]) => ({ productId, quantity })) });
  const flagged = (live: ReturnType<typeof back>[], reviewed: Record<string, boolean> = {}) =>
    repeatedReturns(live, new Map<string, Review>(Object.entries(reviewed).map(([id, voided]) => [id, { voided }]))).sort();

  test("same products and credit, in any order; all but the lowest id", () => {
    expect(flagged([back("b", 500, ["x", 1], ["y", 2]), back("a", 500, ["y", 2], ["x", 1])])).toEqual(["b"]);
    expect(flagged([back("c"), back("a"), back("b")])).toEqual(["b", "c"]);
    expect(flagged([back("a"), back("b", 400)])).toEqual([]);
    expect(flagged([back("a", 500, ["x", 1]), back("b", 500, ["x", 2])])).toEqual([]);
  });
  test("those said to be distinct are not asked about, and whatever else is like them is", () => {
    expect(flagged([back("a"), back("b")], { a: false, b: false })).toEqual([]);
    // Even with a lower id than the reviewed ones.
    expect(flagged([back("a"), back("m"), back("n")], { m: false, n: false })).toEqual(["a"]);
  });
  test("the original is the earliest, whatever its id", () => {
    expect(flagged([{ ...back("a"), date: "2027-01-02" }, back("b")])).toEqual(["a"]);
  });
  test("saying that one of three is distinct leaves the third to be asked about", () => {
    const three = [back("c"), back("a"), back("b")];
    expect(distinctWith(three, new Map(), "b")).toEqual(["a", "b"]);
    expect(flagged(three, { a: false, b: false })).toEqual(["c"]);
    expect(distinctWith(three, new Map([["a", { voided: false }]]), "c")).toEqual(["c"]);
  });
  test("a voided one takes nothing back from the stock", () => {
    const rows = {
      sales: [{ id: "s", data: saleData(sale([line({ quantity: 3 })])) }],
      progress: [{ id: "s", data: progressData(progress()) }],
      returns: ["a", "b"].map((id) => ({ id, saleId: "s", products: JSON.stringify([{ productId: "a", quantity: 1 }]) })),
    };
    const out = (reviews: { id: string; data: string }[]) => soldStock({ ...rows, reviews }).changes[0]!.quantity;
    expect([out([]), out([{ id: "b", data: '{"voided":true}' }]), out([{ id: "b", data: "{}" }])]).toEqual([-1, -2, -1]);
  });
});

test("the messages are in Spanish", () => {
  const messages = (result: { error?: { issues: { message: string }[] } }) => result.error!.issues.map((i) => i.message);
  expect(messages(saleSchema(TODAY).safeParse({ id: ID, lines: [], date: "2026-12-24" }))).toEqual(["La fecha no puede ser futura", "Agrega al menos un artículo"]);
  expect(messages(saleSchema(TODAY).safeParse({ id: ID, lines: [{ quantity: 0 }] }))).toEqual(["La cantidad debe ser mayor que cero"]);
  expect(messages(returnSchema(TODAY).safeParse({ id: ID, saleId: ID, credited: 0, products: [], reason: "x" }))).toEqual(["Indica qué se devuelve o cuánto se abona"]);
  const sorted = saleSchema(TODAY).parse({ id: ID, lines: [{ quantity: 1 }], progress: { dueDates: [{ date: "2027-02-01", cents: 1 }, { date: "2027-01-01", cents: 1 }] } });
  expect(sorted.progress.dueDates.map((d) => d.date)).toEqual(["2027-01-01", "2027-02-01"]);
});

test("conflicts of sales and fees are read in words", () => {
  expect(subjectOf("sale_progress/abc")).toEqual({ label: "Avance de una venta", kind: "progress" });
  // A conflict about a return of a sale that is not here says so.
  expect(unknownSale("review", false)).toContain("todavía no está");
  expect([unknownSale("review", true), unknownSale("progress", false)]).toEqual([undefined, undefined]);
  expect(textOf("fees", '{"Tarjeta de crédito":350}')).toContain("Tarjeta de crédito: 3.5 %");
});

describe("what the screens say and suggest", () => {
  const listed = (changes: Partial<{ folio: string; patientId: string | null; owed: number; overdue: number; toRefund: number; status: "Solicitado" | "Entregado" | "Cancelado" }> = {}) =>
    ({ folio: "261223-0A1B", patientId: null, owed: 0, overdue: 0, toRefund: 0, status: "Solicitado" as const, ...changes });

  test("the balance in words", () => {
    expect(balanceText(listed({ owed: 30000 }))).toBe("Debe $300.00");
    expect(balanceText(listed())).toBe("Pagada");
    expect(balanceText(listed({ toRefund: 100 }))).toBe("A favor $1.00");
    expect(balanceText(listed({ status: "Cancelado" }))).toBe("Cancelada");
    expect(balanceText(listed({ status: "Cancelado", toRefund: 100 }))).toBe("Cancelada · A favor $1.00");
  });
  test("filters", () => {
    expect([listed({ owed: 1 }), listed()].map((s) => inFilter(s, "owed"))).toEqual([true, false]);
    expect([listed({ overdue: 1 }), listed({ owed: 1 })].map((s) => inFilter(s, "overdue"))).toEqual([true, false]);
    expect([listed(), listed({ status: "Entregado" }), listed({ status: "Cancelado" })].map((s) => inFilter(s, "pending"))).toEqual([true, false, false]);
  });
  test("search by patient, folio or phone", () => {
    const people = new Map([["p", { name: "Zoé Ficticia", phone: "4495550101", guardianPhone: "4495550999" }]]);
    const list = [listed({ patientId: "p" }), listed({ folio: "261224-ZZZZ" })];
    const found = (q: string) => searchSales(q, list, people).map((s) => s.folio);
    expect(found("")).toHaveLength(2);
    expect(found("zoe")).toEqual(["261223-0A1B"]);
    expect(found("261224-zz")).toEqual(["261224-ZZZZ"]);
    expect(found("449 555 0101")).toEqual(["261223-0A1B"]);
    expect(found("5550999")).toEqual(["261223-0A1B"]);
    expect(found("nadie")).toEqual([]);
  });
  test("the next status ends at delivered", () => {
    expect(nextStatus("Solicitado")).toBe("En proceso");
    expect(nextStatus("Entregado")).toBeUndefined();
  });
  test("what is left to return and the credit suggested from the sold prices", () => {
    const lines = [line({ quantity: 2, unitPrice: 500 }), line({ quantity: 1, unitPrice: 300 }), line({ productId: null, unitPrice: 900 })];
    const before = [{ products: [{ productId: "a", quantity: 1 }] }];
    expect(returnable(lines, before)).toEqual(new Map([["a", 2]]));
    const picked = (quantity: number) => [{ productId: "a", quantity }];
    // The first piece of 500 already came back: what is left is one of 500 and one of 300.
    expect(suggestedCredit(lines, before, picked(1), 10_000)).toBe(500);
    expect(suggestedCredit(lines, before, picked(2), 10_000)).toBe(800);
    expect(suggestedCredit(lines, before, picked(9), 10_000)).toBe(800);
    expect(suggestedCredit(lines, before, picked(2), 700)).toBe(700);
    expect(suggestedCredit(lines, [], [], 700)).toBe(0);
  });
});

test("a voided charge and its opposite count nowhere, and undoing a down payment is not overdue", () => {
  const charge = (id: string, cents: number, fee = 0) => ({ id, patientId: null, saleId: "s", cents, date: "2026-12-23", method: "Efectivo", fee });
  const wrong = charge("a", 50000, 1500);
  expect(voidOf(wrong)).toEqual({ ...wrong, id: "void-a", cents: -50000, fee: -1500 });
  const { live, voided } = splitVoided([wrong, charge("b", 5000), voidOf(wrong)]);
  expect([live.map((p) => p.id), voided.map((p) => p.id)]).toEqual([["b"], ["a"]]);
  // 500 down, 500 on a date still to come; then the down payment is voided.
  const due = { dueDates: [{ date: "2027-01-15", cents: 50000 }], duePaid: 50000 };
  const after = balance({ total: 100000, credited: [], payments: [], cancelled: false });
  expect([overdue(due, after, "2027-01-01"), overdue(due, after, "2027-02-01")]).toEqual([0, 50000]);
});
