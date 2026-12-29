/** Expenses, fixed expenses and cash: the pure rules. Fictional data only. */
import { describe, expect, test } from "vitest";
import { subjectOf } from "../src/modules/backup/screens/describe";
import { type CashCount, countSchema, expectedCash, movementSchema } from "../src/modules/closings/domain";
import { paidTwice, dayBefore, type ExpenseData, expenseData, expenseSchema, fixedData, fixedSchema, parseExpense, parseFixed, shareOf } from "../src/modules/expenses/domain";

const TODAY = "2026-12-23";
const expense: ExpenseData = {
  date: TODAY, category: "", description: "Renta ficticia", supplier: "", amount: 100, method: "Efectivo", paidDate: TODAY, affectsResult: true, fixedId: null, voided: false,
};
const fixed = { category: "", description: "Renta ficticia", amount: 100000, firstDay: "2026-01-01", lastDay: "" };

describe("the share of a fixed expense", () => {
  test.each([["2026-02", 28], ["2028-02", 29], ["2026-04", 30], ["2026-01", 31]])("%s adds up exactly", (month, days) => {
    for (const amount of [1, 100000, 100001, Number.MAX_SAFE_INTEGER]) {
      const each = Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`).map((d) => shareOf({ ...fixed, amount, firstDay: "2000-01-01" }, d, d));
      expect(each.reduce((a, b) => a + BigInt(b), 0n)).toBe(BigInt(amount));
      expect(shareOf({ ...fixed, amount, firstDay: "2000-01-01" }, `${month}-01`, `${month}-${days}`)).toBe(amount);
      expect(Math.max(...each) - Math.min(...each)).toBeLessThanOrEqual(1);
    }
  });

  test("across months and years, only the days in force", () => {
    // 100000 · 3 / 31 from the end of January, plus the first 7 of 28 of February.
    expect(shareOf(fixed, "2026-01-29", "2026-02-07")).toBe(100000 - Math.floor((100000 * 28) / 31) + 25000);
    expect(shareOf(fixed, "2025-12-01", "2027-01-31")).toBe(13 * 100000);
    expect(shareOf({ ...fixed, firstDay: "2026-04-16", lastDay: "2026-05-31" }, "2026-01-01", "2026-12-31")).toBe(150000);
    expect(shareOf(fixed, "2026-02-02", "2026-02-01")).toBe(0);
    expect(shareOf({ ...fixed, lastDay: "2026-01-31" }, "2026-02-01", "2026-02-28")).toBe(0);
  });

  test("a change of amount midway adds both parts", () => {
    const old = { ...fixed, amount: 30000, lastDay: dayBefore("2026-04-16") };
    const next = { ...fixed, amount: 60000, firstDay: "2026-04-16" };
    expect(old.lastDay).toBe("2026-04-15");
    expect(shareOf(old, "2026-04-01", "2026-04-30") + shareOf(next, "2026-04-01", "2026-04-30")).toBe(45000);
  });
});

test("what an expense and a fixed expense accept", () => {
  const ok = (changes: Partial<ExpenseData>) => expenseSchema(TODAY).safeParse({ ...expense, ...changes }).success;
  expect(ok({})).toBe(true);
  expect(ok({ date: "2027-01-01", paidDate: "" })).toBe(true);
  expect(ok({ date: "2027-01-01" })).toBe(false);
  expect(ok({ paidDate: "2026-12-24" })).toBe(false);
  expect(ok({ amount: 0 })).toBe(false);
  expect(ok({ amount: 1.5 })).toBe(false);
  expect(ok({ fixedId: "x" })).toBe(false);
  expect(ok({ fixedId: "x", affectsResult: false })).toBe(true);
  expect(fixedSchema.safeParse({ ...fixed, lastDay: fixed.firstDay }).success).toBe(true);
  expect(fixedSchema.safeParse({ ...fixed, lastDay: "2025-12-31" }).success).toBe(false);
});

test("what arrives from another device is parsed, not trusted", () => {
  expect(parseExpense(expenseData(expense))).toEqual(expense);
  expect(parseFixed(fixedData(fixed))).toEqual(fixed);
  for (const bad of ["{", "null", expenseData({ ...expense, amount: -1 }), expenseData({ ...expense, paidDate: "2026-02-30" }), expenseData({ ...expense, fixedId: "x" })])
    expect(parseExpense(bad)).toBeUndefined();
  expect(parseFixed(fixedData({ ...fixed, lastDay: "2025-01-01" }))).toBeUndefined();
  expect(subjectOf("expense/a")).toEqual({ label: "Gasto", kind: "expense" });
  expect(subjectOf("fixed_expense/a")).toEqual({ label: "Gasto fijo", kind: "fixed" });
});

describe("expected cash", () => {
  const count = (date: string, time: string, counted: number): CashCount => ({ id: `${date}${time}`, date, moment: `${date}T${time}:00.000Z`, counted, expected: 0, note: "" });
  const pay = (date: string, cents: number, fee = 0, method = "Efectivo") => ({ date, cents, fee, method });
  const rows = {
    counts: [] as CashCount[],
    payments: [pay("2026-12-20", 1000), pay("2026-12-21", 500, 10), pay("2026-12-22", -200, -5), pay("2026-12-22", 9999, 0, "Transferencia"), pay("2026-12-24", 7777)],
    expenses: [
      { ...expense, date: "2026-12-01", paidDate: "2026-12-22", amount: 100 },
      { ...expense, paidDate: "2026-12-22", amount: 9999, voided: true },
      { ...expense, paidDate: "", amount: 9999 },
      { ...expense, paidDate: "2026-12-22", amount: 9999, method: "Transferencia" as const },
    ],
    movements: [{ id: "m", date: "2026-12-21", cents: -50, reason: "x" }],
  };

  test("with no earlier count, everything up to the date", () => {
    // The fee never moves the drawer: the bank charges it and gives it back.
    expect(expectedCash(rows, "2026-12-23")).toEqual({ cents: 1000 + 500 - 200 - 100 - 50, unreadable: 0 });
  });

  test("from the last count of an earlier day, strictly after it; counts of the same day do not matter", () => {
    const counts = [count("2026-12-20", "09:00", 1), count("2026-12-20", "20:00", 3000), count("2026-12-23", "10:00", 5), count("2026-12-25", "10:00", 5)];
    expect(expectedCash({ ...rows, counts }, "2026-12-23").cents).toBe(3000 + 500 - 200 - 100 - 50);
    // Nothing of the day of the count is added again.
    expect(expectedCash({ ...rows, counts }, "2026-12-21").cents).toBe(3000 + 500 - 50);
  });

  test("what cannot be read is counted as such", () => {
    const damaged = {
      ...rows,
      counts: [{ ...count("2026-12-22", "10:00", 9999), moment: "ayer" }],
      payments: [...rows.payments, pay("2026-13-40", 1), pay("2026-12-22", 1, 0, "Vales")],
      movements: [...rows.movements, { id: "n", date: "2026-99-99", cents: 1, reason: "x" }],
    };
    expect(expectedCash(damaged, "2026-12-23")).toEqual({ cents: 1150, unreadable: 4 });
  });

  test("what a movement and a count accept", () => {
    const id = "11111111-2222-4333-8444-555555555555";
    expect(movementSchema(TODAY).safeParse({ id, cents: -1, reason: "x" }).success).toBe(true);
    for (const bad of [{ cents: 0 }, { reason: "  " }, { date: "2026-12-24" }, { cents: 0.5 }])
      expect(movementSchema(TODAY).safeParse({ id, cents: 1, reason: "x", ...bad }).success).toBe(false);
    expect(countSchema(TODAY).safeParse({ id, counted: 0 }).success).toBe(true);
    expect(countSchema(TODAY).safeParse({ id, counted: -1 }).success).toBe(false);
  });
});

test("a fixed expense recorded twice in a month is pointed out; voided ones and other months are not", () => {
  const paid = (id: string, date: string, fixedId: string | null = "rent", voided = false) => ({ id, date, fixedId, voided });
  const found = paidTwice([paid("a", "2026-12-01"), paid("b", "2026-12-28"), paid("c", "2027-01-01"), paid("d", "2027-01-02", "rent", true),
    paid("e", "2026-12-05", "light"), paid("f", "2026-12-06", null), paid("g", "2026-12-07", null)]);
  expect(found.map((e) => e.id)).toEqual(["a", "b"]);
  // The amount changed in the middle of the month, and one device paid on each row.
  const row = (id: string, firstDay: string, lastDay: string, description = "Renta") => ({ id, description, firstDay, lastDay });
  const rows = [row("rent", "2026-01-01", "2026-12-14"), row("new", "2026-12-15", ""), row("other", "2026-12-15", "", "Luz")];
  expect(paidTwice([paid("a", "2026-12-01"), paid("b", "2026-12-20", "new"), paid("c", "2026-12-21", "other")], rows).map((e) => e.id)).toEqual(["a", "b"]);
});
