/** Listing, creating, importing and editing products, and moving their stock. Neither is deleted. */
import type { Database, Transaction } from "../../core/database/connection";
import {
  initialStockSchema, isLow, type Movement, type MovementDraft, movementSchema, NotEnoughStockError, type Product, productData, type ProductDraft,
  productSchema, readableMovement, RepeatedSkuError, skuKey, sortMovements, stockByProduct,
} from "./domain";
import { readSheet } from "../../shared/xlsx";
import { soldStock } from "../sales/domain";
import { classify, identityKey, type ImportEntry, type ImportRow, SHEET, takenKeys } from "./import";
import { insertMovement, products, readMovements, readProductRow, readProducts, readQuantities, readSold } from "./repository";

export type StockedProduct = Product & { stock: number; low: boolean };

const stocked = (product: Product, stock: number): StockedProduct => ({ ...product, stock, low: isLow(product, stock) });

/** `unreadableSales` are sales whose effect on the stock cannot be fully known: it may be higher than shown. */
export type Listing = { products: StockedProduct[]; unreadable: number; unreadableSales: number };

/** For whoever needs the stock inside its own transaction. */
export async function readStock(tx: Transaction): Promise<Listing> {
  const { values, unreadable } = await readProducts(tx);
  const sold = soldStock(await readSold(tx));
  const stock = stockByProduct([...(await readQuantities(tx)), ...sold.changes]);
  return { products: values.map((p) => stocked(p, stock.get(p.id) ?? 0)), unreadable, unreadableSales: sold.unreadable };
}

export const listProducts = (database: Database): Promise<Listing> => database.db.transaction(readStock);

/** The stock of one product, from its movements and what was sold of it. */
async function stockOf(tx: Transaction, id: string, movements: readonly Movement[]) {
  return stockByProduct([...movements, ...soldStock(await readSold(tx)).changes]).get(id) ?? 0;
}

export function readProduct(database: Database, id: string): Promise<{ product: StockedProduct; movements: Movement[]; unreadable: number }> {
  return database.db.transaction(async (tx) => {
    const row = await readProductRow(tx, id);
    const [product] = row ? products.readable([row]).values : [];
    if (!product) throw new Error(row ? "No se puede mostrar ese producto." : "No se encontró ese producto.");
    const movements = await readMovements(tx, id);
    const readable = movements.filter(readableMovement);
    return { product: stocked(product, await stockOf(tx, id, movements)), movements: sortMovements(readable), unreadable: movements.length - readable.length };
  });
}

/** `except` is the product being edited. */
async function refuseRepeatedSku(tx: Transaction, sku: string, except?: string) {
  const key = skuKey(sku);
  if (key && (await readProducts(tx)).values.some((p) => p.id !== except && skuKey(p.sku) === key))
    throw new RepeatedSkuError();
}

/** The only way a product is added. Whoever calls it checks first that it is not there already. */
async function addProduct(tx: Transaction, draft: ProductDraft, today: string, initialStock: number): Promise<Product> {
  const result = productSchema.parse(draft);
  const quantity = initialStockSchema.parse(initialStock);
  const id = crypto.randomUUID();
  await products.insert(tx, { id, data: productData(result) });
  if (quantity) await insertMovement(tx, { id: crypto.randomUUID(), productId: id, quantity, kind: "Inicial", date: today, unitCost: result.cost, reason: "" });
  return { id, ...result };
}

/** With initial stock, both are saved or neither. */
export function createProduct(database: Database, draft: ProductDraft, today: string, initialStock = 0): Promise<Product> {
  return database.db.transaction(async (tx) => {
    await refuseRepeatedSku(tx, productSchema.parse(draft).sku);
    return addProduct(tx, draft, today, initialStock);
  });
}

/** The report of an Excel file against what is stored now. It writes nothing. */
export async function readImport(database: Database, file: Uint8Array): Promise<ImportEntry[]> {
  const rows = await readSheet(file, SHEET);
  return classify(rows, (await listProducts(database)).products);
}

/**
 * Adds the chosen rows, all or none, after a local copy. What is there by now (imported before, another tab,
 * a merge) is skipped, never changed.
 */
export function importProducts(database: Database, rows: readonly ImportRow[], today: string): Promise<{ added: number; skipped: number }> {
  return database.withCopy(async (tx, copy) => {
    const taken = takenKeys((await readProducts(tx)).values);
    const fresh: { draft: ProductDraft; stock: number }[] = [];
    for (const { importable, draft, stock } of rows) {
      if (!importable || stock === null) throw new Error("Una de las filas elegidas no se puede importar; no se importó nada.");
      const parsed = productSchema.parse(draft);
      const key = identityKey(parsed);
      if (taken.has(key)) continue;
      taken.add(key);
      fresh.push({ draft: parsed, stock });
    }
    // With nothing to add, the copy of the previous import stays.
    if (fresh.length) await copy();
    for (const { draft, stock } of fresh) await addProduct(tx, draft, today, stock);
    return { added: fresh.length, skipped: rows.length - fresh.length };
  }, "import");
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
    const stock = await stockOf(tx, productId, await readMovements(tx, productId));
    if (kind === "Salida" && quantity > stock && !allowNegative) throw new NotEnoughStockError(stock);
    const change = kind === "Ajuste" ? quantity - stock : kind === "Salida" ? -quantity : quantity;
    if (!change) return null;
    const movement: Movement = { id: crypto.randomUUID(), productId, quantity: change, kind, date: date || today, unitCost: kind === "Entrada" ? unitCost : null, reason };
    await insertMovement(tx, movement);
    return movement;
  });
}
