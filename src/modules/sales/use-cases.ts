/**
 * Selling, following an order, charging, refunding, returning and cancelling. Each action is one transaction.
 * Whatever adds a row takes the id that the form created: saving it again with the same data succeeds without
 * writing, and with other data fails.
 */
import type { Database, Transaction } from "../../core/database/connection";
import { StaleError } from "../../shared/stale";
import { NotEnoughStockError } from "../inventory/domain";
import { readStock } from "../inventory/use-cases";
import { hasPatient } from "../patients/use-cases";
import {
  splitVoided, voidOf,
  alike, balanceOf, distinctWith, type Balance, type CancelDraft, cancelSchema, checkDueDates, checkTotal, feeOf, type Fees, feesSchema, folio, lineOf, netFee, overdueOf, parseFees,
  parseProgress, parseReturn, parseReview, parseSale, type Payment, type PaymentDraft, paymentSchema, type Progress, progressData, type ProgressDraft, progressSchema,
  quantities, type RefundDraft, repeatedReturns, type Review, reviewData, returnData, type ReturnDraft, returnSchema, type Sale, saleData, type SaleDraft, SaleError, type SaleReturn,
  saleSchema, statusOf, totalOf,
} from "./domain";
import { insertPayment, insertReturn, insertSale, progresses, readAllPayments, readPayment, readReturn, readRows, readStoredFees, saveReview, writeFees } from "./repository";

export type SaleSummary = Sale & Balance & { folio: string; status: ReturnType<typeof statusOf>; progress: Progress; overdue: number;
  /** It has a return that may be a second record of another. */
  toReview: boolean;
};
export type SaleDetail = { sale: SaleSummary; payments: Payment[]; returns: SaleReturn[];
  /** Charges typed wrong: kept, and counted nowhere. */
  voidedPayments: Payment[];
  /** Said to be repeated: kept, and counted nowhere. */
  voided: SaleReturn[];
  /** Ids in `returns` that may be a second record of another; they count until someone says so. */
  repeated: string[];
  warranties: SaleSummary[]; unreadableReturns: number };
export type SaleList = { sales: SaleSummary[]; unreadable: number };

export class NotEnoughSaleStockError extends NotEnoughStockError {
  readonly productId: string;
  constructor(productId: string, stock: number) {
    super(stock);
    this.message = "No hay existencia suficiente; no se guardó la venta.";
    this.productId = productId;
  }
}

const REPEATED = "Esto ya se había guardado con otros datos; no se guardó nada. Vuelve a abrir la venta y revísala.";
const CANCELLED = "Esta venta está cancelada; no se cambió nada.";

/** The rows of each sale, in the order they come in. */
function bySale<T extends { saleId: string }>(rows: readonly T[]) {
  const by = new Map<string, T[]>();
  for (const row of rows) {
    const list = by.get(row.saleId);
    if (list) list.push(row);
    else by.set(row.saleId, [row]);
  }
  return by;
}

/** For whoever computes cash inside its own transaction. */
export const readPayments = async (tx: Transaction) => splitVoided(await readAllPayments(tx)).live;

/** Every sale that can be read, newest first, with what belongs to it. Also for the closings. */
export async function readSales(tx: Transaction, today: string) {
  const rows = await readRows(tx);
  const progress = new Map(rows.progress.map((p) => [p.id, parseProgress(p.data)]));
  const found = new Map<string, Omit<SaleDetail, "warranties">>();
  // Once, not for every sale: that was quadratic.
  const paymentsOf = bySale(rows.payments);
  const returnsOf = bySale(rows.returns);
  const reviewed = new Map(rows.reviews.flatMap((r) => {
    const review = parseReview(r.data);
    return review ? [[r.id, review] as const] : [];
  }));
  let unreadable = 0;
  for (const { id, patientId, date, data } of rows.sales) {
    const agreed = parseSale(data);
    const state = progress.get(id);
    if (!agreed || !state) {
      unreadable++;
      continue;
    }
    const { live: payments, voided: voidedPayments } = splitVoided(paymentsOf.get(id) ?? []);
    const stored = returnsOf.get(id) ?? [];
    const all = stored.map((r) => ({ ...r, products: parseReturn(r.products) ?? [] }));
    const returns = all.filter((r) => !reviewed.get(r.id)?.voided);
    // One that cannot be read is not compared: nothing says what it returned.
    const repeated = repeatedReturns(returns.filter((r) => parseReturn(stored.find((s) => s.id === r.id)!.products)), reviewed);
    const money = balanceOf({ total: totalOf(agreed), credited: returns.map((r) => r.credited), payments: payments.map((p) => p.cents), cancelled: !!state.cancelled });
    const sale: SaleSummary = {
      ...agreed, id, patientId, date, ...money, folio: folio(date, id), status: statusOf(state), progress: state, overdue: overdueOf(state, money, today), toReview: repeated.length > 0,
    };
    found.set(id, {
      sale, payments, voidedPayments, returns, repeated, voided: all.filter((r) => reviewed.get(r.id)?.voided), unreadableReturns: stored.filter((r) => !parseReturn(r.products)).length,
    });
  }
  return { found, unreadable, rows, reviewed };
}

async function openSale(tx: Transaction, id: string, today: string, read?: Awaited<ReturnType<typeof readSales>>) {
  const { found, rows } = read ?? (await readSales(tx, today));
  const detail = found.get(id);
  if (!detail) throw new SaleError(rows.sales.some((s) => s.id === id) ? "No se puede mostrar esa venta; no se cambió nada." : "No se encontró esa venta; no se cambió nada.");
  return detail;
}

const list = (database: Database, today: string, keep: (sale: SaleSummary) => boolean = () => true): Promise<SaleList> =>
  database.db.transaction(async (tx) => {
    const { found, unreadable } = await readSales(tx, today);
    return { sales: [...found.values()].map((d) => d.sale).filter(keep), unreadable };
  });
export const listSales = (database: Database, today: string) => list(database, today);
export const salesOfPatient = (database: Database, patientId: string, today: string) => list(database, today, (s) => s.patientId === patientId);
export const overdueSales = (database: Database, today: string) => list(database, today, (s) => s.overdue > 0);

/** Which sale each id is, for whoever only has the id. */
export const saleSubjects = (database: Database) =>
  database.db.transaction(async (tx) => [...(await readSales(tx, "")).found.values()].map(({ sale: { id, folio, patientId }, returns, voided }) =>
    ({ id, folio, patientId: patientId ?? undefined, returnIds: [...returns, ...voided].map((r) => r.id) })));

export function readSale(database: Database, id: string, today: string): Promise<SaleDetail> {
  return database.db.transaction(async (tx) => {
    const read = await readSales(tx, today);
    const detail = await openSale(tx, id, today, read);
    const all = [...read.found.values()];
    return { ...detail, warranties: all.map((d) => d.sale).filter((s) => s.warrantyOf === id) };
  });
}

/** The sale, its progress and the first payment, all or none. The first payment takes the id of the sale. */
export function createSale(database: Database, draft: SaleDraft, today: string): Promise<SaleDetail["sale"]> {
  return database.db.transaction(async (tx) => {
    const typed = saleSchema(today).parse(draft);
    const { id, patientId, discount, note, warrantyOf, payment } = typed;
    const rows = await readRows(tx);
    const stored = rows.sales.find((s) => s.id === id);
    const before = stored && parseSale(stored.data);
    if (stored && !before) throw new SaleError(REPEATED);
    const date = typed.date || stored?.date || today;
    const progress = progressData({ ...typed.progress, duePaid: typed.progress.dueDates.length ? (payment?.cents ?? 0) : 0, cancelled: null });

    // Before looking at the products: the first save already took the stock, and they may have changed since.
    const stock = stored ? undefined : (await readStock(tx)).products;
    const lines = typed.lines.map((line, i) => {
      if (line.productId === null) return lineOf(line, undefined, warrantyOf !== null);
      if (before) {
        const old = before.lines[i];
        const same = old?.productId === line.productId ? { description: old.description, price: old.unitPrice, cost: old.unitCost } : undefined;
        if (!same) throw new SaleError(REPEATED);
        return lineOf(line, same, warrantyOf !== null);
      }
      const product = stock!.find((p) => p.id === line.productId);
      if (!product?.active) throw new SaleError("Uno de los productos ya no está disponible; no se guardó nada.");
      return lineOf(line, product, warrantyOf !== null);
    });
    const agreed = { lines, discount, note, warrantyOf };
    const data = saleData(agreed);

    if (stored) {
      const first = await readPayment(tx, id);
      const samePayment = payment ? first?.saleId === id && first.cents === payment.cents && first.method === payment.method : !first;
      if (stored.data !== data || stored.patientId !== patientId || stored.date !== date || !samePayment
        || rows.progress.find((p) => p.id === id)?.data !== progress) throw new SaleError(REPEATED);
      return (await openSale(tx, id, today)).sale;
    }

    const total = checkTotal(agreed);
    if (patientId !== null && !(await hasPatient(tx, patientId))) throw new SaleError("No se encontró a ese paciente; no se guardó nada.");
    if (warrantyOf !== null && !rows.sales.some((s) => s.id === warrantyOf)) throw new SaleError("No se encontró la venta de esa garantía; no se guardó nada.");
    for (const [productId, quantity] of quantities(lines)) {
      const there = stock!.find((p) => p.id === productId)!.stock;
      if (quantity > there) throw new NotEnoughSaleStockError(productId, there);
    }
    if (payment && payment.cents > total) throw new SaleError("El pago es mayor que el total; no se guardó nada.");
    checkDueDates(typed.progress.dueDates, total - (payment?.cents ?? 0));

    await insertSale(tx, { id, patientId, date, data });
    await progresses.insert(tx, { id, data: progress });
    if (payment) {
      const fee = feeOf(payment.cents, parseFees(await readStoredFees(tx))[payment.method]);
      await insertPayment(tx, { id, patientId, saleId: id, cents: payment.cents, date, method: payment.method, fee });
    }
    return (await openSale(tx, id, today)).sale;
  });
}

/**
 * `opened` is the progress as the form showed it. The due dates are only checked, and counted from what is paid
 * now, when they change.
 */
export function updateProgress(database: Database, saleId: string, opened: Progress, draft: Required<ProgressDraft>, today: string,
  /** The person says the same due dates are over what is owed now: a voided charge leaves them counting it. */
  confirmDues = false): Promise<Progress> {
  return database.db.transaction(async (tx) => {
    const { found, replace } = await progresses.open(tx, saleId, opened);
    if (found.cancelled) throw new SaleError(CANCELLED);
    const typed = progressSchema.parse(draft);
    let { duePaid } = found;
    if (confirmDues || JSON.stringify(typed.dueDates) !== JSON.stringify(found.dueDates)) {
      const { sale } = await openSale(tx, saleId, today);
      checkDueDates(typed.dueDates, sale.owed);
      duePaid = typed.dueDates.length ? sale.paid : 0;
    }
    const next: Progress = { ...typed, duePaid, cancelled: null };
    await replace(next);
    return next;
  });
}

/** Final. What was paid is left to refund. Cancelling again the same way writes nothing. */
export function cancelSale(database: Database, saleId: string, opened: Progress, draft: CancelDraft, today: string): Promise<Progress> {
  return database.db.transaction(async (tx) => {
    const { restock, date } = cancelSchema(today).parse(draft);
    const { sale } = await openSale(tx, saleId, today);
    const done = sale.progress.cancelled;
    if (done) {
      if (JSON.stringify(done.restock) !== JSON.stringify(restock) || (date && date !== done.date)) throw new SaleError(CANCELLED);
      return sale.progress;
    }
    const sold = quantities(sale.lines);
    if (restock.some((p) => !sold.has(p))) throw new SaleError("Ese producto no está en la venta; no se cambió nada.");
    const { found, replace } = await progresses.open(tx, saleId, opened);
    const next: Progress = { ...found, cancelled: { date: date || today, restock } };
    await replace(next);
    return next;
  });
}

/** A charge or a refund; `sign` tells which. */
function pay(database: Database, draft: RefundDraft, today: string, sign: 1 | -1): Promise<Payment> {
  return database.db.transaction(async (tx) => {
    const { id, saleId, cents, method, date, feeReturned } = paymentSchema(today).parse(draft);
    if (sign > 0 && feeReturned) throw new SaleError("Un cobro no devuelve comisión; no se guardó nada.");
    const stored = await readPayment(tx, id);
    if (stored) {
      if (stored.saleId !== saleId || stored.cents !== sign * cents || stored.method !== method || (date && stored.date !== date)
        || (sign < 0 && stored.fee !== 0 - feeReturned)) throw new SaleError(REPEATED);
      return stored as Payment;
    }
    const { sale, payments } = await openSale(tx, saleId, today);
    if (sign > 0 && sale.progress.cancelled) throw new SaleError(CANCELLED);
    if (cents > (sign > 0 ? sale.owed : sale.toRefund))
      throw new SaleError(sign > 0 ? "El pago es mayor que lo que se debe; no se guardó nada." : "No se puede devolver más de lo que hay a favor; no se guardó nada.");
    if (feeReturned > cents) throw new SaleError("La comisión devuelta es mayor que el reembolso; no se guardó nada.");
    if (sign < 0 && feeReturned > netFee(payments)) throw new SaleError("La comisión devuelta es mayor que la cobrada en esta venta; no se guardó nada.");
    const fee = sign > 0 ? feeOf(cents, parseFees(await readStoredFees(tx))[method]) : 0 - feeReturned;
    const payment: Payment = { id, patientId: sale.patientId, saleId, cents: sign * cents, date: date || today, method, fee };
    await insertPayment(tx, payment);
    return payment;
  });
}
/** Up to what is owed. */
export const addPayment = (database: Database, draft: PaymentDraft, today: string) => pay(database, draft, today, 1);
/** Money back, typed as a positive amount and stored negative: only what there is in favour of the customer. */
export const refund = (database: Database, draft: RefundDraft, today: string) => pay(database, draft, today, -1);

/**
 * For a charge typed wrong. It is not touched: its opposite is added with the same date, so balance, cash and
 * closings are those of a day without it. Voiding it again writes nothing.
 */
export function voidPayment(database: Database, saleId: string, paymentId: string, today: string): Promise<void> {
  return database.db.transaction(async (tx) => {
    const { sale, payments, voidedPayments } = await openSale(tx, saleId, today);
    if (voidedPayments.some((p) => p.id === paymentId)) return;
    const found = payments.find((p) => p.id === paymentId && p.cents > 0);
    if (!found) throw new SaleError("No se encontró ese cobro; no se cambió nada.");
    if (found.cents > sale.paid || found.fee > netFee(payments))
      throw new SaleError("Ya se reembolsó dinero de esta venta; no se puede anular ese pago. No se cambió nada.");
    await insertPayment(tx, voidOf(found));
  });
}

export function addReturn(database: Database, draft: ReturnDraft, today: string): Promise<SaleReturn> {
  return database.db.transaction(async (tx) => {
    const { id, saleId, date, credited, products, reason, seen } = returnSchema(today).parse(draft);
    const stored = await readReturn(tx, id);
    if (stored) {
      if (stored.saleId !== saleId || stored.credited !== credited || stored.products !== returnData(products) || stored.reason !== reason
        || (date && stored.date !== date)) throw new SaleError(REPEATED);
      return { ...stored, products };
    }
    const read = await readSales(tx, today);
    const { sale, returns, repeated, unreadableReturns } = await openSale(tx, saleId, today, read);
    if (sale.progress.cancelled) throw new SaleError(CANCELLED);
    if (unreadableReturns && products.length) throw new SaleError("No se puede leer una devolución anterior de esta venta; no se guardó nada.");
    const sold = quantities(sale.lines);
    const back = quantities(returns.flatMap((r) => r.products));
    if (products.some((p) => p.quantity > (sold.get(p.productId) ?? 0) - (back.get(p.productId) ?? 0)))
      throw new SaleError("Se devuelve más de lo que queda por devolver; no se guardó nada.");
    if (credited > sale.total - sale.returned) throw new SaleError("El abono es mayor que lo que queda de la venta; no se guardó nada.");
    // One like another is only distinct if the form showed that other one: it may have arrived while typing.
    const same = alike(returns, { credited, products });
    if (same.some((r) => repeated.includes(r.id)))
      throw new SaleError("Primero revisa en esta venta la devolución que puede estar repetida; no se guardó nada.");
    const row = { id, saleId, date: date || today, credited, reason };
    await insertReturn(tx, { ...row, products: returnData(products) });
    if (same.length && same.every((r) => seen.includes(r.id))) await markDistinct(tx, [...same.map((r) => r.id), id], read.reviewed);
    return { ...row, products };
  });
}

async function markDistinct(tx: Transaction, ids: string[], reviewed: ReadonlyMap<string, Review>) {
  for (const id of ids) if (!reviewed.has(id)) await saveReview(tx, id, reviewData({ voided: false }));
}

/**
 * Answers about a return that looks repeated: `voided` if it is, and then it stops counting; otherwise it is
 * distinct. The return itself is never touched. Answering again the same way writes nothing.
 */
export function reviewReturn(database: Database, saleId: string, returnId: string, { voided }: Review, today: string): Promise<void> {
  return database.db.transaction(async (tx) => {
    const read = await readSales(tx, today);
    const detail = await openSale(tx, saleId, today, read);
    const done = read.reviewed.get(returnId);
    if (done && done.voided === voided && [...detail.returns, ...detail.voided].some((r) => r.id === returnId)) return;
    if (!detail.repeated.includes(returnId)) throw new SaleError("Esta devolución cambió desde que la viste; no se guardó nada. Revísala otra vez.");
    if (voided) await saveReview(tx, returnId, reviewData({ voided }));
    else await markDistinct(tx, distinctWith(detail.returns, read.reviewed, returnId), read.reviewed);
  });
}

export const readFees = (database: Database): Promise<Fees> => database.db.transaction(async (tx) => parseFees(await readStoredFees(tx)));

/** `opened` is what the form showed. It does not change the fee of what was already charged. */
export function saveFees(database: Database, opened: Fees, fees: Fees): Promise<Fees> {
  return database.db.transaction(async (tx) => {
    const next = feesSchema.parse(fees);
    const stored = JSON.stringify(parseFees(await readStoredFees(tx)));
    if (stored !== JSON.stringify(next)) {
      if (stored !== JSON.stringify(feesSchema.parse(opened))) throw new StaleError("Las comisiones cambiaron desde que las abriste; no se guardó nada.");
      await writeFees(tx, JSON.stringify(next));
    }
    return next;
  });
}
