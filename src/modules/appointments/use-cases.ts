/**
 * Booking, moving and changing the status of appointments. None is deleted. Each action is one transaction.
 * A new one takes the id that the form created: saving it again with the same data succeeds without writing,
 * and with other data fails.
 */
import type { Database, Transaction } from "../../core/database/connection";
import { findPatient, hasPatient } from "../patients/use-cases";
import {
  type Appointment, type AppointmentData, appointmentData, type AppointmentDraft, AppointmentError, appointmentSchema, endOf, newId, overlap, takesTime,
} from "./domain";
import { appointments, readAppointmentRow, readAppointmentRows } from "./repository";

export type ListedAppointment = Appointment & { patientName: string };

const REPEATED = "Esto ya se había guardado con otros datos; no se guardó nada. Vuelve a abrirlo y revísalo.";
const read = async (tx: Transaction) => appointments.readable(await readAppointmentRows(tx));

async function checkPatient(tx: Transaction, id: string) {
  if (!(await hasPatient(tx, id))) throw new AppointmentError("No se encontró a ese paciente; no se guardó nada.");
}

/** Inside the transaction that writes, so two saves at once cannot both take the time. It says the time, never who. */
async function checkFree(tx: Transaction, value: AppointmentData, id: string) {
  const taken = (await read(tx)).values.find((other) => other.id !== id && overlap(value, other));
  if (taken) throw new AppointmentError(`Ese horario se encima con otra cita de ${taken.start} a ${endOf(taken)}; no se guardó nada.`);
}

export function createAppointment(database: Database, draft: AppointmentDraft & { id: string }): Promise<Appointment> {
  return database.db.transaction(async (tx) => {
    const id = newId.parse(draft.id);
    const value: AppointmentData = appointmentSchema.parse({ ...draft, status: "Programada" });
    const data = appointmentData(value);
    const stored = await readAppointmentRow(tx, id);
    if (stored) {
      if (stored.data !== data) throw new AppointmentError(REPEATED);
      return { ...value, id };
    }
    await checkPatient(tx, value.patientId);
    await checkFree(tx, value, id);
    await appointments.insert(tx, { id, data });
    return { ...value, id };
  });
}

/**
 * Also how one is moved or gets another status. `opened` is the appointment as the screen showed it. The time is
 * checked only when it moves or takes time again: one that a merge left overlapping can still be marked or corrected.
 */
export function updateAppointment(database: Database, id: string, opened: AppointmentData, changes: Partial<AppointmentData>): Promise<Appointment> {
  return database.db.transaction(async (tx) => {
    const { found, replace } = await appointments.open(tx, id, opened);
    const value: AppointmentData = appointmentSchema.parse({ ...found, ...changes });
    if (value.patientId !== found.patientId) await checkPatient(tx, value.patientId);
    const moved = value.date !== found.date || value.start !== found.start || value.minutes !== found.minutes;
    if (takesTime(value.status) && (moved || !takesTime(found.status))) await checkFree(tx, value, id);
    await replace(value);
    return { ...value, id };
  });
}

/** Those from `from` to `to`, both included, in order. `unreadable` counts the damaged ones of any date. */
export function listAppointments(database: Database, from: string, to: string): Promise<{ values: ListedAppointment[]; unreadable: number }> {
  return database.db.transaction(async (tx) => {
    const { values, unreadable } = await read(tx);
    const shown = values
      .filter((a) => a.date >= from && a.date <= to)
      .sort((a, b) => `${a.date} ${a.start} ${a.id}`.localeCompare(`${b.date} ${b.start} ${b.id}`));
    const listed: ListedAppointment[] = [];
    // Only the patients of the range: there may be thousands.
    for (const a of shown) listed.push({ ...a, patientName: (await findPatient(tx, a.patientId))?.name ?? "Paciente" });
    return { values: listed, unreadable };
  });
}
