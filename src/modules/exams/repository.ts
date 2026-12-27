/** The only place in the exams that queries the database. */
import { eq } from "drizzle-orm";
import type { Database, Transaction } from "../../core/database/connection";
import { exam, patient } from "../../core/database/schema";
import { wholeTable } from "../../core/database/wholeTable";
import { examData, parseExam } from "./domain";

export const exams = wholeTable(exam, {
  parse: parseExam,
  serialize: examData,
  notFound: "No se encontró ese examen; no se cambió nada.",
  stale: "Este examen cambió desde que lo abriste; no se guardó nada. Vuelve a abrirlo y revisa los datos.",
  notSaved: "No se pudo guardar el examen; no se cambió nada.",
});

export async function readExams(database: Database, patientId: string) {
  return exams.readable(await database.db.select().from(exam).where(eq(exam.patientId, patientId)));
}

/** '' if unknown; undefined if there is no such patient. */
export async function readBirthDate(tx: Transaction, patientId: string) {
  const [row] = await tx.select({ birthDate: patient.birthDate }).from(patient).where(eq(patient.id, patientId));
  return row?.birthDate;
}
