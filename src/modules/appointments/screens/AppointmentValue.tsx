import { longDate } from "../../../common/dates";
import { isConfigured } from "../../../core/google/auth";
import { endOf, parseAppointment } from "../domain";

/** A stored appointment as it is read, for choosing between two. The patient is named by whoever shows it. */
export function AppointmentValue({ value }: { value: string }) {
  const a = parseAppointment(value);
  if (!a) return <b>No se puede mostrar</b>;
  const rows = [
    ["Fecha", longDate(a.date)],
    ["Horario", `${a.start} a ${endOf(a)}`],
    ["Duración", `${a.minutes} minutos`],
    ["Estado", a.status],
    ["Motivo", a.reason || "Sin dato"],
    ...(isConfigured() ? [["Enviar invitación", a.invite ? "Sí" : "No"]] : []),
  ];
  return <dl className="product-value">{rows.map(([label, shown]) => <div key={label}><dt>{label}</dt><dd>{shown}</dd></div>)}</dl>;
}
