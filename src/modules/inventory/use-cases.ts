/** Listing, creating and editing products, and moving their stock. Neither is deleted. */
import type { Database, Transaction } from "../../core/database/connection";
import {
  initialStockSchema, isLow, type Movement, type MovementDraft, movementSchema, NotEnoughStockError, type Product, productData, type ProductDraft,
  productSchema, readableMovement, skuKey, sortMovements, stockByProduct,
} from "./domain";
import { insertMovement, products, readMovements, readProductRow, readProducts, readQuantities } from "./repository";

export type StockedProduct = Product & { stock: number; low: boolean };

const stocked = (product: Product, stock: number): StockedProduct => ({ ...product, stock, low: isLow(product, stock) });

export function listProducts(database: Database): Promise<{ products: StockedProduct[]; unreadable: number }> {
  return database.db.transaction(async (tx) => {
    const { values, unreadable } = await readProducts(tx);
    const stock = stockByProduct(await readQuantities(tx));
    return { products: values.map((p) => stocked(p, stock.get(p.id) ?? 0)), unreadable };
  });
}

export function readProduct(database: Database, id: string): Promise<{ product: StockedProduct; movements: Movement[]; unreadable: number }> {
  return database.db.transaction(async (tx) => {
    const row = await readProductRow(tx, id);
    const [product] = row ? products.readable([row]).values : [];
    if (!product) throw new Error(row ? "No se puede mostrar ese producto." : "No se encontró ese producto.");
    const movements = await readMovements(tx, id);
    const readable = movements.filter(readableMovement);
    return { product: stocked(product, stockByProduct(movements).get(id) ?? 0), movements: sortMovements(readable), unreadable: movements.length - readable.length };
  });
}

/** `except` is the product being edited. */
async function refuseRepeatedSku(tx: Transaction, sku: string, except?: string) {
  const key = skuKey(sku);
  if (key && (await readProducts(tx)).values.some((p) => p.id !== except && skuKey(p.sku) === key))
    throw new Error("Ya hay un producto con ese SKU; no se guardó nada.");
}

/** With initial stock, both are saved or neither. */
export function createProduct(database: Database, draft: ProductDraft, today: string, initialStock = 0): Promise<Product> {
  return database.db.transaction(async (tx) => {
    const result = productSchema.parse(draft);
    const quantity = initialStockSchema.parse(initialStock);
    await refuseRepeatedSku(tx, result.sku);
    const id = crypto.randomUUID();
    await products.insert(tx, { id, data: productData(result) });
    if (quantity) await insertMovement(tx, { id: crypto.randomUUID(), productId: id, quantity, kind: "Inicial", date: today, unitCost: result.cost, reason: "" });
    return { id, ...result };
  });
}

/** A SKU repeated by a merge does not stop editing the rest of the product: only a change of SKU is checked. */
export function updateProduct(database: Database, id: string, opened: ProductDraft, draft: ProductDraft): Promise<Product> {
  return database.db.transaction(async (tx) => {
    const { found, replace } = await products.open(tx, id, opened);
    const result = productSchema.parse(draft);
    if (skuKey(result.sku) !== skuKey(found.sku)) await refuseRepeatedSku(tx, result.sku, id);
    await replace(result);
    return { id, ...result };
  });
}

/**
 * For an adjustment the difference with the stock of this moment is recorded; with none, nothing is written
 * and it returns null. An exit larger than the stock needs `allowNegative`, or it fails with NotEnoughStockError.
 */
export function recordMovement(database: Database, draft: MovementDraft, today: string, allowNegative = false): Promise<Movement | null> {
  return database.db.transaction(async (tx) => {
    const { productId, kind, quantity, date, unitCost, reason } = movementSchema(today).parse(draft);
    if (!(await readProductRow(tx, productId))) throw new Error("No se encontró ese producto; no se guardó nada.");
    const stock = stockByProduct(await readMovements(tx, productId)).get(productId) ?? 0;
    if (kind === "Salida" && quantity > stock && !allowNegative) throw new NotEnoughStockError(stock);
    const change = kind === "Ajuste" ? quantity - stock : kind === "Salida" ? -quantity : quantity;
    if (!change) return null;
    const movement: Movement = { id: crypto.randomUUID(), productId, quantity: change, kind, date: date || today, unitCost: kind === "Entrada" ? unitCost : null, reason };
    await insertMovement(tx, movement);
    return movement;
  });
}
