/** Listing, registering and editing patients. They are not deleted. */
import type { Database, Transaction } from "../../core/database/connection";
import { StaleError } from "../../shared/stale";
import { type Patient, type PatientDraft, patientSchema } from "./domain";
import { insertPatient, readPatient, readPatients, writePatient } from "./repository";

export const listPatients = (database: Database): Promise<Patient[]> => readPatients(database);

/** For whoever needs one inside its own transaction. */
export const findPatient = readPatient;

/** For whoever refers to a patient inside its own transaction. */
export const hasPatient = async (tx: Transaction, id: string) => !!(await readPatient(tx, id));

export async function createPatient(database: Database, data: unknown, today: string): Promise<Patient> {
  const patient = { id: crypto.randomUUID(), ...patientSchema(today).parse(data) };
  await insertPatient(database, patient);
  return patient;
}

/**
 * `changes` is only what the person edited (`changesOf`). The stored row is read inside the transaction,
 * the result is validated as a whole and only the columns that differ are written: what arrived from
 * another device in the other fields stays. `opened` is what the form was opened with: if a column about
 * to be written is no longer that, nothing is saved.
 */
export function updatePatient(database: Database, id: string, opened: PatientDraft, changes: Partial<PatientDraft>, today: string): Promise<Patient> {
  return database.db.transaction(async (tx) => {
    const stored = await readPatient(tx, id);
    if (!stored) throw new Error("No se encontró a ese paciente; no se cambió nada.");
    const asked = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
    const result = patientSchema(today).parse({ ...stored, ...asked });
    const keys = (Object.keys(result) as (keyof PatientDraft)[]).filter((k) => k in asked && result[k] !== stored[k]);
    const stale = keys.filter((k) => stored[k] !== opened[k]);
    if (stale.length) throw new StaleError("Estos datos cambiaron desde que abriste el formulario; no se guardó nada.", stored, stale);
    const written: Partial<PatientDraft> = Object.fromEntries(keys.map((k) => [k, result[k]]));
    if (keys.length) await writePatient(tx, id, written);
    return { ...stored, ...written };
  });
}
