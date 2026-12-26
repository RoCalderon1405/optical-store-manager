/** Cash: what is valid to store and what there should be in the drawer. No database, network or clock. */
import { z } from "zod";
import { collapse, isDate } from "../../shared/validation";
import type { ExpenseData } from "../expenses/domain";
import { METHODS, type Method } from "../sales/domain";

/** Money in whole cents. A negative `cents` was taken out of the drawer. */
export type CashMovement = { id: string; date: string; cents: number; reason: string };
/** `moment` is an ISO instant: it only orders the counts of one day. */
export type CashCount = { id: string; date: string; moment: string; counted: number; expected: number; note: string };
export type CashMovementDraft = { id: string; date?: string; cents: number; reason: string };
export type CashCountDraft = { id: string; date?: string; counted: number; note?: string };

/** Its message is for the person and carries no data of anyone. */
export class CashError extends Error {
  readonly code = "cash";
}

const CASH: Method = "Efectivo";

export const readableMovement = (m: CashMovement) => isDate(m.date) && Number.isSafeInteger(m.cents);
export const readableCount = (c: CashCount) =>
  isDate(c.date) && z.iso.datetime().safeParse(c.moment).success && Number.isSafeInteger(c.counted) && Number.isSafeInteger(c.expected);

/**
 * What there should be in the drawer at the end of `date`: the last count of an earlier day, plus what came in and
 * less what went out in cash on the days after it up to `date`. The last count of a day stands for the whole of
 * that day, whatever time it was made: nothing dated that day is added again, and the other counts of `date` do
 * not matter. With no earlier count, everything up to `date`.
 *
 * `unreadable` rows are left out of `cents`, which then may be wrong: whoever shows it has to say so.
 */
export function expectedCash(
  rows: {
    counts: readonly CashCount[];
    payments: readonly { cents: number; fee: number; date: string; method: string }[];
    expenses: readonly ExpenseData[];
    movements: readonly CashMovement[];
  },
  date: string,
) {
  let unreadable = 0;
  const counts = rows.counts.filter((c) => readableCount(c) || !++unreadable);
  const order = (c: CashCount) => `${c.date} ${new Date(c.moment).toISOString()} ${c.id}`;
  const base = counts.filter((c) => c.date < date).sort((a, b) => order(a).localeCompare(order(b))).at(-1);
  const since = (d: string) => d <= date && (!base || d > base.date);
  let cents = base?.counted ?? 0;
  for (const p of rows.payments) {
    const known = isDate(p.date) && Number.isSafeInteger(p.cents) && Number.isSafeInteger(p.fee)
      // '' is a payment that is not of a sale: it says no method.
      && (p.method === "" || (METHODS as readonly string[]).includes(p.method));
    if (!known) unreadable++;
    else if (p.method === CASH && since(p.date)) cents += p.cents - p.fee;
  }
  for (const e of rows.expenses) if (!e.voided && e.method === CASH && e.paidDate && since(e.paidDate)) cents -= e.amount;
  for (const m of rows.movements) {
    if (!readableMovement(m)) unreadable++;
    else if (since(m.date)) cents += m.cents;
  }
  return { cents, unreadable };
}

/* What is typed. */

const id = z.uuid("No se pudo identificar lo que se iba a guardar");
/** '' is today, for whoever saves it. */
const pastDate = (today: string) =>
  z.string().default("")
    .refine((d) => !d || isDate(d), "Fecha no válida")
    .refine((d) => d <= today, "La fecha no puede ser futura");
const text = z.string().transform(collapse).pipe(z.string().max(200, "Usa 200 caracteres como máximo"));

export const movementSchema = (today: string) =>
  z.object({
    id,
    date: pastDate(today),
    cents: z.int("Escribe una cantidad válida").refine((c) => c !== 0, "La cantidad no puede ser cero"),
    reason: text.pipe(z.string().min(1, "Escribe el motivo")),
  });
export const countSchema = (today: string) =>
  z.object({
    id,
    date: pastDate(today),
    counted: z.int("Escribe una cantidad válida").min(0, "No puede ser negativo"),
    note: text.default(""),
  });
