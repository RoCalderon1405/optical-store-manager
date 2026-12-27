/**
 * Money put in or taken out of the drawer, counting it, and the closings. The first two are only added. Each action
 * is one transaction.
 * Saving again with the id and data of the form succeeds without writing, and with other data fails.
 */
import type { Database, Transaction } from "../../core/database/connection";
import { readExpenses, readFixedExpenses } from "../expenses/use-cases";
import { readPayments, readSales } from "../sales/use-cases";
import {
  CashError, type CashCount, type CashCountDraft, type CashMovement, type CashMovementDraft, closingOf, countSchema, expectedCash, movementSchema,
  isStartingPoint, type Period, readableCount, readableMovement, recordedAfter,
} from "./domain";
import { insertCount, insertMovement, readCountRow, readCountRows, readMovementRow, readMovementRows } from "./repository";

const REPEATED = "Esto ya se había guardado con otros datos; no se guardó nada. Vuelve a abrirlo y revísalo.";

/** What there should be at the end of `date`, from what is stored now. */
async function readExpected(tx: Transaction, date: string) {
  const expenses = await readExpenses(tx);
  const { cents, unreadable } = expectedCash(
    { counts: await readCountRows(tx), payments: await readPayments(tx), expenses: expenses.values, movements: await readMovementRows(tx) },
    date,
  );
  return { cents, unreadable: unreadable + expenses.unreadable };
}

/** Everything a closing is computed from, read inside the caller's transaction: several periods need one read. */
export async function readClosingRows(tx: Transaction, today: string) {
  const sales = await readSales(tx, today);
  const expenses = await readExpenses(tx);
  const fixed = await readFixedExpenses(tx);
  return {
    sales: [...sales.found.values()],
    payments: await readPayments(tx),
    expenses: expenses.values,
    fixed: fixed.values,
    unreadable: { sales: sales.unreadable, expenses: expenses.unreadable, fixedExpenses: fixed.unreadable },
  };
}

/** The closing of a period from those rows. `unreadable` counts the rows that could not be taken into account. */
export function closingFrom(rows: Awaited<ReturnType<typeof readClosingRows>>, { from, to }: Period, today: string) {
  const { cash, result, unreadable } = closingOf(rows, { from, to }, today);
  return {
    from,
    to,
    cash,
    result,
    unreadable: {
      sales: rows.unreadable.sales + unreadable.sales,
      returns: rows.sales.reduce((sum, d) => sum + d.unreadableReturns, unreadable.returns),
      payments: unreadable.payments,
      expenses: rows.unreadable.expenses,
      fixedExpenses: rows.unreadable.fixedExpenses,
    },
  };
}

/**
 * The closing of a period, computed from everything stored at one moment. The month up to today is the closing of
 * `monthOf(today)`.
 */
export const readClosing = (database: Database, period: Period, today: string) =>
  database.db.transaction(async (tx) => closingFrom(await readClosingRows(tx, today), period, today));

/**
 * The movements and counts, newest first, and what there should be in the drawer at the end of `today`, all from one
 * moment. `after` is how much more (or less) cash the records of the last count's day and earlier say now than when
 * it was counted: the days after do not take it. `unreadable` counts every row left out of the lists or of `expected`.
 */
export const listCash = (database: Database, today: string) =>
  database.db.transaction(async (tx) => {
    const movements = await readMovementRows(tx);
    const counts = await readCountRows(tx);
    const { cents, unreadable } = await readExpected(tx, today);
    const readable = counts.filter(readableCount);
    const last = readable[0];
    const after = last ? recordedAfter(last, (await readExpected(tx, last.date)).cents) : 0;
    return { movements: movements.filter(readableMovement), counts: readable, expected: cents, after, unreadable };
  });

export function addCashMovement(database: Database, draft: CashMovementDraft, today: string): Promise<CashMovement> {
  return database.db.transaction(async (tx) => {
    const { id, date, cents, reason } = movementSchema(today).parse(draft);
    const stored = await readMovementRow(tx, id);
    if (stored) {
      if (stored.cents !== cents || stored.reason !== reason || (date && stored.date !== date)) throw new CashError(REPEATED);
      return stored;
    }
    const movement = { id, date: date || today, cents, reason };
    await insertMovement(tx, movement);
    return movement;
  });
}

/**
 * The expected cash is computed here, from what is stored at this moment. `unreadable` says how many rows it could
 * not take into account: the count is saved anyway, since a row that cannot be read cannot be removed either.
 * `starting` is a count with none of an earlier day.
 */
export function countCash(database: Database, draft: CashCountDraft, today: string, now: Date): Promise<{ count: CashCount; unreadable: number; starting: boolean }> {
  return database.db.transaction(async (tx) => {
    const { id, date, counted, note } = countSchema(today).parse(draft);
    const stored = await readCountRow(tx, id);
    if (stored && (stored.counted !== counted || stored.note !== note || (date && stored.date !== date))) throw new CashError(REPEATED);
    const day = stored?.date ?? (date || today);
    const { cents, unreadable } = await readExpected(tx, day);
    const starting = isStartingPoint({ date: day }, (await readCountRows(tx)).filter(readableCount));
    if (stored) return { count: stored, unreadable, starting };
    const count = { id, date: day, moment: now.toISOString(), counted, expected: cents, note };
    await insertCount(tx, count);
    return { count, unreadable, starting };
  });
}
