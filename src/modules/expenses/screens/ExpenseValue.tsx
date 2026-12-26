import { longDate } from "../../../common/dates";
import { pesos } from "../../../shared/money";
import { parseExpense, parseFixed } from "../domain";

const date = (d: string, none = "Sin dato") => (d ? longDate(d) : none);
const list = (rows: readonly (readonly [string, string])[]) => (
  <dl className="product-value">
    {rows.map(([label, shown]) => <div key={label}><dt>{label}</dt><dd>{shown}</dd></div>)}
  </dl>
);
const UNREADABLE = <b>No se puede mostrar</b>;

/** A stored expense as it is read, for choosing between two. */
export function ExpenseValue({ value }: { value: string }) {
  const e = parseExpense(value);
  if (!e) return UNREADABLE;
  return list([
    ["Descripción", e.description],
    ["Fecha", date(e.date)],
    ["Categoría", e.category || "Sin dato"],
    ["Proveedor", e.supplier || "Sin dato"],
    ["Cantidad", pesos(e.amount)],
    ["Método de pago", e.method],
    ["Pagado el", date(e.paidDate, "Sin pagar")],
    ["Afecta la utilidad", e.affectsResult ? "Sí" : "No"],
    ["Pago de un gasto fijo", e.fixedId === null ? "No" : "Sí"],
    ["Estado", e.voided ? "Anulado" : "Vigente"],
  ]);
}

export function FixedExpenseValue({ value }: { value: string }) {
  const f = parseFixed(value);
  if (!f) return UNREADABLE;
  return list([
    ["Descripción", f.description],
    ["Categoría", f.category || "Sin dato"],
    ["Cantidad al mes", pesos(f.amount)],
    ["Primer día", date(f.firstDay)],
    ["Último día", date(f.lastDay, "Sin fin")],
  ]);
}
