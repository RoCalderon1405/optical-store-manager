/**
 * Recording and correcting expenses and fixed expenses. Neither is deleted. Each action is one transaction.
 * Whatever adds a row takes the id that the form created: saving it again with the same data succeeds without
 * writing, and with other data fails.
 */
import type { Database, Transaction } from "../../core/database/connection";
import {
  dayBefore, type Expense, type ExpenseData, expenseData, type ExpenseDraft, ExpenseError, expenseSchema, type FixedData, fixedData, type FixedDraft,
  fixedEditSchema, type FixedExpense, fixedSchema, newAmountSchema, newId,
} from "./domain";
import { expenses, fixedExpenses, readExpenseRow, readExpenseRows, readFixedRow, readFixedRows } from "./repository";

const REPEATED = "Esto ya se había guardado con otros datos; no se guardó nada. Vuelve a abrirlo y revísalo.";

/** For whoever needs them inside its own transaction. */
export const readExpenses = async (tx: Transaction) => expenses.readable(await readExpenseRows(tx));
export const readFixedExpenses = async (tx: Transaction) => fixedExpenses.readable(await readFixedRows(tx));

export const listExpenses = (database: Database) => database.db.transaction(readExpenses);
export const listFixedExpenses = (database: Database) => database.db.transaction(readFixedExpenses);

/** Also one that cannot be read: it is there. */
async function checkFixed(tx: Transaction, id: string | null) {
  if (id !== null && !(await readFixedRow(tx, id))) throw new ExpenseError("No se encontró ese gasto fijo; no se guardó nada.");
}

export function createExpense(database: Database, draft: ExpenseDraft & { id: string }, today: string): Promise<Expense> {
  return database.db.transaction(async (tx) => {
    const id = newId.parse(draft.id);
    const typed: ExpenseData = expenseSchema(today).parse(draft);
    const stored = await readExpenseRow(tx, id);
    const before = stored && expenses.readable([stored]).values[0];
    const value = { ...typed, date: typed.date || before?.date || today };
    const data = expenseData(value);
    if (stored) {
      if (stored.data !== data) throw new ExpenseError(REPEATED);
      return { ...value, id };
    }
    await checkFixed(tx, value.fixedId);
    await expenses.insert(tx, { id, data });
    return { ...value, id };
  });
}

/** Also how one is voided or marked as paid. `opened` is the expense as the form showed it. */
export function updateExpense(database: Database, id: string, opened: ExpenseData, draft: ExpenseDraft, today: string): Promise<Expense> {
  return database.db.transaction(async (tx) => {
    const { replace } = await expenses.open(tx, id, opened);
    const typed = expenseSchema(today).parse(draft);
    const value = { ...typed, date: typed.date || today };
    await checkFixed(tx, value.fixedId);
    await replace(value);
    return { ...value, id };
  });
}

export function createFixedExpense(database: Database, draft: FixedDraft & { id: string }): Promise<FixedExpense> {
  return database.db.transaction(async (tx) => {
    const id = newId.parse(draft.id);
    const value: FixedData = fixedSchema.parse(draft);
    const data = fixedData(value);
    const stored = await readFixedRow(tx, id);
    if (stored) {
      if (stored.data !== data) throw new ExpenseError(REPEATED);
    } else await fixedExpenses.insert(tx, { id, data });
    return { ...value, id };
  });
}

/** Everything but the amount; setting `lastDay` ends it. */
export function updateFixedExpense(database: Database, id: string, opened: FixedData, draft: Omit<FixedDraft, "amount">): Promise<FixedExpense> {
  return database.db.transaction(async (tx) => {
    const { found, replace } = await fixedExpenses.open(tx, id, opened);
    const value: FixedData = { ...fixedEditSchema.parse(draft), amount: found.amount };
    await replace(value);
    return { ...value, id };
  });
}

/** Closes `id` on the day before `from` and opens another with the new amount, both or neither. */
export function changeFixedAmount(database: Database, id: string, opened: FixedData, change: { id: string; amount: number; from: string }): Promise<FixedExpense> {
  return database.db.transaction(async (tx) => {
    const next = newAmountSchema.parse(change);
    const value: FixedData = { ...opened, amount: next.amount, firstDay: next.from };
    const lastDay = dayBefore(next.from);
    const stored = await readFixedRow(tx, next.id);
    if (stored) {
      const old = await readFixedRow(tx, id);
      if (stored.data !== fixedData(value) || old?.data !== fixedData({ ...opened, lastDay })) throw new ExpenseError(REPEATED);
      return { ...value, id: next.id };
    }
    const { found, replace } = await fixedExpenses.open(tx, id, opened);
    if (next.from <= found.firstDay) throw new ExpenseError("El nuevo monto debe empezar después del primer día del actual; no se cambió nada.");
    if (found.lastDay && next.from > found.lastDay) throw new ExpenseError("Ese gasto fijo termina antes de esa fecha; no se cambió nada.");
    await replace({ ...found, lastDay });
    await fixedExpenses.insert(tx, { id: next.id, data: fixedData(value) });
    return { ...value, id: next.id };
  });
}
