import { longDate } from "../../../common/dates";
import { pesos } from "../../../shared/money";
import { parseProgress, statusOf } from "../domain";

/** The progress of a sale as it is read, for choosing between two. */
export function ProgressValue({ value }: { value: string }) {
  const progress = parseProgress(value);
  if (!progress) return <b>No se puede mostrar</b>;
  const { laboratory, laboratoryCost, lens, treatments, promisedDate, dueDates, note, cancelled } = progress;
  const date = (d: string) => (d ? longDate(d) : "Sin dato");
  const rows = [
    ["Estado", statusOf(progress)],
    ["Laboratorio", laboratory || "Sin dato"],
    ["Costo de laboratorio", laboratoryCost === null ? "Sin costo" : pesos(laboratoryCost)],
    ["Mica", lens || "Sin dato"],
    ["Tratamientos", treatments || "Sin dato"],
    ["Fecha prometida", date(promisedDate)],
    ["Fechas de pago", dueDates.map((d) => `${date(d.date)}: ${pesos(d.cents)}`).join("; ") || "Sin fechas"],
    ["Nota", note || "Sin dato"],
    ...(cancelled ? [["Cancelada el", date(cancelled.date)], ["Productos que regresan", cancelled.restock.length]] : []),
  ] as const;
  return (
    <dl className="product-value">
      {rows.map(([label, shown]) => <div key={label}><dt>{label}</dt><dd>{shown}</dd></div>)}
    </dl>
  );
}
