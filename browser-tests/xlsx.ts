/** Builds a small .xlsx in code: a ZIP with the XML parts that are read. Fictional data only. */
import { deflateRawSync } from "node:zlib";

export type Part = { text: string; stored?: boolean; raw?: Buffer; flags?: number };

export function zip(parts: Record<string, string | Part>) {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, value] of Object.entries(parts)) {
    const { text, stored, raw, flags = 0 } = typeof value === "string" ? ({ text: value } as Part) : value;
    const data = raw ?? (stored ? Buffer.from(text) : deflateRawSync(Buffer.from(text)));
    const path = Buffer.from(name);
    // The reader does not check the CRC, so it is left at 0.
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(path.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(path.length, 28);
    central.writeUInt32LE(offset, 42);
    files.push(local, path, data);
    directory.push(central, path);
    offset += 30 + path.length + data.length;
  }
  const size = directory.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, ...directory, end]);
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** A string is a shared string, a number a number; `{ xml }` is what goes inside `<c>`, with its attributes. */
export type Value = string | number | null | { xml: string; attributes?: string };

export const HEADERS = ["SKU", "Categoría", "Descripción", "Modelo / color", "Costo unitario", "Precio venta", "Stock inicial", "Entradas", "Salidas por venta", "Salidas extraordinarias", "Ajustes netos", "Stock actual", "Valor inventario", "Alerta"];

/** Parts of a workbook whose "Inventario" sheet is the second of three; the others are broken on purpose. */
export function workbook(rows: Value[][], { sheet = "Inventario", target = "worksheets/sheet2.xml", merged = true } = {}) {
  const shared: string[] = [];
  const reference = (column: number, row: number) => String.fromCharCode(65 + column) + row;
  const data = rows.map((values, r) => {
    const cells = values.map((v, c) => {
      if (v === null) return "";
      const at = `r="${reference(c, r + 1)}"`;
      if (typeof v === "number") return `<c ${at}><v>${v}</v></c>`;
      if (typeof v === "object") return `<c ${at} ${v.attributes ?? ""}>${v.xml}</c>`;
      return `<c ${at} t="s"><v>${shared.push(v) - 1}</v></c>`;
    });
    return `<row r="${r + 1}">${cells.join("")}</row>`;
  });
  return {
    "xl/workbook.xml": `<workbook ${MAIN}><sheets><sheet name="Ventas" sheetId="1" r:id="rId1"/><sheet name="${escape(sheet)}" sheetId="2" r:id="rId2"/><sheet name="Gastos" sheetId="3" r:id="rId3"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="${TYPE}/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="${TYPE}/worksheet" Target="${target}"/>
      <Relationship Id="rId3" Type="${TYPE}/worksheet" Target="/xl/worksheets/sheet3.xml"/>
      <Relationship Id="rId4" Type="${TYPE}/sharedStrings" Target="/xl/sharedStrings.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst ${MAIN}>${shared.map((s) => `<si><t xml:space="preserve">${escape(s)}</t></si>`).join("")}</sst>`,
    "xl/worksheets/sheet1.xml": { text: "", raw: Buffer.from("not compressed data") } as Part,
    "xl/worksheets/sheet2.xml": `<worksheet ${MAIN}><sheetData>${data.join("")}</sheetData>${merged ? '<mergeCells><mergeCell ref="A2:N2"/><mergeCell ref="A3:N3"/></mergeCells>' : ""}</worksheet>`,
    "xl/worksheets/sheet3.xml": "<<< broken",
  } as Record<string, string | Part>;
}

/** The sheet as the store has it: headers, an instruction, a title, the data and rows with only formulas. */
export function inventory(data: Value[][], formulas = 3) {
  const formula = (row: number): Value[] => [null, null, null, null, null, null, null, null, null, null, null,
    { xml: `<f>G${row}+H${row}</f><v>0</v>` }, { xml: `<f>E${row}*L${row}</f><v>0</v>` }, { xml: "<f>IF(1,,)</f><v></v>", attributes: 't="str"' }];
  const rows: Value[][] = [HEADERS, ["Escribe aquí tus productos ficticios"], ["INVENTARIO MAESTRO"], ...data];
  for (let i = 0; i < formulas; i++) rows.push(formula(rows.length + 1));
  return rows;
}

export const fictionalFile = (data: Value[][], options?: Parameters<typeof workbook>[1]) => zip(workbook(inventory(data), options));
