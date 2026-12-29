/** Sales: what is valid to store, what is owed and what they take from the stock. No database, network or clock. */
import { z } from "zod";
import { UserError } from "../../shared/errors";
import { type Method, METHODS, pesos } from "../../shared/money";
import { cleanPhone, collapse, isDate, parser, plain } from "../../shared/validation";

export { type Method, METHODS };
export const STATUSES = ["Solicitado", "En proceso", "Listo", "Entregado"] as const;

/** Money in whole cents. `productId` null is not from the inventory; `unitCost` null is unknown. */
export type Line = { productId: string | null; description: string; quantity: number; unitPrice: number; unitCost: number | null };
/** What was agreed; never edited. */
export type SaleData = { lines: Line[]; discount: number; note: string; warrantyOf: string | null };
export type Sale = SaleData & { id: string; patientId: string | null; date: string };
export type Due = { date: string; cents: number };
/** What changes. '' means absent. `restock` are the products of a cancelled sale that went back to stock. */
export type Progress = {
  status: (typeof STATUSES)[number];
  laboratory: string;
  laboratoryCost: number | null;
  lens: string;
  treatments: string;
  promisedDate: string;
  dueDates: Due[];
  /** What had been paid, net, when these due dates were set: they are the schedule of what was still owed. */
  duePaid: number;
  note: string;
  cancelled: { date: string; restock: string[] } | null;
};
export type ProgressDraft = Partial<Omit<Progress, "duePaid" | "cancelled">>;
export type ReturnItem = { productId: string; quantity: number };
export type SaleReturn = { id: string; saleId: string; date: string; credited: number; products: ReturnItem[]; reason: string };
/** A negative `cents` is a refund. */
export type Payment = { id: string; patientId: string | null; saleId: string; cents: number; date: string; method: string; fee: number };

const VOID = "void-";
/** What voiding a charge writes. Its id comes from the original's, so two devices voiding it write one row. */
export const voidOf = (p: Payment): Payment => ({ ...p, id: `${VOID}${p.id}`, cents: -p.cents, fee: 0 - p.fee });
/** A voided charge and its opposite count nowhere: `live` is what does, `voided` the charges that were. */
export function splitVoided<T extends { id: string }>(payments: readonly T[]) {
  const gone = new Set(payments.filter((p) => p.id.startsWith(VOID)).map((p) => p.id.slice(VOID.length)));
  return { live: payments.filter((p) => !p.id.startsWith(VOID) && !gone.has(p.id)), voided: payments.filter((p) => gone.has(p.id)) };
}

export type LineDraft = { productId?: string | null; description?: string; quantity: number; unitPrice?: number | null; unitCost?: number | null };
/** `id`s are created when the form opens, so that saving twice does not save two. '' or no `date` is today. */
export type SaleDraft = {
  id: string;
  patientId?: string | null;
  date?: string;
  lines: LineDraft[];
  discount?: number;
  note?: string;
  warrantyOf?: string | null;
  progress?: ProgressDraft;
  payment?: { cents: number; method: Method };
};
export type PaymentDraft = { id: string; saleId: string; cents: number; method: Method; date?: string };
export type RefundDraft = PaymentDraft & { feeReturned?: number };
export type ReturnDraft = { id: string; saleId: string; date?: string; credited: number; products: ReturnItem[]; reason: string; seen?: string[] };
export type CancelDraft = { restock: string[]; date?: string };

export class SaleError extends UserError {
  readonly code = "sale";
}

/* Stored texts. The keys are listed so that equal values always give equal text: it is what gets compared and merged. */

export const saleData = ({ lines, discount, note, warrantyOf }: SaleData) =>
  JSON.stringify({
    lines: lines.map(({ productId, description, quantity, unitPrice, unitCost }) => ({ productId, description, quantity, unitPrice, unitCost })),
    discount, note, warrantyOf,
  });
export const progressData = ({ status, laboratory, laboratoryCost, lens, treatments, promisedDate, dueDates, duePaid, note, cancelled }: Progress) =>
  JSON.stringify({
    status, laboratory, laboratoryCost, lens, treatments, promisedDate,
    dueDates: dueDates.map(({ date, cents }) => ({ date, cents })), duePaid, note,
    cancelled: cancelled && { date: cancelled.date, restock: cancelled.restock },
  });
export const returnData = (products: readonly ReturnItem[]) => JSON.stringify(products.map(({ productId, quantity }) => ({ productId, quantity })));

/** What the person said of a return that looked repeated: it was, so it does not count; or it was not. */
export type Review = { voided: boolean };
export const reviewData = ({ voided }: Review) => JSON.stringify({ voided });

const cents = z.int().min(0);
const count = z.int().min(1);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const linesTotal = (lines: readonly { quantity: number; unitPrice: number }[]) => sum(lines.map((l) => l.quantity * l.unitPrice));
/** Every term is positive or zero, so a safe sum means that no product or partial sum lost cents. */
const fits = (lines: readonly { quantity: number; unitPrice: number }[]) => Number.isSafeInteger(linesTotal(lines));

export const totalOf = ({ lines, discount }: { lines: readonly { quantity: number; unitPrice: number }[]; discount: number }) => linesTotal(lines) - discount;

const storedSale = z
  .object({
    lines: z.array(z.object({ productId: z.string().nullable(), description: z.string(), quantity: count, unitPrice: cents, unitCost: cents.nullable() })),
    discount: cents,
    note: z.string(),
    warrantyOf: z.string().nullable(),
  })
  .refine((s) => fits(s.lines) && totalOf(s) >= 0);
const storedProgress = z.object({
  status: z.enum(STATUSES), laboratory: z.string(), laboratoryCost: cents.nullable(), lens: z.string(), treatments: z.string(),
  promisedDate: z.string(), dueDates: z.array(z.object({ date: z.string(), cents: count })), duePaid: z.int(), note: z.string(),
  cancelled: z.object({ date: z.string(), restock: z.array(z.string()) }).nullable(),
});
const storedReturn = z.array(z.object({ productId: z.string(), quantity: count }));

export const parseSale = parser<SaleData>(storedSale);
export const parseProgress = parser<Progress>(storedProgress);
export const parseReturn = parser<ReturnItem[]>(storedReturn);
/** An unreadable one counts as no review: the return stays counted. */
export const parseReview = parser<Review>(z.object({ voided: z.boolean() }));

export const statusOf = (progress: Progress) => (progress.cancelled ? "Cancelado" : progress.status);

export function quantities(items: readonly { productId: string | null; quantity: number }[]) {
  const by = new Map<string, number>();
  for (const { productId, quantity } of items) if (productId !== null) by.set(productId, (by.get(productId) ?? 0) + quantity);
  return by;
}

type Recorded = { id: string; date: string; credited: number; products: readonly ReturnItem[] };
const sameReturn = ({ credited, products }: Pick<Recorded, "credited" | "products">) =>
  JSON.stringify([credited, products.map((p) => [p.productId, p.quantity]).sort()]);
export const alike = <T extends Recorded>(returns: readonly T[], to: Pick<Recorded, "credited" | "products">) => returns.filter((r) => sameReturn(r) === sameReturn(to));

const earlier = (a: Recorded, b: Recorded) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);

/**
 * Which returns an answer of "they are distinct" covers: the one asked about and, if nothing like it was reviewed
 * yet, the one taken as the original. Others like them are still asked about.
 */
export function distinctWith(live: readonly Recorded[], reviews: ReadonlyMap<string, Review>, id: string) {
  const group = alike(live, live.find((r) => r.id === id)!);
  return group.some((r) => reviews.has(r.id)) ? [id] : [[...group].sort(earlier)[0]!.id, id];
}

/**
 * The returns of one sale, not voided, that may be a second record of another: two devices can each write down the
 * same one. Of those nobody reviewed, the earliest (then the lowest id) is taken as the original, so that every
 * device picks the same one and two never void both; with one already said to be distinct, all of them are asked about.
 */
export function repeatedReturns(live: readonly Recorded[], reviews: ReadonlyMap<string, Review>) {
  return live.filter((r) => {
    if (reviews.has(r.id) || !r.products.length && !r.credited) return false;
    const group = alike(live, r);
    return group.some((o) => reviews.has(o.id)) || group.some((o) => earlier(o, r) < 0);
  }).map((r) => r.id);
}

/**
 * What sales take from the stock: what each one sold, less what its cancellation and returns put back, never more
 * than it sold, so that the same item cancelled on one device and returned on another goes back once.
 * A sale with anything unreadable is counted: what cannot be read is left out.
 */
export function soldStock(rows: {
  sales: readonly { id: string; data: string }[];
  progress: readonly { id: string; data: string }[];
  returns: readonly { id: string; saleId: string; products: string }[];
  reviews: readonly { id: string; data: string }[];
}) {
  const progress = new Map(rows.progress.map((p) => [p.id, parseProgress(p.data)]));
  const returns = new Map<string, (ReturnItem[] | undefined)[]>();
  const voided = new Set(rows.reviews.filter((r) => parseReview(r.data)?.voided).map((r) => r.id));
  for (const r of rows.returns) if (!voided.has(r.id)) returns.set(r.saleId, [...(returns.get(r.saleId) ?? []), parseReturn(r.products)]);
  const changes: { productId: string; quantity: number }[] = [];
  let unreadable = 0;
  for (const { id, data } of rows.sales) {
    const sale = parseSale(data);
    const state = progress.get(id);
    const back = returns.get(id) ?? [];
    if (!sale || !state || back.includes(undefined)) unreadable++;
    if (!sale) continue;
    const returned = quantities(back.flatMap((items) => items ?? []));
    for (const [productId, sold] of quantities(sale.lines)) {
      const restocked = state?.cancelled?.restock.includes(productId) ? sold : 0;
      const net = sold - Math.min(sold, restocked + (returned.get(productId) ?? 0));
      if (net) changes.push({ productId, quantity: -net });
    }
  }
  return { changes, unreadable };
}

/**
 * Of a sale: never both something owed and something to refund. A cancelled sale owes nothing and what was paid,
 * net, is to refund. What returns of two devices credit beyond the total does not count.
 */
export function balanceOf({ total, credited, payments, cancelled }: { total: number; credited: number[]; payments: number[]; cancelled: boolean }) {
  const paid = sum(payments);
  const returned = Math.min(sum(credited), total);
  const balance = cancelled ? -paid : total - returned - paid;
  return { total, returned, paid, owed: cancelled ? 0 : Math.max(0, balance), toRefund: Math.max(0, -balance) };
}
export type Balance = ReturnType<typeof balanceOf>;

/**
 * What the schedule asked for up to yesterday and has not been paid since it was set, never more than what is
 * owed. A due date of today is not overdue.
 */
export function overdueOf({ dueDates, duePaid }: Pick<Progress, "dueDates" | "duePaid">, { owed, paid }: Balance, today: string) {
  const asked = sum(dueDates.filter((d) => d.date < today).map((d) => d.cents));
  // Voiding a charge can leave less paid than when they were set: that is not overdue by itself.
  return Math.min(owed, Math.max(0, asked - Math.max(0, paid - duePaid)));
}

/**
 * What is left of each due date: what was paid since they were set covers the earliest first, and together they
 * never ask for more than is owed.
 */
export function pendingDues({ dueDates, duePaid }: Pick<Progress, "dueDates" | "duePaid">, { owed, paid }: Balance): Due[] {
  let covered = Math.max(0, paid - duePaid);
  let left = owed;
  return dueDates.flatMap(({ date, cents }) => {
    const used = Math.min(covered, cents);
    covered -= used;
    const pending = Math.min(cents - used, left);
    left -= pending;
    return pending > 0 ? [{ date, cents: pending }] : [];
  });
}

/**
 * `AAMMDD-XXXX`, to read aloud; never a key. The four characters are 20 bits of the id, so two sales of one day
 * share a folio about once in a million pairs: with 20 sales a day, about 2 days in 10,000.
 */
export const folio = (date: string, id: string) =>
  `${date.slice(2).replaceAll("-", "")}-${parseInt(id.replaceAll("-", "").slice(0, 5), 16).toString(32).padStart(4, "0").toUpperCase()}`;

/** In basis points (100 is 1 %) of each method. */
export type Fees = Record<Method, number>;
export const NO_FEES: Fees = { "Efectivo": 0, "Tarjeta de débito": 0, "Tarjeta de crédito": 0, "Transferencia": 0 };
const percentage = z.int("Escribe una comisión válida").min(0, "No puede ser negativa").max(10_000, "No puede pasar de 100 %");
/** Cash has no fee. */
export const FEE_METHODS = METHODS.filter((m) => m !== "Efectivo");
export const feesSchema = z.object({ "Efectivo": z.unknown().transform(() => 0), "Tarjeta de débito": percentage, "Tarjeta de crédito": percentage, "Transferencia": percentage });
/** Missing or damaged counts as no fee. */
export function parseFees(data: string | undefined): Fees {
  let json: unknown;
  try { json = JSON.parse(data ?? "{}"); } catch { json = {}; }
  const stored = (json ?? {}) as Record<string, unknown>;
  return { ...NO_FEES, ...Object.fromEntries(FEE_METHODS.map((m) => [m, percentage.safeParse(stored[m]).data ?? 0])) };
}
/** Rounded to the nearest cent, halves up. In BigInt: the product may not fit in a number. */
export const feeOf = (amount: number, basisPoints: number) => Number((BigInt(amount) * BigInt(basisPoints) + 5000n) / 10_000n);
/** The fee a sale still carries: what was charged less what already came back. A refund returns no more. */
export const netFee = (payments: readonly { fee: number }[]) => Math.max(0, payments.reduce((sum, p) => sum + p.fee, 0));

/* What is typed. */

const text = (max: number) => z.string().transform(collapse).pipe(z.string().max(max, `Usa ${max} caracteres como máximo`)).default("");
const id = z.uuid("No se pudo identificar lo que se iba a guardar");
const money = z.int("Escribe una cantidad válida").min(0, "No puede ser negativo");
const amount = z.int("Escribe una cantidad válida").min(1, "La cantidad debe ser mayor que cero");
const units = z.int("Escribe un número entero").min(1, "La cantidad debe ser mayor que cero").max(1_000_000, "Revisa la cantidad");
const method = z.enum(METHODS, "Elige cómo se pagó");
/** '' is today, for whoever saves it. */
const pastDate = (today: string) =>
  z.string().default("")
    .refine((d) => !d || isDate(d), "Fecha no válida")
    .refine((d) => d <= today, "La fecha no puede ser futura");

export const progressSchema = z.object({
  status: z.enum(STATUSES, "Elige el estado").default("Solicitado"),
  laboratory: text(120),
  laboratoryCost: money.nullable().default(null),
  lens: text(200),
  treatments: text(200),
  promisedDate: z.string().default("").refine((d) => !d || isDate(d), "Fecha no válida"),
  dueDates: z
    .array(z.object({ date: z.string().refine(isDate, "Fecha no válida"), cents: amount }))
    .max(100, "Demasiadas fechas de pago")
    .default([])
    .transform((list) => [...list].sort((a, b) => a.date.localeCompare(b.date))),
  note: text(500),
});

/** What was owed when they were set covers them. */
export function checkDueDates(dueDates: readonly Due[], owed: number) {
  if (sum(dueDates.map((d) => d.cents)) > owed) throw new SaleError("Las fechas de pago suman más de lo que se debe; no se guardó nada.");
}

export function saleSchema(today: string) {
  return z.object({
    id,
    patientId: z.string().nullable().default(null),
    date: pastDate(today),
    lines: z
      .array(z.object({
        productId: z.string().nullable().default(null),
        description: text(200),
        quantity: units,
        unitPrice: money.nullable().default(null),
        unitCost: money.nullable().default(null),
      }))
      .min(1, "Agrega al menos un artículo")
      .max(100, "Demasiados artículos"),
    discount: money.default(0),
    note: text(500),
    warrantyOf: z.string().nullable().default(null),
    progress: progressSchema.prefault({}),
    payment: z.object({ cents: amount, method }).optional(),
  });
}

/** A product of the inventory as it is at this moment. */
type Stored = { description: string; price: number | null; cost: number | null };

/**
 * A line as it is stored. Of a product, the description and cost are the stored ones, and its price unless another
 * was typed. A warranty is at zero; only there may a product without price have it.
 */
export function lineOf(typed: z.infer<ReturnType<typeof saleSchema>>["lines"][number], product: Stored | undefined, warranty: boolean): Line {
  const { productId, quantity } = typed;
  if (warranty && typed.unitPrice) throw new SaleError("Una garantía va sin precio; no se guardó nada.");
  const unitPrice = warranty ? 0 : (typed.unitPrice ?? product?.price ?? null);
  if (unitPrice === null || (!warranty && product?.price === null && unitPrice === 0))
    throw new SaleError("Escribe el precio de cada artículo que no lo tiene; no se guardó nada.");
  const description = product ? product.description : typed.description;
  if (!description) throw new SaleError("Escribe la descripción de cada artículo; no se guardó nada.");
  return { productId, description, quantity, unitPrice, unitCost: product ? product.cost : typed.unitCost };
}

/** The total of what is about to be sold, or the reason it cannot be. */
export function checkTotal(sale: SaleData) {
  if (!fits(sale.lines)) throw new SaleError("El total es demasiado grande; no se guardó nada.");
  const total = totalOf(sale);
  if (total < 0) throw new SaleError("El descuento no puede ser mayor que el total; no se guardó nada.");
  return total;
}

export const paymentSchema = (today: string) => z.object({ id, saleId: z.string(), cents: amount, method, date: pastDate(today), feeReturned: money.default(0) });

export const returnSchema = (today: string) =>
  z.object({
    id,
    saleId: z.string(),
    date: pastDate(today),
    credited: money,
    products: z.array(z.object({ productId: z.string(), quantity: units })).max(100)
      .transform((list) => [...quantities(list)].map(([productId, quantity]) => ({ productId, quantity }))),
    /** The returns the form showed. */
    seen: z.array(z.string()).default([]),
    reason: z.string().transform(collapse).pipe(z.string().min(1, "Escribe el motivo").max(200, "Usa 200 caracteres como máximo")),
  }).refine((r) => r.credited > 0 || r.products.length > 0, "Indica qué se devuelve o cuánto se abona");

export const cancelSchema = (today: string) =>
  z.object({ restock: z.array(z.string()).transform((ids) => [...new Set(ids)].sort()), date: pastDate(today) });

/* What the screens say and suggest. */

export type SaleFilter = "owed" | "overdue" | "pending";
/** The address of the list with each filter on. */
export const SALE_LISTS = { owed: "#ventas/con-adeudo", overdue: "#ventas/vencidas", pending: "#ventas/por-entregar" } as const satisfies Record<SaleFilter, string>;
type Listed = { folio: string; patientId: string | null; owed: number; overdue: number; status: ReturnType<typeof statusOf> };

export function inFilter({ owed, overdue, status }: Listed, filter: SaleFilter) {
  if (filter === "owed") return owed > 0;
  if (filter === "overdue") return overdue > 0;
  return status !== "Cancelado" && status !== "Entregado";
}

/** By folio or patient name, every typed word; or by a phone of the patient, if only digits and signs were typed. */
export function searchSales<T extends Listed>(typed: string, list: T[], patients: ReadonlyMap<string, { name: string; phone: string; guardianPhone: string }>): T[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  const digits = /\p{L}/u.test(typed) ? "" : cleanPhone(typed).replace(/\D/g, "");
  return list.filter((sale) => {
    const patient = sale.patientId === null ? undefined : patients.get(sale.patientId);
    const all = plain(`${sale.folio} ${patient?.name ?? ""}`);
    return words.every((w) => all.includes(w)) || (digits !== "" && !!patient && [patient.phone, patient.guardianPhone].some((t) => t.includes(digits)));
  });
}

export function balanceText({ owed, toRefund, status }: Pick<Listed, "owed" | "status"> & { toRefund: number }) {
  if (status === "Cancelado") return toRefund ? `Cancelada · A favor ${pesos(toRefund)}` : "Cancelada";
  if (owed) return `Debe ${pesos(owed)}`;
  return toRefund ? `A favor ${pesos(toRefund)}` : "Pagada";
}

export const nextStatus = (status: Progress["status"]) => STATUSES[STATUSES.indexOf(status) + 1];

/** Of each product, what was sold and has not been returned. */
export function returnable(lines: readonly Line[], returns: readonly { products: readonly ReturnItem[] }[]) {
  const back = quantities(returns.flatMap((r) => r.products));
  return new Map([...quantities(lines)].map(([productId, sold]) => [productId, Math.max(0, sold - (back.get(productId) ?? 0))]));
}

/**
 * What to credit for the chosen pieces, at the prices they were sold at, in the order of the lines and after the
 * ones already returned; never more than what is left of the sale. A suggestion: the discount is not spread.
 */
export function suggestedCredit(lines: readonly Line[], returns: readonly { products: readonly ReturnItem[] }[], picked: readonly ReturnItem[], left: number) {
  const skip = quantities(returns.flatMap((r) => r.products));
  const take = quantities(picked);
  let credit = 0;
  for (const { productId, quantity, unitPrice } of lines) {
    if (productId === null) continue;
    const skipped = Math.min(quantity, skip.get(productId) ?? 0);
    const taken = Math.min(quantity - skipped, take.get(productId) ?? 0);
    skip.set(productId, (skip.get(productId) ?? 0) - skipped);
    take.set(productId, (take.get(productId) ?? 0) - taken);
    credit += taken * unitPrice;
  }
  return Math.max(0, Math.min(credit, left));
}
