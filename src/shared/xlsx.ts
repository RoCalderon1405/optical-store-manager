/**
 * Reads one sheet of an .xlsx without a library: ZIP, `DecompressionStream` and `DOMParser`.
 * Only that sheet and what is needed to find it are opened. Errors never carry cell contents.
 */
import { collapse, plain } from "./validation";

export type Cell = { type: "number" | "text" | "boolean" | "error"; value: string };
/** Only rows with something in them; `cells` by column, 0 is A. */
export type SheetRow = { number: number; cells: Map<number, Cell> };

export class XlsxError extends Error {
  readonly code: "not-xlsx" | "damaged" | "no-sheet" | "missing-columns" | "too-large";
  constructor(code: XlsxError["code"], message: string) {
    super(message);
    this.name = "XlsxError";
    this.code = code;
  }
}

const notXlsx = () => new XlsxError("not-xlsx", "El archivo no es un Excel .xlsx que se pueda leer. Si es .xls o tiene contraseña, guárdalo como .xlsx sin contraseña.");
const damaged = () => new XlsxError("damaged", "El archivo de Excel está dañado o incompleto. Ábrelo en Excel, guárdalo de nuevo y vuelve a intentar.");
const tooLarge = () => new XlsxError("too-large", "El archivo de Excel es demasiado grande para leerlo aquí.");

const MAX_FILE = 10 * 1024 * 1024;
/** Of each part once inflated. */
const MAX_PART = 30 * 1024 * 1024;
const MAX_ROWS = 5000;

type Entry = { method: number; flags: number; size: number; offset: number };

/** The central directory: what each file inside is and where. */
function directory(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 65558 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw damaged();
  const entries = new Map<string, Entry>();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw damaged();
    const name = view.getUint16(at + 28, true);
    entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), {
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      offset: view.getUint32(at + 42, true),
    });
    at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

async function inflate(bytes: Uint8Array, { method, flags, size, offset }: Entry) {
  if (flags & 1) throw notXlsx();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(offset, true) !== 0x04034b50) throw damaged();
  const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
  if (start + size > bytes.length) throw damaged();
  const data = bytes.slice(start, start + size);
  if (method === 0) return new TextDecoder().decode(data);
  if (method !== 8) throw damaged();
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder();
  let text = "";
  // Counted while inflating: the size the file declares is not to be trusted.
  for (let total = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    total += value.length;
    if (total > MAX_PART) {
      await reader.cancel();
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
}

const all = (parent: Document | Element, name: string) => [...parent.getElementsByTagNameNS("*", name)];
const children = (parent: Element, name: string) => [...parent.children].filter((c) => c.localName === name);
/** Excel writes some characters as `_x000D_`. */
const unescape = (text: string) => text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
/** Of a shared or inline string: its own text or its formatted runs, not the phonetic guide. */
const richText = (item: Element) =>
  unescape([...item.children].map((c) => (c.localName === "t" ? c.textContent : c.localName === "r" ? children(c, "t").map((t) => t.textContent).join("") : "")).join(""));

function cellOf(c: Element, shared: Element[]): Cell | undefined {
  const type = c.getAttribute("t");
  const v = children(c, "v")[0]?.textContent ?? undefined;
  let value = v;
  if (type === "inlineStr") {
    const inline = children(c, "is")[0];
    value = inline && richText(inline);
  } else if (type === "s" && v !== undefined) {
    const item = shared[Number(v)];
    if (!item) throw damaged();
    value = richText(item);
  }
  // A formula without a stored result is an empty cell.
  if (value === undefined || !value.trim()) return undefined;
  return { type: type === "b" ? "boolean" : type === "e" ? "error" : !type || type === "n" ? "number" : "text", value };
}

const column = (reference: string) => [...reference.replace(/[^A-Z]/g, "")].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** `wanted` is compared without spaces at the ends, case or accents. */
export async function readSheet(bytes: Uint8Array, wanted: string): Promise<SheetRow[]> {
  if (bytes.length > MAX_FILE) throw tooLarge();
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw notXlsx();
  const key = (name: string) => collapse(plain(name));
  try {
    const entries = directory(bytes);
    const xml = async (path: string) => {
      const entry = entries.get(path);
      if (!entry) throw damaged();
      const text = await inflate(bytes, entry);
      // Excel writes no DOCTYPE; refusing it leaves no entity to expand.
      if (text.includes("<!DOCTYPE")) throw damaged();
      const document = new DOMParser().parseFromString(text, "application/xml");
      if (all(document, "parsererror").length) throw damaged();
      return document;
    };
    if (!entries.has("xl/workbook.xml")) throw notXlsx();
    const sheet = all(await xml("xl/workbook.xml"), "sheet").find((s) => key(s.getAttribute("name") ?? "") === key(wanted));
    if (!sheet) throw new XlsxError("no-sheet", `El archivo no tiene una hoja llamada «${wanted}».`);
    const id = [...sheet.attributes].find((a) => a.localName === "id" && a.prefix)?.value;
    const relations = all(await xml("xl/_rels/workbook.xml.rels"), "Relationship");
    // Targets are relative to `xl/` or start at the root.
    const pathOf = (relation: Element) => new URL(relation.getAttribute("Target") ?? "", "file:///xl/").pathname.slice(1);
    const target = relations.find((r) => r.getAttribute("Id") === id);
    if (!target) throw damaged();
    const strings = relations.find((r) => r.getAttribute("Type")?.endsWith("/sharedStrings"));
    const shared = strings ? all(await xml(pathOf(strings)), "si") : [];

    const rows: SheetRow[] = [];
    let number = 0;
    for (const row of all(await xml(pathOf(target)), "row")) {
      number = Number(row.getAttribute("r")) || number + 1;
      const cells = new Map<number, Cell>();
      let at = -1;
      for (const c of children(row, "c")) {
        const reference = c.getAttribute("r");
        at = reference ? column(reference) : at + 1;
        const cell = cellOf(c, shared);
        if (cell) cells.set(at, cell);
      }
      if (cells.size && rows.push({ number, cells }) > MAX_ROWS) throw tooLarge();
    }
    return rows;
  } catch (e) {
    // Whatever else fails while reading (offsets out of range, bad compressed data) is a damaged file.
    throw e instanceof XlsxError ? e : damaged();
  }
}
