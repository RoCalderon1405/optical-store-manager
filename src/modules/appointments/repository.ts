/** The only place in the appointments that queries the database. */
import { eq } from "drizzle-orm";
import type { Transaction } from "../../core/database/connection";
import { appointment, invitation } from "../../core/database/schema";
import { wholeTable } from "../../core/database/wholeTable";
import { appointmentData, type Note, parseAppointment } from "./domain";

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

export async function readNote(tx: Transaction, id: string): Promise<Note> {
  const [row] = await tx.select().from(invitation).where(eq(invitation.appointmentId, id));
  return row ?? { sent: "", trying: "", different: "" };
}

export async function writeNote(tx: Transaction, id: string, { sent, trying, different }: Note) {
  const note = { sent, trying, different };
  await tx.insert(invitation).values({ appointmentId: id, ...note }).onConflictDoUpdate({ target: invitation.appointmentId, set: note });
}
