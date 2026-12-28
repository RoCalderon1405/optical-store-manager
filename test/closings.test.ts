/** Weekly and monthly closings. Fictional data only. */
import { describe, expect, test } from "vitest";
import { activeMethods, beside, type ClosingSale, closingOf, collectedOf, expectedCash, isStartingPoint, monthOf, recordedAfter, weekOf } from "../src/modules/closings/domain";
import type { ExpenseData, FixedData } from "../src/modules/expenses/domain";
import { balanceOf, type Line, METHODS, type Progress, type SaleReturn, soldStock, progressData, returnData, saleData, totalOf } from "../src/modules/sales/domain";

const TODAY = "2026-12-23";
const DECEMBER = { from: "2026-12-01", to: "2026-12-31" };
const line = (quantity: number, unitPrice: number, unitCost: number | null, productId: string | null = "a"): Line =>
  ({ productId, description: "Armazón ficticio", quantity, unitPrice, unitCost });
const sale = (
  date: string, lines: Line[], progress: Partial<ClosingSale["sale"]["progress"]> = {}, returns: SaleReturn[] = [], discount = 0,
): ClosingSale => ({ sale: { date, lines, discount, progress: { laboratory: "", laboratoryCost: null, cancelled: null, ...progress } }, returns });
const back = (date: string, credited: number, quantity = 0, productId = "a", id = `${date}-${credited}`): SaleReturn =>
  ({ id, saleId: "s", date, credited, products: quantity ? [{ productId, quantity }] : [], reason: "Motivo ficticio" });
const pay = (date: string, cents: number, method = "Efectivo", fee = 0, saleId = "s") => ({ date, cents, method, fee, saleId });
const expense = (changes: Partial<ExpenseData>): ExpenseData => ({
  date: "2026-12-05", category: "", description: "Gasto ficticio", supplier: "", amount: 1000, method: "Efectivo", paidDate: "", affectsResult: true, fixedId: null, voided: false, ...changes,
});
const fixed: FixedData = { category: "", description: "Renta ficticia", amount: 31000, firstDay: "2026-01-01", lastDay: "" };

type Rows = Parameters<typeof closingOf>[0];
const close = (rows: Partial<Rows>, period = DECEMBER, today = TODAY) => closingOf({ sales: [], payments: [], expenses: [], fixed: [], ...rows }, period, today);
const day = (date: string) => ({ from: date, to: date });
const ZERO = { sales: 0, returns: 0, cancellations: 0, productCost: 0, costPutBack: 0, laboratory: 0, fees: 0, expenses: 0, fixed: 0, total: 0, linesWithoutCost: 0, salesWithoutLaboratoryCost: 0 };

test("weeks go Monday to Sunday and months first to last, across years and leap years", () => {
  // 2026-12-28 is a Monday; 2027-01-03 a Sunday.
  for (const date of ["2026-12-28", "2027-01-01", "2027-01-03"]) expect(weekOf(date)).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  expect(weekOf("2026-12-27")).toEqual({ from: "2026-12-21", to: "2026-12-27" });
  expect(monthOf("2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  expect(monthOf("2026-02-10").to).toBe("2026-02-28");
  expect(beside(monthOf, monthOf("2026-01-31"))).toEqual({ previous: monthOf("2025-12-01"), next: monthOf("2026-02-01") });
  expect(beside(weekOf, weekOf("2027-01-01"))).toEqual({ previous: weekOf("2026-12-21"), next: weekOf("2027-01-04") });
});

test("cash by method: received, refunded, fees, paid expenses and net; 'without method' only if there is one", () => {
  const rows = {
    payments: [pay("2026-12-02", 10000, "Tarjeta de débito", 250), pay("2026-12-03", -4000, "Tarjeta de débito", -100), pay("2026-12-03", 500), pay("2026-11-30", 7)],
    expenses: [
      expense({ date: "2026-11-01", paidDate: "2026-12-04", amount: 300 }),
      expense({ paidDate: "2026-12-04", amount: 999, voided: true }),
      expense({ amount: 999 }),
    ],
  };
  const { cash } = close(rows);
  expect(cash.methods.map((m) => m.method)).toEqual(METHODS);
  expect(cash.methods[1]).toEqual({ method: "Tarjeta de débito", received: 10000, refunded: 4000, fees: 150, expenses: 0, net: 5850 });
  expect(cash.methods[0]).toEqual({ method: "Efectivo", received: 500, refunded: 0, fees: 0, expenses: 300, net: 200 });
  expect(cash.total).toEqual({ received: 10500, refunded: 4000, fees: 150, expenses: 300, net: 6050 });
  expect(collectedOf(cash)).toBe(6500);
  const old = close({ payments: [pay("2026-12-02", 800, "")] }).cash;
  expect(old.methods.at(-1)).toMatchObject({ method: "", received: 800, net: 800 });
  expect(close({ payments: [pay("2026-12-02", 800, "Vale"), pay("nunca", 1)] }).unreadable.payments).toBe(2);
});

test("a fee given back on a cash refund leaves the drawer alone and returns to the method that charged it", () => {
  const payments = [
    pay("2026-11-30", 10000, "Tarjeta de crédito", 500),
    // Of another sale: it is not the one that gets the fee back.
    pay("2026-11-30", 10000, "Tarjeta de débito", 200, "other"),
    pay("2026-12-02", -10000, "Efectivo", -500),
  ];
  expect(expectedCash({ counts: [], payments, expenses: [], movements: [] }, TODAY).cents).toBe(-10000);
  const { cash, result } = close({ payments });
  expect(activeMethods(cash)).toEqual([
    { method: "Efectivo", received: 0, refunded: 10000, fees: 0, expenses: 0, net: -10000 },
    { method: "Tarjeta de crédito", received: 0, refunded: 0, fees: -500, expenses: 0, net: 500 },
  ]);
  expect(cash.total).toEqual({ received: 0, refunded: 10000, fees: -500, expenses: 0, net: -9500 });
  expect(result.fees).toBe(-500);
});

test("every line of the result apart", () => {
  const { result } = close({
    sales: [
      sale("2026-12-02", [line(2, 50000, 20000), line(1, 3000, null, null)], { laboratory: "Laboratorio ficticio", laboratoryCost: 7000 }, [back("2026-12-03", 10000, 1)], 1000),
      sale("2026-12-04", [line(1, 9000, 4000)], { laboratory: "Laboratorio ficticio", cancelled: { date: "2026-12-05", restock: ["a"] } }),
    ],
    payments: [pay("2026-12-02", 1000, "Tarjeta de crédito", 40)],
    expenses: [expense({ amount: 600 }), expense({ amount: 999, voided: true }), expense({ amount: 999, affectsResult: false })],
    fixed: [fixed],
  });
  const expected = {
    sales: 102000 + 9000, returns: 10000, cancellations: 9000, productCost: 44000, costPutBack: 24000, laboratory: 7000, fees: 40, expenses: 600, fixed: 23000,
    linesWithoutCost: 1, salesWithoutLaboratoryCost: 1,
  };
  expect(result).toEqual({ ...expected, total: 111000 - 10000 - 9000 - 44000 + 24000 - 7000 - 40 - 600 - 23000 });
});

test("a return and a cancellation count in their own period, not the sale's", () => {
  const sales = [sale("2026-11-10", [line(2, 50000, 20000)], { laboratoryCost: 7000, cancelled: { date: "2026-12-05", restock: ["a"] } }, [back("2026-12-02", 30000, 1)])];
  expect(close({ sales }, monthOf("2026-11-01")).result).toEqual({ ...ZERO, sales: 100000, productCost: 40000, laboratory: 7000, total: 53000 });
  expect(close({ sales }).result).toEqual({ ...ZERO, returns: 30000, cancellations: 70000, costPutBack: 40000, total: -60000 });
});

test("two returns never credit more than the total nor put back more than was sold", () => {
  const sales = [sale("2026-12-01", [line(1, 10000, 4000)], {}, [back("2026-12-03", 8000, 1), back("2026-12-02", 7000, 1)])];
  expect(close({ sales }, day("2026-12-02")).result).toMatchObject({ returns: 7000, costPutBack: 4000 });
  expect(close({ sales }, day("2026-12-03")).result).toMatchObject({ returns: 3000, costPutBack: 0 });
  expect(close({ sales }).result.returns).toBe(balanceOf({ total: 10000, credited: [8000, 7000], payments: [], cancelled: false }).returned);
});

test("a return after the cancellation takes no money, and puts back only what stayed out", () => {
  const sales = (restock: string[]) => [sale("2026-12-01", [line(1, 10000, 4000)], { cancelled: { date: "2026-12-02", restock } }, [back("2026-12-03", 5000, 1)])];
  expect(close({ sales: sales(["a"]) }).result).toMatchObject({ returns: 0, cancellations: 10000, costPutBack: 4000, total: -4000 + 4000 });
  expect(close({ sales: sales([]) }, day("2026-12-02")).result).toMatchObject({ cancellations: 10000, costPutBack: 0 });
  expect(close({ sales: sales([]) }, day("2026-12-03")).result).toMatchObject({ returns: 0, costPutBack: 4000 });
  // The same day, the return goes first.
  const same = [sale("2026-12-01", [line(1, 10000, 4000)], { cancelled: { date: "2026-12-02", restock: [] } }, [back("2026-12-02", 5000)])];
  expect(close({ sales: same }).result).toMatchObject({ returns: 5000, cancellations: 5000 });
});

test("a cancelled sale that is not put back stays as cost, and its laboratory too", () => {
  const sales = [sale("2026-12-01", [line(1, 10000, 4000)], { laboratoryCost: 1500, cancelled: { date: "2026-12-02", restock: [] } })];
  expect(close({ sales }).result).toMatchObject({ productCost: 4000, costPutBack: 0, laboratory: 1500, total: -5500 });
});

test("pieces of one product with two costs go back in the order of the lines", () => {
  const sales = [sale("2026-12-01", [line(1, 10000, 100), line(2, 10000, 300)], {}, [back("2026-12-02", 0, 2), back("2026-12-03", 0, 5)])];
  expect(close({ sales }, day("2026-12-02")).result.costPutBack).toBe(400);
  expect(close({ sales }, day("2026-12-03")).result.costPutBack).toBe(300);
});

test("events dated before their sale still add up", () => {
  const sales = [sale("2026-12-10", [line(1, 10000, 4000)], { cancelled: { date: "2026-12-05", restock: ["a"] } })];
  expect(close({ sales }, day("2026-12-05")).result).toMatchObject({ cancellations: 10000, costPutBack: 4000 });
  expect(close({ sales }).result.total).toBe(0);
});

test("a fixed expense and its payment: cash once, the result only its share", () => {
  const rows = { fixed: [fixed], expenses: [expense({ amount: 31000, paidDate: "2026-12-02", affectsResult: false, fixedId: "f" })] };
  const closing = close(rows, DECEMBER, "2027-01-01");
  expect(closing.cash.total.expenses).toBe(31000);
  expect(closing.result).toEqual({ ...ZERO, fixed: 31000, total: -31000 });
});

test("a month across a change of amount", () => {
  const amounts = [{ ...fixed, amount: 30000, lastDay: "2026-04-15" }, { ...fixed, amount: 60000, firstDay: "2026-04-16" }];
  expect(close({ fixed: amounts }, monthOf("2026-04-01")).result.fixed).toBe(45000);
});

test("a running period stops at today, and a future one is empty", () => {
  const rows = {
    sales: [sale("2026-12-24", [line(1, 10000, 1)])],
    payments: [pay("2026-12-24", 5000)],
    expenses: [expense({ date: "2026-12-24" }), expense({ date: "2026-12-24", paidDate: "2026-12-24" })],
    fixed: [fixed],
  };
  const running = close(rows);
  expect(running.result).toEqual({ ...ZERO, fixed: 23000, total: -23000 });
  expect(running.cash.total.net).toBe(0);
  const future = close(rows, monthOf("2027-01-01"));
  expect(future.result).toEqual(ZERO);
  expect(future.cash.total).toEqual({ received: 0, refunded: 0, fees: 0, expenses: 0, net: 0 });
});

test("a week across New Year", () => {
  const rows = { payments: [pay("2026-12-31", 100), pay("2027-01-01", 20), pay("2027-01-04", 3)], fixed: [fixed] };
  const closing = close(rows, weekOf("2027-01-01"), "2027-02-01");
  expect(closing.cash.total.received).toBe(120);
  expect(closing.result.fixed).toBe(7000);
});

describe("adding up", () => {
  // A fixed seed, so that a failure repeats.
  let seed = 20261226;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const date = () => `2026-12-${String(1 + random(31)).padStart(2, "0")}`;
  const lines = () => Array.from({ length: 1 + random(3) }, () => line(1 + random(3), random(5000), random(4) ? random(3000) : null, random(3) ? "ab"[random(2)]! : null));
  const sales = Array.from({ length: 60 }, (_, i) => {
    const agreed = lines();
    const returns = Array.from({ length: random(4) }, (_, j) => back(date(), random(8000), random(4), "ab"[random(2)]!, `${i}-${j}`));
    return sale(date(), agreed, {
      laboratory: random(2) ? "Laboratorio ficticio" : "", laboratoryCost: random(2) ? random(900) : null,
      cancelled: random(3) ? null : { date: date(), restock: ["a", "b"].filter(() => random(2)) },
    }, returns);
  });
  const rows: Rows = {
    sales,
    payments: Array.from({ length: 80 }, () => pay(date(), random(20000) - 5000, ["", ...METHODS][random(5)]!, random(200) - 50)),
    expenses: Array.from({ length: 40 }, () => expense({ date: date(), paidDate: random(2) ? date() : "", amount: 1 + random(9000), affectsResult: !!random(2), voided: !random(5) })),
    fixed: [{ ...fixed, amount: 100001 }],
  };

  test("the days of a month add up to the month", () => {
    const month = closingOf(rows, DECEMBER, "2027-01-01");
    const days = Array.from({ length: 31 }, (_, i) => closingOf(rows, day(`2026-12-${String(i + 1).padStart(2, "0")}`), "2027-01-01"));
    const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
    for (const key of Object.keys(month.result) as (keyof typeof month.result)[]) expect([key, total(days.map((d) => d.result[key]))]).toEqual([key, month.result[key]]);
    for (const key of Object.keys(month.cash.total) as (keyof typeof month.cash.total)[]) {
      expect(total(days.map((d) => d.cash.total[key]))).toBe(month.cash.total[key]);
      for (const m of month.cash.methods) expect(total(days.map((d) => d.cash.methods.find((x) => x.method === m.method)?.[key] ?? 0))).toBe(m[key]);
    }
  });

  test("over the whole life of the sales, it agrees with their balance and their stock", () => {
    for (const { sale: s, returns } of sales) {
      // One cent of cost a piece, so that the cost put back counts pieces.
      const priced = s.lines.map((l) => ({ ...l, unitCost: 1 }));
      const { result } = close({ sales: [{ sale: { ...s, lines: priced }, returns }] }, DECEMBER, "2027-01-01");
      const balance = balanceOf({ total: totalOf(s), credited: returns.map((r) => r.credited), payments: [], cancelled: !!s.progress.cancelled });
      expect(result.returns + result.cancellations).toBe(s.progress.cancelled ? balance.total : balance.returned);
      const progress: Progress = { status: "Solicitado", lens: "", treatments: "", promisedDate: "", dueDates: [], duePaid: 0, note: "", ...s.progress };
      const stock = soldStock({
        sales: [{ id: "s", data: saleData({ lines: priced, discount: s.discount, note: "", warrantyOf: null }) }],
        progress: [{ id: "s", data: progressData(progress) }],
        returns: returns.map((r, i) => ({ id: `r${i}`, saleId: "s", products: returnData(r.products) })),
        reviews: [],
      });
      const stillOut = -stock.changes.reduce((sum, c) => sum + c.quantity, 0);
      const fromInventory = priced.filter((l) => l.productId !== null).reduce((sum, l) => sum + l.quantity, 0);
      expect(result.costPutBack).toBe(fromInventory - stillOut);
    }
  });
});

test("a count with none of an earlier day is the starting point, also the second of that day", () => {
  const counts = [{ date: "2026-12-20" }, { date: "2026-12-20" }, { date: "2026-12-22" }];
  expect(counts.map((c) => isStartingPoint(c, counts))).toEqual([true, true, false]);
});

test("what was recorded after counting, and the payment methods with activity", () => {
  expect([recordedAfter({ expected: 1000 }, 1500), recordedAfter({ expected: 1000 }, 700), recordedAfter({ expected: 1000 }, 1000)]).toEqual([500, -300, 0]);
  expect(activeMethods(close({}).cash)).toEqual([]);
  // In and out for the same amount is still activity.
  const { cash } = close({ payments: [pay("2026-12-02", 500, "Transferencia"), pay("2026-12-03", -500, "Transferencia")] });
  expect(activeMethods(cash).map((m) => m.method)).toEqual(["Transferencia"]);
});
