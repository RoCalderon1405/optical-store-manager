/** The only place in the appointments that queries the database. */
import { eq } from "drizzle-orm";
import type { Transaction } from "../../core/database/connection";
import { appointment } from "../../core/database/schema";
import { wholeTable } from "../../core/database/wholeTable";
import { appointmentData, parseAppointment } from "./domain";

export const appointments = wholeTable(appointment, {
  parse: parseAppointment,
  serialize: appointmentData,
  notFound: "No se encontró esa cita; no se cambió nada.",
  stale: "Esta cita cambió desde que la abriste; no se guardó nada.",
  notSaved: "No se pudo guardar la cita; no se cambió nada.",
});

// shortcut: every appointment is read to show a week or check a day; filter in SQL when a store has thousands.
export const readAppointmentRows = (tx: Transaction) => tx.select().from(appointment);

export async function readAppointmentRow(tx: Transaction, id: string) {
  const [row] = await tx.select().from(appointment).where(eq(appointment.id, id));
  return row;
}
