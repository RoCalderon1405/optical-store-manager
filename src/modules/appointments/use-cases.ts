/**
 * Booking, moving and changing the status of appointments. None is deleted. Each action is one transaction.
 * A new one takes the id that the form created: saving it again with the same data succeeds without writing,
 * and with other data fails.
 */
import type { Database, Transaction } from "../../core/database/connection";
import type { Patient } from "../patients/domain";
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

const listed = async (tx: Transaction, a: Appointment): Promise<ListedAppointment> =>
  ({ ...a, patientName: (await findPatient(tx, a.patientId))?.name ?? "Paciente" });

/** Those from `from` to `to`, both included, in order. `unreadable` counts the damaged ones of any date. For whoever has its own transaction. */
export async function readAppointments(tx: Transaction, from: string, to: string) {
  const { values, unreadable } = await read(tx);
  const shown = values
    .filter((a) => a.date >= from && a.date <= to)
    .sort((a, b) => `${a.date} ${a.start} ${a.id}`.localeCompare(`${b.date} ${b.start} ${b.id}`));
  const named: ListedAppointment[] = [];
  // Only the patients of the range: there may be thousands.
  for (const a of shown) named.push(await listed(tx, a));
  return { values: named, unreadable };
}

export const listAppointments = (database: Database, from: string, to: string) => database.db.transaction((tx) => readAppointments(tx, from, to));

/** With its patient, to reach them. Nothing when there is none with that id or it cannot be read. */
export function findAppointment(database: Database, id: string): Promise<(ListedAppointment & { patient?: Patient }) | undefined> {
  return database.db.transaction(async (tx) => {
    const row = await readAppointmentRow(tx, id);
    const [value] = row ? appointments.readable([row]).values : [];
    if (!value) return undefined;
    const patient = await findPatient(tx, value.patientId);
    return { ...value, patientName: patient?.name ?? "Paciente", patient };
  });
}
