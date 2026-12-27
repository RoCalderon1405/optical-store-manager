/**
 * What the two documents of a sale say. Pure: pdf.ts draws it. What must never go out is decided here, by naming
 * what does go: the note has nothing of the prescription, the laboratory or the costs; the order, no prices,
 * payments or phones of the patient. The note of the sale itself may be private and is in neither.
 */
import { longDate } from "../../common/dates";
import { pesos } from "../../shared/money";
import { showPhone } from "../../shared/validation";
import { distanceText, type ExamDraft, type Eye, measureText } from "../exams/domain";
import { type Balance, type Payment, pendingDues, type Progress, returnable, type SaleData, type SaleReturn, totalOf } from "./domain";

export type Block =
  | { kind: "text"; text: string; size?: number; bold?: boolean; heading?: boolean }
  /** `widths` in points, up to 504. `right` are the columns aligned right; `labels` makes the first one bold. */
  | { kind: "table"; widths: number[]; rows: string[][]; head?: string[]; right?: number[]; labels?: boolean };
type StoreHead = { name: string | null; phone: string | null };
export type PdfContent = { folio: string; cancelled: boolean; store: StoreHead; blocks: Block[] };
type Sold = SaleData & Balance & { date: string; folio: string; progress: Progress };

const heading = (text: string): Block => ({ kind: "text", text, size: 12, bold: true, heading: true });
const title = (text: string): Block => ({ kind: "text", text, size: 18, bold: true });
const pairs = (rows: string[][]): Block => ({ kind: "table", widths: [140, 364], rows, labels: true });
const items = (lines: Sold["lines"]): Block =>
  ({ kind: "table", widths: [50, 454], head: ["Cant.", "Descripción"], rows: lines.map((l) => [String(l.quantity), l.description]) });
const storeHead = ({ name, phone }: StoreHead): StoreHead => ({ name, phone: phone && showPhone(phone) });
const warrantyRows = ({ warrantyOf }: Sold, originalFolio?: string) =>
  (warrantyOf === null ? [] : [["Garantía", originalFolio ? `De la venta ${originalFolio}` : "Sí"]]);

/** The lines without the pieces already returned, taken from the earlier lines first, as their credit is. */
function kept(lines: Sold["lines"], returns: readonly SaleReturn[]) {
  const left = returnable(lines, returns);
  const back = new Map([...left].map(([id, n]) => [id, lines.reduce((sum, l) => sum + (l.productId === id ? l.quantity : 0), 0) - n]));
  return lines.flatMap((line) => {
    if (line.productId === null) return [line];
    const skipped = Math.min(line.quantity, back.get(line.productId)!);
    back.set(line.productId, back.get(line.productId)! - skipped);
    return line.quantity > skipped ? [{ ...line, quantity: line.quantity - skipped }] : [];
  });
}

export function noteContent(
  { sale, payments }: { sale: Sold; payments: Payment[] },
  { store, patientName, originalFolio }: { store: StoreHead; patientName?: string; originalFolio?: string },
): PdfContent {
  const { progress } = sale;
  const cancelled = !!progress.cancelled;
  // A warranty at zero says no amounts.
  const free = sale.warrantyOf !== null && sale.total === 0;
  const blocks: Block[] = [title("Nota de venta")];
  if (progress.cancelled) blocks.push({ kind: "text", text: `CANCELADA el ${longDate(progress.cancelled.date)}`, size: 22, bold: true });
  blocks.push(pairs([
    ["Folio", sale.folio],
    ["Fecha", longDate(sale.date)],
    ...(patientName ? [["Paciente", patientName]] : []),
    ...warrantyRows(sale, originalFolio),
    ...(progress.promisedDate && !cancelled ? [["Fecha prometida", longDate(progress.promisedDate)]] : []),
  ]));
  if (free) blocks.push(items(sale.lines));
  else {
    blocks.push({
      kind: "table", widths: [50, 264, 95, 95], right: [2, 3], head: ["Cant.", "Descripción", "Precio c/u", "Importe"],
      rows: sale.lines.map((l) => [String(l.quantity), l.description, pesos(l.unitPrice), pesos(totalOf({ lines: [l], discount: 0 }))]),
    });
    blocks.push({
      kind: "table", widths: [409, 95], right: [0, 1], labels: true,
      rows: [
        ...(sale.discount ? [["Descuento", `–${pesos(sale.discount)}`]] : []),
        ["Total", pesos(sale.total)],
        ...(sale.returned ? [["Devuelto", pesos(sale.returned)]] : []),
        ["Pagado", pesos(sale.paid)],
        ...(sale.toRefund ? [["A favor", pesos(sale.toRefund)]] : cancelled ? [] : [["Saldo", pesos(sale.owed)]]),
      ],
    });
  }
  // Never the fee: it is the store's.
  if (payments.length) blocks.push(heading("Pagos"), {
    kind: "table", widths: [160, 224, 120], right: [2], head: ["Fecha", "Forma de pago", "Cantidad"],
    rows: payments.map((p) => [longDate(p.date), `${p.cents < 0 ? "Reembolso · " : ""}${p.method || "Sin dato"}`, `${p.cents < 0 ? "–" : ""}${pesos(Math.abs(p.cents))}`]),
  });
  const due = cancelled ? [] : pendingDues(progress, sale);
  if (due.length) blocks.push(heading("Pagos pendientes"), {
    kind: "table", widths: [160, 120], right: [1], head: ["Fecha", "Cantidad"], rows: due.map((d) => [longDate(d.date), pesos(d.cents)]),
  });
  blocks.push({ kind: "text", text: " " }, { kind: "text", text: "No es un comprobante fiscal." });
  return { folio: sale.folio, cancelled, store: storeHead(store), blocks };
}

const EYE: (keyof Eye)[] = ["sphere", "cylinder", "axis", "addition"];

/** `exam` is the one the person chose; none is "Sin receta". */
export function orderContent(
  { sale, returns }: { sale: Sold; returns: readonly SaleReturn[] },
  { store, patientName, originalFolio, exam }: { store: StoreHead; patientName?: string; originalFolio?: string; exam?: ExamDraft },
): PdfContent {
  const { progress } = sale;
  if (progress.cancelled) throw new Error("A cancelled sale has no laboratory order");
  const or = (value: string) => value || "—";
  const lines = kept(sale.lines, returns);
  const blocks: Block[] = [
    title("Orden de laboratorio"),
    pairs([
      ["Folio", sale.folio],
      ["Fecha", longDate(sale.date)],
      ["Laboratorio", or(progress.laboratory)],
      ["Paciente", or(patientName ?? "")],
      ...warrantyRows(sale, originalFolio),
      ["Fecha prometida", or(progress.promisedDate && longDate(progress.promisedDate))],
    ]),
    heading("Receta"),
  ];
  if (exam) blocks.push(
    { kind: "text", text: `Examen del ${longDate(exam.date)}` },
    {
      kind: "table", widths: [104, 100, 100, 100, 100], labels: true, head: ["Ojo", "Esfera", "Cilindro", "Eje", "Adición"],
      rows: ([["OD (derecho)", exam.right], ["OI (izquierdo)", exam.left]] as const).map(([name, eye]) => [name, ...EYE.map((key) => or(measureText(eye, key)))]),
    },
    { kind: "text", text: `Distancia pupilar: ${or(distanceText(exam.pupillaryDistance))}`, bold: true },
  );
  else blocks.push({ kind: "text", text: "Sin receta", bold: true });
  blocks.push(
    heading("Armazón y artículos"),
    lines.length ? items(lines) : { kind: "text", text: "—" },
    pairs([["Mica", or(progress.lens)], ["Tratamientos", or(progress.treatments)], ["Nota del pedido", or(progress.note)]]),
  );
  return { folio: sale.folio, cancelled: false, store: storeHead(store), blocks };
}
