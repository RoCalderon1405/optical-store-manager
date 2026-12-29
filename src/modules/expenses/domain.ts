/** Expenses and fixed expenses: what is valid to store and the share of each day. No database, network or clock. */
import { z } from "zod";
import { UserError } from "../../shared/errors";
import { collapse, isDate, parser } from "../../shared/validation";
import { METHODS, type Method } from "../sales/domain";

/** Money in whole cents. '' means absent. `fixedId` is the fixed expense this one pays, if any. */
export type ExpenseData = {
  date: string;
  category: string;
  description: string;
  supplier: string;
  amount: number;
  method: Method;
  paidDate: string;
  affectsResult: boolean;
  fixedId: string | null;
  voided: boolean;
};
export type Expense = ExpenseData & { id: string };
/** `amount` is of a whole month. Both days are included; `lastDay` '' has no end. */
export type FixedData = { category: string; description: string; amount: number; firstDay: string; lastDay: string };
export type FixedExpense = FixedData & { id: string };

export class ExpenseError extends UserError {
  readonly code = "expense";
}

/* Stored texts. The keys are listed so that equal values always give equal text: it is what gets compared and merged. */
export const expenseData = ({ date, category, description, supplier, amount, method, paidDate, affectsResult, fixedId, voided }: ExpenseData) =>
  JSON.stringify({ date, category, description, supplier, amount, method, paidDate, affectsResult, fixedId, voided });
export const fixedData = ({ category, description, amount, firstDay, lastDay }: FixedData) =>
  JSON.stringify({ category, description, amount, firstDay, lastDay });

const day = z.string().refine(isDate);
const optionalDay = z.string().refine((d) => !d || isDate(d));
const cents = z.int().min(1);

export const parseExpense = parser<ExpenseData>(
  z.object({
    date: day, category: z.string(), description: z.string(), supplier: z.string(), amount: cents, method: z.enum(METHODS),
    paidDate: optionalDay, affectsResult: z.boolean(), fixedId: z.string().nullable(), voided: z.boolean(),
  }).refine((e) => e.fixedId === null || !e.affectsResult),
);
export const parseFixed = parser<FixedData>(
  z.object({ category: z.string(), description: z.string(), amount: cents, firstDay: day, lastDay: optionalDay })
    .refine((f) => !f.lastDay || f.lastDay >= f.firstDay),
);

/* What is typed. */

const text = (max: number) => z.string().transform(collapse).pipe(z.string().max(max, `Usa ${max} caracteres como máximo`)).default("");
const description = z.string().transform(collapse).pipe(z.string().min(1, "Escribe la descripción").max(200, "Usa 200 caracteres como máximo"));
const id = z.uuid("No se pudo identificar lo que se iba a guardar");
const amount = z.int("Escribe una cantidad válida").min(1, "La cantidad debe ser mayor que cero");
const typedDay = z.string().refine(isDate, "Fecha no válida");
const typedOptionalDay = z.string().default("").refine((d) => !d || isDate(d), "Fecha no válida");

/** `date` '' is today. Only an unpaid expense may be dated in the future. */
export const expenseSchema = (today: string) =>
  z.object({
    date: typedOptionalDay,
    category: text(60),
    description,
    supplier: text(120),
    amount,
    method: z.enum(METHODS, "Elige cómo se paga"),
    paidDate: typedOptionalDay.refine((d) => d <= today, "La fecha de pago no puede ser futura"),
    affectsResult: z.boolean(),
    fixedId: z.string().nullable().default(null),
    voided: z.boolean().default(false),
  })
    .refine((e) => !e.paidDate || e.date <= today, { path: ["date"], message: "Un gasto pagado no puede tener fecha futura" })
    .refine((e) => e.fixedId === null || !e.affectsResult, { path: ["affectsResult"], message: "El pago de un gasto fijo no afecta la utilidad" });

const ENDS_BEFORE = { path: ["lastDay"], message: "El último día no puede ser anterior al primero" };
const fixedFields = { category: text(60), description, firstDay: typedDay, lastDay: typedOptionalDay };
const inOrder = (f: { firstDay: string; lastDay: string }) => !f.lastDay || f.lastDay >= f.firstDay;
export const fixedSchema = z.object({ ...fixedFields, amount }).refine(inOrder, ENDS_BEFORE);
/** Without the amount: it is changed by closing this one and opening another. */
export const fixedEditSchema = z.object(fixedFields).refine(inOrder, ENDS_BEFORE);
export const newAmountSchema = z.object({ amount, from: typedDay });
export const newId = id;

/** What typing creates: `id`s are made when the form opens, so that saving twice does not save two. */
export type ExpenseDraft = Omit<ExpenseData, "date" | "category" | "supplier" | "paidDate" | "fixedId" | "voided">
  & Partial<Pick<ExpenseData, "date" | "category" | "supplier" | "paidDate" | "fixedId" | "voided">>;
export type FixedDraft = Omit<FixedData, "category" | "lastDay"> & Partial<Pick<FixedData, "category" | "lastDay">>;

export const expenseState = (e: ExpenseData) => (e.voided ? "Anulado" : e.paidDate ? "Pagado" : "Por pagar");
/** Payments of one fixed expense that share a month: maybe the same one recorded on two devices. Voided ones are out. */
export function paidTwice<T extends Pick<ExpenseData, "fixedId" | "date" | "voided">>(
  expenses: readonly T[],
  fixed: readonly (Pick<FixedData, "description" | "firstDay" | "lastDay"> & { id: string })[] = [],
) {
  // A change of amount closes a row and opens another the next day: both are one fixed expense.
  const first = (id: string | null): string | null => {
    const row = fixed.find((f) => f.id === id);
    const before = row && fixed.find((f) => f.description === row.description && f.lastDay === dayBefore(row.firstDay));
    return before ? first(before.id) : id;
  };
  const key = (e: T) => `${first(e.fixedId)}/${e.date.slice(0, 7)}`;
  const live = expenses.filter((e) => e.fixedId !== null && !e.voided);
  const count = new Map<string, number>();
  for (const e of live) count.set(key(e), (count.get(key(e)) ?? 0) + 1);
  return live.filter((e) => count.get(key(e))! > 1);
}
export const hasEnded = (f: Pick<FixedData, "lastDay">, today: string) => !!f.lastDay && f.lastDay < today;
export const inForce = (f: Pick<FixedData, "firstDay" | "lastDay">, today: string) => f.firstDay <= today && !hasEnded(f, today);

export const dayBefore = (date: string) => new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);

/**
 * The id of the row a change of amount opens: of the row it closes and the last day that one had. So two devices
 * changing the same one meet in one row, as a conflict if they differ, and a later change in an ended row has its own.
 */
export async function nextFixedId(id: string, lastDay: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${id} ${lastDay}`));
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  // Written as a UUID of version 8, the free one.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/* The share. */

/**
 * Share of a fixed expense in the days from `from` to `to`, both included. Each day d of a month of n days takes
 * floor(amount·d/n) − floor(amount·(d−1)/n), so a run of days of one month is the difference of its two ends and
 * a whole month adds up to the amount. In BigInt: amount·d may not fit in a number.
 */
export function shareOf({ amount, firstDay, lastDay }: Pick<FixedData, "amount" | "firstDay" | "lastDay">, from: string, to: string) {
  let start = from > firstDay ? from : firstDay;
  const end = lastDay && lastDay < to ? lastDay : to;
  let total = 0n;
  while (start <= end) {
    const [year, month, first] = start.split("-").map(Number) as [number, number, number];
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const sameMonth = end.startsWith(start.slice(0, 8));
    const last = sameMonth ? Number(end.slice(8)) : days;
    const upTo = (d: number) => (BigInt(amount) * BigInt(d)) / BigInt(days);
    total += upTo(last) - upTo(first - 1);
    if (sameMonth) break;
    start = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  }
  return Number(total);
}
