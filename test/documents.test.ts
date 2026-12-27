import { describe, expect, it } from "vitest";
import type { ExamDraft } from "../src/modules/exams/domain";
import { noteContent, orderContent, type PdfContent } from "../src/modules/sales/documents";
import { balanceOf, type Line, type Payment, pendingDues, type Progress } from "../src/modules/sales/domain";
import { drawPdf, printable, wrap } from "../src/modules/sales/pdf";
import { pesos } from "../src/shared/money";

// Fictional data with values that cannot appear by chance.
const store = { name: "Óptica Ficticia Peña", phone: "4491112233" };
const eye = { sphere: "-2.25", cylinder: "-0.75", axis: "170", addition: "+1.50", acuity: "20/25" };
const exam: ExamDraft = { date: "2026-03-04", right: eye, left: { sphere: "+3.75", cylinder: "", axis: "", addition: "", acuity: "" }, pupillaryDistance: "62.5", notes: "NOTA-EXAMEN" };
const progress: Progress = {
  status: "En proceso", laboratory: "LABORATORIO-X", laboratoryCost: 77711, lens: "MICA-X", treatments: "TRATAMIENTO-X",
  promisedDate: "2026-05-20", dueDates: [{ date: "2026-05-01", cents: 30000 }, { date: "2026-06-01", cents: 40000 }], duePaid: 20000, note: "NOTA-PEDIDO", cancelled: null,
};
const payment = (id: string, cents: number, fee = 0): Payment => ({ id, patientId: "p", saleId: "s", cents, date: "2026-04-02", method: "Tarjeta de crédito", fee });

function sale({ cancelled = false, payments = [20000], discount = 10000, warrantyOf = null as string | null, price = 100000, credited = [] as number[] } = {}) {
  const lines: Line[] = [{ productId: "x", description: "Armazón Ficticio", quantity: 1, unitPrice: price, unitCost: 33311 }];
  const money = balanceOf({ total: price - discount, credited, payments, cancelled });
  return {
    lines, discount, note: "NOTA-PRIVADA", warrantyOf, date: "2026-04-02", folio: "260402-ABCD", ...money,
    progress: { ...progress, cancelled: cancelled ? { date: "2026-04-09", restock: [] } : null },
  };
}
const said = ({ store, blocks }: PdfContent) =>
  [store.name, store.phone, ...blocks.flatMap((b) => (b.kind === "text" ? [b.text] : [...(b.head ?? []), ...b.rows.flat()]))].join("\n");
const note = (s = sale(), extra: { patientName?: string; originalFolio?: string } = { patientName: "Zoé Ficticia" }, payments = [payment("a", 20000, 5555)]) =>
  said(noteContent({ sale: s, payments }, { store, ...extra }));
const PRIVATE = [
  "-2.25", "-0.75", "170", "+1.50", "62.5", "20/25", "+3.75", "NOTA-EXAMEN", "Receta", "333.11", "LABORATORIO-X", "Laboratorio", "777.11",
  "MICA-X", "TRATAMIENTO-X", "NOTA-PEDIDO", "NOTA-PRIVADA", "55.55", "Comisión", "4495550199",
];

describe("sales note", () => {
  it("says what the customer needs and nothing private", () => {
    const text = note();
    for (const value of [store.name, "449 111 2233", "260402-ABCD", "2 de abril de 2026", "Zoé Ficticia", "Armazón Ficticio", pesos(100000), `–${pesos(10000)}`,
      pesos(90000), pesos(20000), "Saldo", pesos(70000), "Tarjeta de crédito", "1 de mayo de 2026", "20 de mayo de 2026", "No es un comprobante fiscal."])
      expect(text).toContain(value);
    for (const value of PRIVATE) expect(text).not.toContain(value);
  });
  it("leaves out the patient if there is none", () => expect(note(sale(), {})).not.toContain("Paciente"));
  it("says clearly that it is cancelled, without balance, due or promised dates", () => {
    const text = note(sale({ cancelled: true }));
    expect(text).toContain("CANCELADA el 9 de abril de 2026");
    expect(text).toContain("A favor");
    for (const value of ["Saldo", "Pagos pendientes", "Fecha prometida"]) expect(text).not.toContain(value);
    expect(noteContent({ sale: sale({ cancelled: true }), payments: [] }, { store }).cancelled).toBe(true);
  });
  it("says returned and in favour, and a refund with its sign", () => {
    const text = note(sale({ payments: [90000, -10000], credited: [50000] }), {}, [payment("a", 90000), payment("b", -10000, -999)]);
    for (const value of ["Devuelto", pesos(50000), "A favor", pesos(40000), "Reembolso", `–${pesos(10000)}`]) expect(text).toContain(value);
    expect(text).not.toContain("9.99");
    expect(text).not.toContain("Saldo");
  });
  it("of a warranty says the original folio and no amounts", () => {
    const text = note(sale({ warrantyOf: "o", price: 0, discount: 0, payments: [] }), { originalFolio: "260101-WXYZ" }, []);
    expect(text).toContain("De la venta 260101-WXYZ");
    for (const value of ["$", "Total", "Saldo", "Importe"]) expect(text).not.toContain(value);
  });
  it("asks only for what is left of each due date, never more than is owed", () => {
    const money = (paid: number, owed: number) => ({ paid, owed, total: 0, returned: 0, toRefund: 0 });
    expect(pendingDues(progress, money(20000, 70000))).toEqual(progress.dueDates);
    expect(pendingDues(progress, money(55000, 35000))).toEqual([{ date: "2026-06-01", cents: 35000 }]);
    expect(pendingDues(progress, money(20000, 10000))).toEqual([{ date: "2026-05-01", cents: 10000 }]);
    expect(pendingDues(progress, money(90000, 0))).toEqual([]);
  });
});

describe("laboratory order", () => {
  const order = (e?: ExamDraft, s = sale()) => said(orderContent({ sale: s, returns: [] }, { store, patientName: "Zoé Ficticia", exam: e }));
  it("says the prescription exactly and nothing of money or phones of the patient", () => {
    const content = orderContent({ sale: sale(), returns: [] }, { store, patientName: "Zoé Ficticia", exam });
    const text = said(content);
    for (const value of [store.name, "449 111 2233", "260402-ABCD", "LABORATORIO-X", "Zoé Ficticia", "Examen del 4 de marzo de 2026", "Armazón Ficticio", "MICA-X", "TRATAMIENTO-X",
      "20 de mayo de 2026", "NOTA-PEDIDO", "Distancia pupilar: 62.5 mm"]) expect(text).toContain(value);
    const rows = content.blocks.flatMap((b) => (b.kind === "table" ? b.rows : []));
    expect(rows).toContainEqual(["OD (derecho)", "-2.25", "-0.75", "170°", "+1.50"]);
    // Empty is a dash, never a zero.
    expect(rows).toContainEqual(["OI (izquierdo)", "+3.75", "—", "—", "—"]);
    for (const value of ["$", "900", "1,000", "777", "333", "Saldo", "Pag", "Tarjeta", "NOTA-PRIVADA", "NOTA-EXAMEN", "4495550199"]) expect(text).not.toContain(value);
  });
  it("without an exam says so and invents nothing", () => {
    const text = order();
    expect(text).toContain("Sin receta");
    expect(text).not.toContain("Esfera");
    expect(said(orderContent({ sale: sale(), returns: [] }, { store }))).toContain("Paciente\n—");
  });
  it("prints an empty distance as a dash", () => expect(order({ ...exam, pupillaryDistance: "" })).toContain("Distancia pupilar: —"));
  it("of a warranty says so, with the original folio if it can be read", () => {
    const s = sale({ warrantyOf: "o", price: 0, discount: 0, payments: [] });
    expect(said(orderContent({ sale: s, returns: [] }, { store, originalFolio: "260101-WXYZ" }))).toContain("Garantía\nDe la venta 260101-WXYZ");
    expect(said(orderContent({ sale: s, returns: [] }, { store }))).toContain("Garantía\nSí");
    expect(order()).not.toContain("Garantía");
  });
  it("does not ask for what was returned, also over two lines of one product; the note keeps every line", () => {
    const s = sale();
    const line = s.lines[0]!;
    s.lines = [
      { ...line, description: "Primera", quantity: 2 },
      { ...line, productId: null, description: "Micas" },
      { ...line, description: "Segunda", quantity: 3 },
    ];
    const back = (quantity: number) => [{ id: "r", saleId: "s", date: "2026-04-03", credited: 0, reason: "", products: [{ productId: "x", quantity }] }];
    const asked = (quantity: number) => orderContent({ sale: s, returns: back(quantity) }, { store }).blocks
      .find((b) => b.kind === "table" && b.head?.[0] === "Cant.");
    expect(asked(3)).toMatchObject({ rows: [["1", "Micas"], ["2", "Segunda"]] });
    expect(asked(1)).toMatchObject({ rows: [["1", "Primera"], ["1", "Micas"], ["3", "Segunda"]] });
    s.lines = [{ ...line, quantity: 1 }];
    expect(asked(1)).toBeUndefined();
    expect(said(orderContent({ sale: s, returns: back(1) }, { store }))).toContain("Armazón y artículos\n—");
    expect(note(s)).toContain("Armazón Ficticio");
  });
  it("is not made for a cancelled sale", () => expect(() => order(exam, sale({ cancelled: true }))).toThrow());
});

/** The drawn text of a PDF, one piece per line. */
const drawn = (pdf: Uint8Array) => {
  const latin = Buffer.from(pdf).toString("latin1");
  return [...latin.matchAll(/<([0-9a-f]*)> Tj/g)].map((m) => new TextDecoder("windows-1252").decode(Buffer.from(m[1]!, "hex"))).join("\n");
};
const pageCount = (pdf: Uint8Array) => Number(/\/Type \/Pages \/Count (\d+)/.exec(Buffer.from(pdf).toString("latin1"))![1]);

describe("drawing", () => {
  it("keeps the accents and signs of Spanish and replaces what the fonts lack", () => {
    expect(printable("Peña ¿Á? – “x” € ° ½")).toBe("Peña ¿Á? – “x” € ° ½");
    expect(printable("−1.25")).toBe("–1.25");
    expect(printable("Ana 😀 Ω 中\n\u200Bfin")).toBe("Ana ? ? ? fin");
    expect(printable("e\u0301")).toBe("é");
  });
  it("wraps without losing a letter, also a word longer than the line", () => {
    const long = `uno ${"x".repeat(300)} dos`;
    const lines = wrap(long, 100, 10);
    expect(lines.length).toBeGreaterThan(10);
    expect(lines.join("").replaceAll(" ", "")).toBe(long.replaceAll(" ", ""));
  });
  it("is a PDF whose table of offsets points at its objects", () => {
    const pdf = drawPdf(noteContent({ sale: sale(), payments: [] }, { store }), { jpeg: new Uint8Array([255, 216, 255, 217]), width: 2, height: 1 });
    const text = Buffer.from(pdf).toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.endsWith("%%EOF\n")).toBe(true);
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
    [...text.slice(xref).matchAll(/^(\d{10}) 00000 n /gm)].forEach((m, i) => expect(text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
  it("continues many lines and very long texts on more pages with nothing lost", () => {
    const s = sale();
    s.lines = Array.from({ length: 100 }, (_, i) => ({ ...s.lines[0]!, description: `Artículo-${i} ${"largo ".repeat(30)}fin-${i} 😀` }));
    const pdf = drawPdf(noteContent({ sale: s, payments: [] }, { store }));
    const pages = pageCount(pdf);
    expect(pages).toBeGreaterThan(3);
    const text = drawn(pdf);
    for (let i = 0; i < 100; i++) expect(text).toContain(`fin-${i}`);
    expect(text).toContain(`Página ${pages} de ${pages}`);
    // Nothing below the foot of a page.
    for (const m of Buffer.from(pdf).toString("latin1").matchAll(/ ([\d.]+) Td </g)) expect(Number(m[1])).toBeGreaterThanOrEqual(36);
    expect(pageCount(drawPdf(noteContent({ sale: sale(), payments: [] }, { store })))).toBe(1);
  });
});
