/** Importing the store's Excel: what each row of the "Inventario" sheet is and whether it can come in. Pure rules. */
import { parsePesos } from "../../shared/money";
import { collapse, plain } from "../../shared/validation";
import { type Cell, type SheetRow, XlsxError } from "../../shared/xlsx";
import { initialStockSchema, type ProductDraft, productSchema, skuKey } from "./domain";

export const SHEET = "Inventario";

export type Field = "sku" | "category" | "description" | "model" | "cost" | "price" | "stock";
export type Reason =
  | { code: "no-sku" | "no-cost" | "no-price" | "stock-computed" | "repeated" | "exists" | "same-without-sku" | "no-description" }
  | { code: "price-note"; note: string }
  | { code: "stock-mismatch"; stated: number; computed: number }
  | { code: "negative" | "unreadable" | "too-long"; field: Field };

/** A row that is a product. `stock` null: it cannot be known. */
export type ImportRow = {
  row: number;
  state: "ready" | "doubtful";
  importable: boolean;
  draft: ProductDraft;
  stock: number | null;
  reasons: Reason[];
};
export type IgnoredRow = { row: number; state: "ignored"; reason: "note" | "no-product"; note: string };
export type ImportEntry = ImportRow | IgnoredRow;

const BLOCKING: readonly Reason["code"][] = ["repeated", "exists", "no-description", "negative", "unreadable", "too-long"];

/** Nothing to look at but the missing price, which most rows lack: it can be offered together with the ready ones. */
export const onlyLacksPrice = ({ reasons }: ImportRow) => reasons.length === 1 && reasons[0]!.code === "no-price";

const FIELD_NAMES: Record<Field, string> = { sku: "el SKU", category: "la categoría", description: "la descripción", model: "el modelo", cost: "el costo", price: "el precio", stock: "la existencia" };

export function reasonText(reason: Reason | IgnoredRow): string {
  if ("state" in reason)
    return reason.reason === "note" ? `Es solo una nota, sin producto: «${reason.note}»` : `No parece un producto, solo dice: «${reason.note}»`;
  switch (reason.code) {
    case "no-sku": return "Sin SKU";
    case "no-cost": return "Sin costo";
    case "no-price": return "Sin precio";
    case "price-note": return `La columna de precio tiene una nota: «${reason.note}». Se guarda sin precio`;
    case "stock-computed": return "La existencia estaba vacía: se calculó con las entradas y salidas";
    case "stock-mismatch": return `La existencia no cuadra: la hoja dice ${reason.stated} y sus movimientos dan ${reason.computed}. Se usa ${reason.stated}`;
    case "repeated": return "Está repetido en la hoja";
    case "exists": return "Ya está en el inventario: no se cambia";
    case "same-without-sku": return "Ya tienes uno igual sin SKU; si es el mismo, no lo importes";
    case "no-description": return "Sin descripción";
    case "negative": return `No puede ser negativo: ${FIELD_NAMES[reason.field]}`;
    case "unreadable": return `No se pudo leer ${FIELD_NAMES[reason.field]}; corrígelo en Excel`;
    case "too-long": return `Es demasiado largo: ${FIELD_NAMES[reason.field]}`;
  }
}

/** Header text without accents, spaces or signs. */
const HEADERS = {
  sku: "sku", category: "categoria", description: "descripcion", model: "modelocolor", cost: "costounitario", price: "precioventa",
  initial: "stockinicial", entries: "entradas", sales: "salidasporventa", extra: "salidasextraordinarias", adjustments: "ajustesnetos", current: "stockactual",
} as const;
type Column = keyof typeof HEADERS;
/** How each movement column counts towards the stock. */
const SIGNS = [["initial", 1], ["entries", 1], ["sales", -1], ["extra", -1], ["adjustments", 1]] as const;

const headerKey = (cell: Cell) => plain(cell.value).replace(/[^a-z0-9]/g, "");

function findHeader(rows: SheetRow[]) {
  for (const { number, cells } of rows.slice(0, 10)) {
    const columns: Partial<Record<Column, number>> = {};
    for (const [at, cell] of [...cells].sort(([a], [b]) => a - b)) {
      const name = (Object.keys(HEADERS) as Column[]).find((k) => HEADERS[k] === headerKey(cell));
      if (name) columns[name] ??= at;
    }
    if (columns.description !== undefined) {
      if (columns.current === undefined && columns.initial === undefined) break;
      return { number, columns };
    }
  }
  throw new XlsxError("missing-columns", `La hoja «${SHEET}» necesita las columnas «Descripción» y «Stock actual» o «Stock inicial».`);
}

/** Without the noise of binary decimals: Excel keeps 15 significant digits. */
const clean = (value: string) => Number(Number(value).toPrecision(15));
const textOf = (cell: Cell | undefined) => (!cell ? "" : collapse(cell.type === "number" ? String(clean(cell.value)) : cell.value));

type Read = number | null | "negative" | "unreadable";

/** Whole cents. A numeric cell with more than two real decimals is not rounded. */
export function centsOf(cell: Cell | undefined): Read {
  if (!cell) return null;
  if (cell.type === "text") return parsePesos(cell.value.trim().replace(/^\$\s*/, "")) ?? "unreadable";
  if (cell.type !== "number") return "unreadable";
  const amount = clean(cell.value);
  const cents = Math.round(amount * 100);
  if (amount < 0) return "negative";
  return Number.isSafeInteger(cents) && Number((cents / 100).toPrecision(15)) === amount ? cents : "unreadable";
}

/** Whole units, of any sign. */
function unitsOf(cell: Cell | undefined): number | null | "unreadable" {
  if (!cell) return null;
  const whole = cell.type === "number" || (cell.type === "text" && /^\s*-?\d+\s*$/.test(cell.value));
  const value = whole ? clean(cell.value) : NaN;
  return Number.isSafeInteger(value) ? value || 0 : "unreadable";
}

/** What identifies a product without SKU. */
const sameKey = ({ description, model, category }: ProductDraft) => "same:" + [description, model, category].map((t) => collapse(plain(t))).join("\n");
/** What an imported product is recognised by. */
export const identityKey = (p: ProductDraft) => (skuKey(p.sku) ? "sku:" + skuKey(p.sku) : sameKey(p));
/** Everything by which a row can turn out to be one that is already there. */
export const takenKeys = (existing: readonly ProductDraft[]) => new Set(existing.flatMap((p) => [identityKey(p), sameKey(p)]));

/** The report's groups. `ready` comes chosen; `existing` is only kept out by being there already. */
export function groupRows(entries: readonly ImportEntry[]) {
  const groups = { ready: [] as ImportRow[], review: [] as ImportRow[], blocked: [] as ImportRow[], existing: [] as ImportRow[], ignored: [] as IgnoredRow[] };
  for (const entry of entries) {
    if (entry.state === "ignored") groups.ignored.push(entry);
    else if (entry.importable) groups[entry.state === "ready" || onlyLacksPrice(entry) ? "ready" : "review"].push(entry);
    else groups[entry.reasons.every((r) => r.code === "exists" || !BLOCKING.includes(r.code)) ? "existing" : "blocked"].push(entry);
  }
  return groups;
}

export function classify(rows: SheetRow[], existing: readonly ProductDraft[]): ImportEntry[] {
  const header = findHeader(rows);
  const taken = takenKeys(existing);
  // Captured by hand: a row with SKU may be that same product. With another SKU it is a variant.
  const withoutSku = new Set(existing.filter((p) => !skuKey(p.sku)).map(sameKey));
  const entries = rows.filter((r) => r.number > header.number).flatMap(({ number, cells }): ImportEntry[] => {
    const cell = (name: Column) => (header.columns[name] === undefined ? undefined : cells.get(header.columns[name]));
    const [sku, category, description, model] = (["sku", "category", "description", "model"] as const).map((n) => textOf(cell(n))) as [string, string, string, string];
    const price = cell("price");
    const note = price?.type === "text" && centsOf(price) === "unreadable" ? collapse(price.value) : "";

    const noStock = [...SIGNS.map(([name]) => name), "current" as const].every((name) => [null, 0].includes(unitsOf(cell(name)) as number | null));
    // A zero is what a formula leaves in an empty row.
    if (!category && !description && !model && [null, 0].includes(centsOf(cell("cost")) as number | null) && noStock) {
      if (note) return [{ row: number, state: "ignored", reason: "note", note }];
      const loose = sku || (centsOf(price) ? textOf(price) : "");
      // The rest are the empty rows that only hold formulas: not even listed.
      return loose ? [{ row: number, state: "ignored", reason: "no-product", note: loose }] : [];
    }

    const reasons: Reason[] = [];
    for (const [field, name] of [["sku", "sku"], ["category", "category"], ["description", "description"], ["model", "model"]] as const) {
      const type = cell(name)?.type;
      if (type === "error" || type === "boolean") reasons.push({ code: "unreadable", field });
    }
    if (!description) reasons.push({ code: "no-description" });
    if (!sku) reasons.push({ code: "no-sku" });

    const amount = (field: "cost" | "price", read: Read) => {
      if (read === "negative" || read === "unreadable") reasons.push({ code: read, field });
      else if (read === null) reasons.push({ code: field === "cost" ? "no-cost" : "no-price" });
      return typeof read === "number" ? read : null;
    };
    const cost = amount("cost", centsOf(cell("cost")));
    if (note) reasons.push({ code: "price-note", note });
    // A zero is what a formula leaves for an empty cell: it would sell for nothing.
    const sold = note ? null : amount("price", centsOf(price) === 0 ? null : centsOf(price));

    const parts = SIGNS.map(([name, sign]) => ({ read: unitsOf(cell(name)), sign }));
    const current = unitsOf(cell("current"));
    const computed = parts.some((p) => p.read === "unreadable") ? "unreadable" : parts.reduce((sum, p) => sum + p.sign * ((p.read as number | null) ?? 0), 0);
    let stock: number | null = null;
    if (current === "unreadable" || (current === null && computed === "unreadable")) reasons.push({ code: "unreadable", field: "stock" });
    else {
      stock = current ?? (computed as number);
      if (current === null && header.columns.current !== undefined) reasons.push({ code: "stock-computed" });
      else if (current !== null && computed === "unreadable") reasons.push({ code: "unreadable", field: "stock" });
      else if (current !== null && computed !== current && parts.some((p) => p.read !== null))
        reasons.push({ code: "stock-mismatch", stated: current, computed: computed as number });
      if (stock < 0) reasons.push({ code: "negative", field: "stock" });
      else if (!initialStockSchema.safeParse(stock).success) reasons.push({ code: "unreadable", field: "stock" });
    }

    const draft: ProductDraft = { sku, category, description, model, cost, price: sold, minimum: 0, active: true };
    for (const issue of productSchema.safeParse(draft).error?.issues ?? []) {
      const field = issue.path[0] as Field;
      if (issue.code === "too_big") reasons.push({ code: "too-long", field });
      else if (!(field === "description" && !description)) reasons.push({ code: "unreadable", field });
    }
    if (taken.has(identityKey(draft))) reasons.push({ code: "exists" });
    else if (skuKey(draft.sku) && withoutSku.has(sameKey(draft))) reasons.push({ code: "same-without-sku" });
    return [{ row: number, state: "ready", importable: true, draft, stock, reasons }];
  });

  const products = entries.filter((e): e is ImportRow => e.state !== "ignored");
  const times = new Map<string, number>();
  for (const { draft } of products) times.set(identityKey(draft), (times.get(identityKey(draft)) ?? 0) + 1);
  for (const entry of products) {
    // Without description nor SKU there is nothing to tell them apart by.
    if ((entry.draft.sku || entry.draft.description) && times.get(identityKey(entry.draft))! > 1) entry.reasons.push({ code: "repeated" });
    entry.importable = !entry.reasons.some((r) => BLOCKING.includes(r.code));
    entry.state = entry.reasons.length ? "doubtful" : "ready";
  }
  return entries;
}
