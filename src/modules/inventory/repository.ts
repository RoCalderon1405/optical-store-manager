/** The only place in the inventory that queries the database. */
import { eq } from "drizzle-orm";
import type { Transaction } from "../../core/database/connection";
import { quietWrite } from "../../core/database/errors";
import { product, stockMovement } from "../../core/database/schema";
import { wholeTable } from "../../core/database/wholeTable";
import { type Movement, parseProduct, productData } from "./domain";

export const products = wholeTable(product, {
  parse: parseProduct,
  serialize: productData,
  notFound: "No se encontró ese producto; no se cambió nada.",
  stale: "Este producto cambió desde que lo abriste; no se guardó nada. Vuelve a abrirlo y revisa los datos.",
  notSaved: "No se pudo guardar el producto; no se cambió nada.",
});

export const readProducts = async (tx: Transaction) => products.readable(await tx.select().from(product));

export async function readProductRow(tx: Transaction, id: string) {
  const [row] = await tx.select().from(product).where(eq(product.id, id));
  return row;
}

/** What changes the stock, of every product. */
export const readQuantities = (tx: Transaction) =>
  tx.select({ productId: stockMovement.productId, quantity: stockMovement.quantity }).from(stockMovement);

export const readMovements = async (tx: Transaction, productId: string) =>
  (await tx.select().from(stockMovement).where(eq(stockMovement.productId, productId))) as Movement[];

export async function insertMovement(tx: Transaction, row: Movement) {
  await quietWrite(tx.insert(stockMovement).values(row), "No se pudo guardar el movimiento; no se cambió nada.");
}
