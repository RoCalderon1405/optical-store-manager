/** Inventory: what is valid to store, how stock is computed and products searched. No database, network or clock. */
import { z } from "zod";
import { collapse, plain } from "../../shared/validation";

/** Money in whole cents. `cost` or `price` null is unknown, which is not zero; `minimum` 0 is no alert. '' means absent. */
export type ProductDraft = {
  sku: string;
  category: string;
  description: string;
  model: string;
  cost: number | null;
  price: number | null;
  minimum: number;
  active: boolean;
};
export type Product = ProductDraft & { id: string };

export const KINDS = ["Inicial", "Entrada", "Salida", "Ajuste"] as const;
export type Kind = (typeof KINDS)[number];
export type Movement = { id: string; productId: string; quantity: number; kind: Kind; date: string; unitCost: number | null; reason: string };
/** What the person records. `quantity` is what goes in or out, or, for an adjustment, what was counted. */
export type MovementDraft = {
  productId: string;
  kind: Exclude<Kind, "Inicial">;
  quantity: number;
  /** '' or absent: today. */
  date?: string;
  /** Only of an entry. */
  unitCost?: number | null;
  reason?: string;
};

/** A larger exit than what there is; the screen asks, and confirms by recording it again. */
export class NotEnoughStockError extends Error {
  readonly code = "not-enough-stock";
  readonly stock: number;
  constructor(stock: number) {
    super("La salida es mayor que la existencia.");
    this.name = "NotEnoughStockError";
    this.stock = stock;
  }
}

export class RepeatedSkuError extends Error {
  readonly code = "repeated-sku";
  constructor() {
    super("Ya hay un producto con ese SKU; no se guardó nada.");
    this.name = "RepeatedSkuError";
  }
}

/** The stored text. The keys are listed so that equal products always give equal text: it is what gets compared and merged. */
export function productData({ sku, category, description, model, cost, price, minimum, active }: ProductDraft) {
  return JSON.stringify({ sku, category, description, model, cost, price, minimum, active });
}

const cents = z.int().min(0);
const stored = z.object({
  sku: z.string(), category: z.string(), description: z.string(), model: z.string(),
  cost: cents.nullable(), price: cents.nullable(), minimum: z.int().min(0), active: z.boolean(),
});

/** For showing a stored text that may be damaged: nothing if it cannot be read as a product. */
export function parseProduct(data: string): ProductDraft | undefined {
  try { return stored.safeParse(JSON.parse(data)).data; } catch { return undefined; }
}

const text = (max: number) => z.string().transform(collapse).pipe(z.string().max(max, `Usa ${max} caracteres como máximo`));
const money = z.int("Escribe una cantidad válida").min(0, "No puede ser negativo");
const MOST = 1_000_000;
const units = z.int("Escribe un número entero").max(MOST, "Revisa la cantidad");

export const productSchema = z.object({
  sku: text(60),
  category: text(60),
  description: z.string().transform(collapse).pipe(z.string().min(1, "Escribe la descripción").max(200, "Usa 200 caracteres como máximo")),
  model: text(60),
  cost: money.nullable(),
  price: money.nullable(),
  minimum: units.min(0, "No puede ser negativo"),
  active: z.boolean(),
});

/** 0 is no initial stock. */
export const initialStockSchema = units.min(0, "No puede ser negativo");

const isDate = (date: string) => z.iso.date().safeParse(date).success;

export function movementSchema(today: string) {
  return z
    .object({
      productId: z.string(),
      kind: z.enum(["Entrada", "Salida", "Ajuste"], "Elige el tipo de movimiento"),
      quantity: units,
      date: z.string().default(""),
      unitCost: money.nullable().default(null),
      reason: z.string().transform(collapse).pipe(z.string().max(200, "Usa 200 caracteres como máximo")).default(""),
    })
    .superRefine(({ kind, quantity, date, reason }, context) => {
      const fail = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
      if (kind === "Ajuste" ? quantity < 0 : quantity < 1)
        fail("quantity", kind === "Ajuste" ? "Lo contado no puede ser negativo" : "La cantidad debe ser mayor que cero");
      if (date && (!isDate(date) || date < "1900-01-01")) fail("date", "Fecha no válida");
      else if (date > today) fail("date", "La fecha no puede ser futura");
      if (kind !== "Entrada" && !reason) fail("reason", "Escribe el motivo");
    });
}

/** A movement from another device may carry a date that cannot be shown. It still counts for the stock. */
export const readableMovement = (movement: Movement) => isDate(movement.date);

/** Newest first; movements of the same day stay in the order they come in. */
export const sortMovements = (list: Movement[]) => [...list].sort((a, b) => b.date.localeCompare(a.date));

/**
 * Stock of each product: the sum of what came in (positive) and went out (negative). It may be negative.
 * Whatever else changes it, such as sales, is added to the list.
 */
export function stockByProduct(changes: readonly { productId: string; quantity: number }[]) {
  const stock = new Map<string, number>();
  for (const { productId, quantity } of changes) stock.set(productId, (stock.get(productId) ?? 0) + quantity);
  return stock;
}

export const isLow = ({ active, minimum }: ProductDraft, stock: number) => active && minimum > 0 && stock <= minimum;

export type ProductFilter = "low" | "off";
/** The address of the list with each filter on. */
export const PRODUCT_LISTS = { low: "#inventario/bajos", off: "#inventario/desactivados" } as const satisfies Record<ProductFilter, string>;

/** Every typed word has to be in the SKU, category, description or model, in any order. */
export function searchProducts<T extends ProductDraft>(typed: string, list: T[]): T[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  return list
    .filter((p) => {
      const all = plain([p.sku, p.category, p.description, p.model].join("\n"));
      return words.every((w) => all.includes(w));
    })
    .sort((a, b) => a.description.localeCompare(b.description, "es"));
}

/** How two SKUs are compared. */
export const skuKey = (sku: string) => collapse(sku).toLowerCase();

/** The products that share a SKU, group by group: two devices can each create one. */
export function repeatedSkus<T extends ProductDraft>(list: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const p of list) if (skuKey(p.sku)) groups.set(skuKey(p.sku), [...(groups.get(skuKey(p.sku)) ?? []), p]);
  return [...groups.values()].filter((g) => g.length > 1);
}
