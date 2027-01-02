/** The only place in the sales that queries the database. */
import { sql } from "drizzle-orm";
import type { Transaction } from "../../core/database/connection";
import { quietWrite } from "../../core/database/errors";
import { payment, returnReview, sale, saleProgress, saleReturn } from "../../core/database/schema";
import { wholeTable } from "../../core/database/wholeTable";
import { parseProgress, type Payment, progressData } from "./domain";

export const progresses = wholeTable(saleProgress, {
  parse: parseProgress,
  serialize: progressData,
  notFound: "No se encontró esa venta; no se cambió nada.",
  stale: "Esta venta cambió desde que la abriste; no se guardó nada.",
  notSaved: "No se pudo guardar la venta; no se cambió nada.",
});

/** A stored answer that cannot be read is written over: otherwise it could never be answered. */
export const saveReview = (tx: Transaction, id: string, data: string) =>
  quietWrite(tx.insert(returnReview).values({ id, data }).onConflictDoUpdate({ target: returnReview.id, set: { data } }), "No se pudo guardar tu respuesta; no se cambió nada.");

// shortcut: every sale is read even to show one; read by id when a store has thousands.
export const readRows = async (tx: Transaction) => ({
  sales: await tx.select().from(sale).orderBy(sql`date desc, rowid desc`),
  progress: await tx.select().from(saleProgress),
  returns: await tx.select().from(saleReturn).orderBy(sql`rowid`),
  reviews: await tx.select().from(returnReview),
  payments: (await tx.select().from(payment).where(sql`sale_id IS NOT NULL`).orderBy(sql`rowid`)) as Payment[],
});

/** Every payment, also those of a sale that cannot be read: the money moved all the same. */
export const readAllPayments = async (tx: Transaction) => (await tx.select().from(payment)) as Omit<Payment, "saleId">[];

export async function readPayment(tx: Transaction, id: string) {
  const [row] = await tx.select().from(payment).where(sql`id = ${id}`);
  return row;
}
export async function readReturn(tx: Transaction, id: string) {
  const [row] = await tx.select().from(saleReturn).where(sql`id = ${id}`);
  return row;
}

export const insertSale = (tx: Transaction, row: typeof sale.$inferInsert) =>
  quietWrite(tx.insert(sale).values(row), "No se pudo guardar la venta; no se cambió nada.");
export const insertPayment = (tx: Transaction, row: Payment) =>
  quietWrite(tx.insert(payment).values(row), "No se pudo guardar el pago; no se cambió nada.");
export const insertReturn = (tx: Transaction, row: typeof saleReturn.$inferInsert) =>
  quietWrite(tx.insert(saleReturn).values(row), "No se pudo guardar la devolución; no se cambió nada.");

export async function readStoredFees(tx: Transaction) {
  const [row] = (await tx.values(sql`SELECT value FROM setting WHERE key = 'payment-fees'`)) as [string][];
  return row?.[0];
}
export const writeFees = (tx: Transaction, value: string) =>
  tx.run(sql`INSERT INTO setting VALUES ('payment-fees', ${value}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
