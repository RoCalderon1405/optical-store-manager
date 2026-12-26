/** The only place in the closings that queries the database. */
import { eq, sql } from "drizzle-orm";
import type { Transaction } from "../../core/database/connection";
import { quietWrite } from "../../core/database/errors";
import { cashCount, cashMovement } from "../../core/database/schema";
import type { CashCount, CashMovement } from "./domain";

/** Newest first. */
export const readMovementRows = (tx: Transaction) => tx.select().from(cashMovement).orderBy(sql`date desc, rowid desc`);
export const readCountRows = (tx: Transaction) => tx.select().from(cashCount).orderBy(sql`date desc, moment desc, id desc`);

export async function readMovementRow(tx: Transaction, id: string) {
  const [row] = await tx.select().from(cashMovement).where(eq(cashMovement.id, id));
  return row;
}
export async function readCountRow(tx: Transaction, id: string) {
  const [row] = await tx.select().from(cashCount).where(eq(cashCount.id, id));
  return row;
}

export const insertMovement = (tx: Transaction, row: CashMovement) =>
  quietWrite(tx.insert(cashMovement).values(row), "No se pudo guardar el movimiento de caja; no se cambió nada.");
export const insertCount = (tx: Transaction, row: CashCount) =>
  quietWrite(tx.insert(cashCount).values(row), "No se pudo guardar el corte de caja; no se cambió nada.");
