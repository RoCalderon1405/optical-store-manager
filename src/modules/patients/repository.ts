/** The only place in the patients that queries the database. */
import { eq } from "drizzle-orm";
import type { Database, Transaction } from "../../core/database/connection";
import { patient } from "../../core/database/schema";
import type { Patient, PatientDraft } from "./domain";

export const readPatients = (database: Database) => database.db.select().from(patient);

export async function readPatient(tx: Transaction, id: string) {
  const [row] = await tx.select().from(patient).where(eq(patient.id, id));
  return row;
}

/** One statement: it is saved whole or not at all, and counts as one write. */
export async function insertPatient(database: Database, row: Patient) {
  await database.db.insert(patient).values(row);
}

export async function writePatient(tx: Transaction, id: string, changes: Partial<PatientDraft>) {
  await tx.update(patient).set(changes).where(eq(patient.id, id));
}
