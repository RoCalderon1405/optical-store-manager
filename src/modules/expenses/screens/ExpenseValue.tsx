import { longDate } from "../../../common/dates";
import { pesos } from "../../../shared/money";
import { parseExpense, parseFixed } from "../domain";

const date = (d: string, none = "Sin dato") => (d ? longDate(d) : none);
/** `brief` is under a heading that already says these. */
const HEADED = ["Descripción", "Cantidad", "Cantidad al mes", "Estado"];
const list = (rows: readonly (readonly [string, string])[], brief?: boolean) => (
  <dl className="product-value">
    {rows.filter(([label]) => !brief || !HEADED.includes(label)).map(([label, shown]) => <div key={label}><dt>{label}</dt><dd>{shown}</dd></div>)}
  </dl>
);
const UNREADABLE = <b>No se puede mostrar</b>;

/** A stored expense as it is read, for choosing between two and on its page. */
export function ExpenseValue({ value, brief }: { value: string; brief?: boolean }) {
  const e = parseExpense(value);
  if (!e) return UNREADABLE;
  return list([
    ["Descripción", e.description],
    ["Fecha", date(e.date)],
    ["Categoría", e.category || "Sin dato"],
    ["Proveedor", e.supplier || "Sin dato"],
    ["Cantidad", pesos(e.amount)],
    ["Forma de pago", e.method],
    ["Pagado el", date(e.paidDate, "Sin pagar")],
    ["Afecta el resultado del mes", e.affectsResult ? "Sí" : "No"],
    ["Pago de un gasto fijo", e.fixedId === null ? "No" : "Sí"],
    ["Estado", e.voided ? "Anulado" : "Vigente"],
  ], brief);
}

export function FixedExpenseValue({ value, brief }: { value: string; brief?: boolean }) {
  const f = parseFixed(value);
  if (!f) return UNREADABLE;
  return list([
    ["Descripción", f.description],
    ["Categoría", f.category || "Sin dato"],
    ["Cantidad al mes", pesos(f.amount)],
    ["Primer día", date(f.firstDay)],
    ["Último día", date(f.lastDay, "Sin fin")],
  ], brief);
}
