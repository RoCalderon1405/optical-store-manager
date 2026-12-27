/** Cash and closings: what is valid to store, what there should be in the drawer and what a period adds up to. No database, network or clock. */
import { z } from "zod";
import { UserError } from "../../shared/errors";
import { collapse, isDate } from "../../shared/validation";
import { type ExpenseData, type FixedData, shareOf } from "../expenses/domain";
import { type Line, METHODS, type Method, type Payment, type Progress, type SaleReturn, totalOf } from "../sales/domain";

/** Money in whole cents. A negative `cents` was taken out of the drawer. */
export type CashMovement = { id: string; date: string; cents: number; reason: string };
/** `moment` is an ISO instant: it only orders the counts of one day. */
export type CashCount = { id: string; date: string; moment: string; counted: number; expected: number; note: string };
export type CashMovementDraft = { id: string; date?: string; cents: number; reason: string };
export type CashCountDraft = { id: string; date?: string; counted: number; note?: string };

export class CashError extends UserError {
  readonly code = "cash";
}

const CASH: Method = "Efectivo";

export const readableMovement = (m: CashMovement) => isDate(m.date) && Number.isSafeInteger(m.cents);
export const readableCount = (c: CashCount) =>
  isDate(c.date) && z.iso.datetime().safeParse(c.moment).success && Number.isSafeInteger(c.counted) && Number.isSafeInteger(c.expected);

type Paid = Pick<Payment, "cents" | "fee" | "date" | "method"> & { saleId?: string | null };
const readablePayment = (p: Paid) =>
  isDate(p.date) && Number.isSafeInteger(p.cents) && Number.isSafeInteger(p.fee)
  // '' is a payment that is not of a sale: it says no method.
  && (p.method === "" || (METHODS as readonly string[]).includes(p.method));

/**
 * What there should be in the drawer at the end of `date`: the last count of an earlier day, plus what came in and
 * less what went out in cash on the days after it up to `date`. The last count of a day stands for the whole of
 * that day, whatever time it was made: nothing dated that day is added again, and the other counts of `date` do
 * not matter. With no earlier count, everything up to `date`. A fee never moves the drawer: the bank takes it, and
 * gives it back, apart from what is handed over.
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
    if (!readablePayment(p)) unreadable++;
    else if (p.method === CASH && since(p.date)) cents += p.cents;
  }
  for (const e of rows.expenses) if (!e.voided && e.method === CASH && e.paidDate && since(e.paidDate)) cents -= e.amount;
  for (const m of rows.movements) {
    if (!readableMovement(m)) unreadable++;
    else if (since(m.date)) cents += m.cents;
  }
  return { cents, unreadable };
}

/** Positive: there was more than expected; negative: less. */
export const differenceOf = ({ counted, expected }: Pick<CashCount, "counted" | "expected">) => counted - expected;

/** No count of an earlier day: it says where the drawer starts, so there is nothing for it to differ from. */
export const isStartingPoint = (count: Pick<CashCount, "date">, counts: readonly Pick<CashCount, "date">[]) => !counts.some((c) => c.date < count.date);

/**
 * How much more (or less) cash the records say now than when it was counted. Only for a count of the day `expectedNow`
 * is of: something was recorded after counting.
 */
export const recordedAfter = (count: Pick<CashCount, "expected">, expectedNow: number) => expectedNow - count.expected;

/* Closings: computed, never stored. */

/** Both days are included. */
export type Period = { from: string; to: string };

const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

/** Monday to Sunday. */
export function weekOf(date: string): Period {
  const from = addDays(date, -((new Date(date).getUTCDay() + 6) % 7));
  return { from, to: addDays(from, 6) };
}
export function monthOf(date: string): Period {
  const [year, month] = date.split("-").map(Number) as [number, number];
  return { from: `${date.slice(0, 8)}01`, to: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) };
}
/** The periods before and after one of `periodOf`. */
export const beside = (periodOf: (date: string) => Period, { from, to }: Period) =>
  ({ previous: periodOf(addDays(from, -1)), next: periodOf(addDays(to, 1)) });

/** In BigInt: a partial sum or a quantity times a cost may not fit in a number. */
const add = (values: readonly (number | bigint)[]) => Number(values.reduce<bigint>((sum, v) => sum + BigInt(v), 0n));

export type ClosingSale = {
  sale: { date: string; lines: readonly Line[]; discount: number; progress: Pick<Progress, "laboratory" | "laboratoryCost" | "cancelled"> };
  returns: readonly SaleReturn[];
};

/**
 * What the sales put in the result of the days `within` accepts. The returns and the cancellation of a sale are
 * applied over its whole life, by date and with the cancellation last on its day, each taking only what is left:
 * two devices can record them independently. Only then are those of the period kept, so periods add up.
 */
function salesIn(sales: readonly ClosingSale[], within: (date: string) => boolean) {
  const lines = { sales: [] as number[], returns: [] as number[], cancellations: [] as number[], productCost: [] as bigint[], costPutBack: [] as bigint[], laboratory: [] as number[] };
  let linesWithoutCost = 0, salesWithoutLaboratoryCost = 0, unreadableSales = 0, unreadableReturns = 0;
  for (const { sale, returns } of sales) {
    const { cancelled, laboratory, laboratoryCost } = sale.progress;
    if (!isDate(sale.date) || (cancelled && !isDate(cancelled.date))) {
      unreadableSales++;
      continue;
    }
    let left = totalOf(sale);
    if (within(sale.date)) {
      lines.sales.push(left);
      for (const { quantity, unitCost } of sale.lines) {
        if (unitCost === null) linesWithoutCost++;
        else lines.productCost.push(BigInt(quantity) * BigInt(unitCost));
      }
      if (laboratoryCost !== null) lines.laboratory.push(laboratoryCost);
      else if (laboratory) salesWithoutLaboratoryCost++;
    }

    // `quantity` is what has not been put back yet; the first lines of a product go back first.
    const out = sale.lines.map((l) => ({ ...l }));
    const putBack = (productId: string, quantity: number, date: string) => {
      for (const line of out) {
        if (line.productId !== productId) continue;
        const pieces = Math.min(quantity, line.quantity);
        line.quantity -= pieces;
        quantity -= pieces;
        if (within(date)) lines.costPutBack.push(BigInt(pieces) * BigInt(line.unitCost ?? 0));
      }
    };
    const events: { key: string; apply: () => void }[] = [];
    for (const r of returns) {
      if (!isDate(r.date) || !Number.isSafeInteger(r.credited) || r.credited < 0) {
        unreadableReturns++;
        continue;
      }
      events.push({
        key: `${r.date} 0 ${r.id}`,
        apply: () => {
          const credit = Math.min(r.credited, left);
          left -= credit;
          if (within(r.date)) lines.returns.push(credit);
          for (const { productId, quantity } of r.products) putBack(productId, quantity, r.date);
        },
      });
    }
    if (cancelled) {
      events.push({
        key: `${cancelled.date} 1`,
        apply: () => {
          if (within(cancelled.date)) lines.cancellations.push(left);
          left = 0;
          for (const productId of cancelled.restock) putBack(productId, Infinity, cancelled.date);
        },
      });
    }
    for (const event of events.sort((a, b) => a.key.localeCompare(b.key))) event.apply();
  }
  return {
    sales: add(lines.sales), returns: add(lines.returns), cancellations: add(lines.cancellations), productCost: add(lines.productCost),
    costPutBack: add(lines.costPutBack), laboratory: add(lines.laboratory), linesWithoutCost, salesWithoutLaboratoryCost, unreadableSales, unreadableReturns,
  };
}

function cashOf(payments: readonly Paid[], expenses: readonly ExpenseData[]) {
  const received = add(payments.filter((p) => p.cents > 0).map((p) => p.cents));
  const refunded = add(payments.filter((p) => p.cents < 0).map((p) => -p.cents));
  const fees = add(payments.map((p) => p.fee));
  const spent = add(expenses.map((e) => e.amount));
  return { received, refunded, fees, expenses: spent, net: add([received, -refunded, -fees, -spent]) };
}

/**
 * A fee given back on a refund in cash comes from the bank, not from the drawer: it goes apart, to the method that
 * charged the sale (the first, if several did).
 */
function byBank(payments: readonly Paid[], all: readonly Paid[]): Paid[] {
  return payments.flatMap((p) => {
    const method = p.method === CASH && p.fee < 0 && all.find((c) => c.saleId === p.saleId && c.method !== CASH && c.fee > 0)?.method;
    return method ? [{ ...p, fee: 0 }, { ...p, cents: 0, method }] : [p];
  });
}

/**
 * Cash and result of a period, up to `today` if it is still running. Cash goes by payment date; `cash_movement`
 * rows are not part of it. A period that has not started is all zeros. The unreadable counts are of everything
 * stored, whatever the period: a row that cannot be read may have no date.
 */
export function closingOf(
  rows: { sales: readonly ClosingSale[]; payments: readonly Paid[]; expenses: readonly ExpenseData[]; fixed: readonly FixedData[] },
  { from, to }: Period,
  today: string,
) {
  const end = to < today ? to : today;
  const within = (date: string) => date >= from && date <= end;
  const payments = rows.payments.filter(readablePayment);
  const paid = byBank(payments.filter((p) => within(p.date)), payments);
  const live = rows.expenses.filter((e) => !e.voided);
  const spent = live.filter((e) => e.paidDate && within(e.paidDate));
  const methods: (Method | "")[] = [...METHODS, ...(paid.some((p) => p.method === "") ? [""] as const : [])];
  const cash = {
    methods: methods.map((method) => ({ method, ...cashOf(paid.filter((p) => p.method === method), spent.filter((e) => e.method === method)) })),
    total: cashOf(paid, spent),
  };

  const { unreadableSales, unreadableReturns, ...sold } = salesIn(rows.sales, within);
  const fees = cash.total.fees;
  const expenses = add(live.filter((e) => e.affectsResult && within(e.date)).map((e) => e.amount));
  const fixed = add(rows.fixed.map((f) => shareOf(f, from, end)));
  const total = add([sold.sales, -sold.returns, -sold.cancellations, -sold.productCost, sold.costPutBack, -sold.laboratory, -fees, -expenses, -fixed]);
  return {
    cash,
    result: { ...sold, fees, expenses, fixed, total },
    unreadable: { sales: unreadableSales, returns: unreadableReturns, payments: rows.payments.length - payments.length },
  };
}

/** The payment methods that had something in the period. */
export const activeMethods = ({ methods }: ReturnType<typeof closingOf>["cash"]) =>
  methods.filter((m) => m.received || m.refunded || m.fees || m.expenses);

/** What was collected in the period of a closing, before fees: the dashboard's figure for a day or a week. */
export const collectedOf = ({ total }: ReturnType<typeof closingOf>["cash"]) => total.received - total.refunded;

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
