/** The only place in the expenses that queries the database. */
import { eq } from "drizzle-orm";
import type { Transaction } from "../../core/database/connection";
import { expense, fixedExpense } from "../../core/database/schema";
import { wholeTable } from "../../core/database/wholeTable";
import { expenseData, fixedData, parseExpense, parseFixed } from "./domain";

export const expenses = wholeTable(expense, {
  parse: parseExpense,
  serialize: expenseData,
  notFound: "No se encontró ese gasto; no se cambió nada.",
  stale: "Este gasto cambió desde que lo abriste; no se guardó nada.",
  notSaved: "No se pudo guardar el gasto; no se cambió nada.",
});
export const fixedExpenses = wholeTable(fixedExpense, {
  parse: parseFixed,
  serialize: fixedData,
  notFound: "No se encontró ese gasto fijo; no se cambió nada.",
  stale: "Este gasto fijo cambió desde que lo abriste; no se guardó nada.",
  notSaved: "No se pudo guardar el gasto fijo; no se cambió nada.",
});

export const readExpenseRows = (tx: Transaction) => tx.select().from(expense);
export const readFixedRows = (tx: Transaction) => tx.select().from(fixedExpense);

export async function readExpenseRow(tx: Transaction, id: string) {
  const [row] = await tx.select().from(expense).where(eq(expense.id, id));
  return row;
}
export async function readFixedRow(tx: Transaction, id: string) {
  const [row] = await tx.select().from(fixedExpense).where(eq(fixedExpense.id, id));
  return row;
}
