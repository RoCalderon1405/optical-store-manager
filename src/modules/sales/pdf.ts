/**
 * A small PDF writer for the two documents of a sale: letter pages, the standard Helvetica of every viewer and an
 * optional logo. No library: it needs no eval, font files or network. It only draws; what is said is in documents.ts.
 */
import type { PdfContent } from "./documents";

export type Jpeg = { jpeg: Uint8Array; width: number; height: number };

/** Width of each WinAnsi code from 32, in thousandths of the size: Adobe's metrics of Helvetica and Helvetica-Bold. */
const WIDTHS = [
  "278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500",
  "278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556",
].map((list) => list.split(",").map(Number));
/** WinAnsi codes 128 to 159; a NUL, which never arrives, where there is none. */
const HIGH = "€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ";

/** The text with only what the standard fonts can show: anything else, "?". */
export const printable = (text: string) =>
  Array.from(text.normalize("NFC").replace(/\u2212/g, "–").replace(/\s/g, " ").replace(/[\p{Cc}\p{Cf}\p{Mn}]/gu, ""),
    (c) => ((c >= " " && c <= "~") || (c >= "\u00A0" && c <= "ÿ") || HIGH.includes(c) ? c : "?")).join("");

const codeOf = (c: string) => { const high = HIGH.indexOf(c); return high < 0 ? c.charCodeAt(0) : 128 + high; };
const widthOf = (text: string, size: number, bold: boolean) => {
  let sum = 0;
  for (const c of text) sum += WIDTHS[bold ? 1 : 0]![codeOf(c) - 32]!;
  return (sum * size) / 1000;
};

/** In lines that fit; a word longer than a line is cut where it must. */
export function wrap(text: string, width: number, size: number, bold = false) {
  const lines: string[] = [];
  let line = "";
  for (const word of printable(text).split(" ").filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (widthOf(joined, size, bold) <= width) { line = joined; continue; }
    if (line) lines.push(line);
    line = "";
    for (const c of word) {
      if (line && widthOf(line + c, size, bold) > width) { lines.push(line); line = ""; }
      line += c;
    }
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

const PAGE = { width: 612, height: 792, margin: 54, bottom: 60 };
const WIDE = PAGE.width - 2 * PAGE.margin;
const GAP = 10;
const hex = (text: string) => Array.from(text, (c) => codeOf(c).toString(16).padStart(2, "0")).join("");
const at = (n: number) => n.toFixed(2);

/** The drawing commands of each page. */
function layOut({ store, folio, cancelled, blocks }: PdfContent, logo: Jpeg | null) {
  const pages: string[][] = [[]];
  /** Of what is next, from the bottom of the page. */
  let y = PAGE.height - PAGE.margin;
  const put = (command: string) => pages[pages.length - 1]!.push(command);
  const write = (text: string, x: number, baseline: number, size: number, bold: boolean) =>
    put(`BT /F${bold ? 2 : 1} ${size} Tf ${at(x)} ${at(baseline)} Td <${hex(text)}> Tj ET`);
  const rule = () => put(`0.5 w 0.6 G ${PAGE.margin} ${at(y)} m ${PAGE.width - PAGE.margin} ${at(y)} l S 0 G`);
  /** A new page if `height` does not fit in this one. */
  const need = (height: number) => {
    if (y - height >= PAGE.bottom) return false;
    pages.push([]);
    y = PAGE.height - PAGE.margin;
    return true;
  };
  const paragraph = (text: string, size = 10, bold = false) => {
    for (const line of wrap(text, WIDE, size, bold)) {
      need(size * 1.4);
      y -= size * 1.4;
      write(line, PAGE.margin, y + size * 0.3, size, bold);
    }
  };

  if (logo) {
    const scale = Math.min(160 / logo.width, 60 / logo.height);
    const [width, height] = [logo.width * scale, logo.height * scale];
    y -= height;
    put(`q ${at(width)} 0 0 ${at(height)} ${PAGE.margin} ${at(y)} cm /Im Do Q`);
    y -= GAP / 2;
  }
  if (store.name) paragraph(store.name, 16, true);
  if (store.phone) paragraph(`Tel. ${store.phone}`);
  y -= GAP;

  for (const block of blocks) {
    if (block.kind === "text") {
      if (block.heading) { y -= GAP; need(60); }
      paragraph(block.text, block.size, block.bold);
      if (block.heading) rule();
      continue;
    }
    const { widths, rows, head, right = [], labels } = block;
    const size = 10, height = 14;
    const cellsOf = (row: string[], bold: boolean) => row.map((cell, i) => {
      const strong = bold || (!!labels && i === 0);
      return { lines: wrap(cell, widths[i]! - 8, size, strong), bold: strong };
    });
    const header = head && cellsOf(head, true);
    const draw = (cells: ReturnType<typeof cellsOf>, line: number) => {
      y -= height;
      let x = PAGE.margin;
      cells.forEach(({ lines, bold }, i) => {
        const text = lines[line];
        if (text) write(text, right.includes(i) ? x + widths[i]! - widthOf(text, size, bold) : x, y + 4, size, bold);
        x += widths[i]!;
      });
    };
    const drawHeader = () => {
      if (!header) return;
      for (let i = 0; i < Math.max(...header.map((c) => c.lines.length)); i++) draw(header, i);
      rule();
    };
    need(height * 3);
    drawHeader();
    for (const row of rows) {
      const cells = cellsOf(row, false);
      const count = Math.max(...cells.map((c) => c.lines.length));
      // A short row stays whole; a very long one goes on in the next page.
      if (need(height * Math.min(count, 5))) drawHeader();
      for (let i = 0; i < count; i++) {
        if (need(height)) drawHeader();
        draw(cells, i);
      }
    }
    y -= GAP;
  }

  pages.forEach((commands, i) => {
    const foot = `${cancelled ? "CANCELADA · " : ""}Folio ${folio} · Página ${i + 1} de ${pages.length}`;
    commands.push(`BT /F1 8 Tf ${at(PAGE.width - PAGE.margin - widthOf(foot, 8, false))} 36 Td <${hex(foot)}> Tj ET`);
  });
  return pages.map((commands) => commands.join("\n"));
}

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

export function drawPdf(content: PdfContent, logo: Jpeg | null = null): Uint8Array<ArrayBuffer> {
  const pages = layOut(content, logo);
  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  /** Object 1 is the first. Each page is two: itself and its commands. */
  const objects: (string | Uint8Array)[][] = [["<< /Type /Catalog /Pages 2 0 R >>"], [], [font("Helvetica")], [font("Helvetica-Bold")]];
  if (logo) objects.push([
    `<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.jpeg.length} >>\nstream\n`,
    logo.jpeg, "\nendstream",
  ]);
  const first = objects.length + 1;
  objects[1] = [`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + 2 * i} 0 R`).join(" ")}] >>`];
  const resources = `<< /Font << /F1 3 0 R /F2 4 0 R >>${logo ? " /XObject << /Im 5 0 R >>" : ""} >>`;
  pages.forEach((commands, i) => objects.push(
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources ${resources} /Contents ${first + 2 * i + 1} 0 R >>`],
    [`<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`],
  ));

  const parts: Uint8Array[] = [];
  let length = 0;
  const add = (part: string | Uint8Array) => {
    const data = typeof part === "string" ? bytes(part) : part;
    parts.push(data);
    length += data.length;
  };
  // The second line, of high bytes, tells tools that the file is binary.
  add("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const offsets = objects.map((object, i) => {
    const offset = length;
    add(`${i + 1} 0 obj\n`);
    object.forEach(add);
    add("\nendobj\n");
    return offset;
  });
  const xref = length;
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const file = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { file.set(part, offset); offset += part.length; }
  return file;
}
