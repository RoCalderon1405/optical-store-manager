/** The only place in the exams that queries the database. */
import { eq } from "drizzle-orm";
import type { Database, Transaction } from "../../core/database/connection";
import { exam, patient } from "../../core/database/schema";
import type { Exam } from "./domain";

export async function readExams(database: Database, patientId: string): Promise<Exam[]> {
  const rows = await database.db.select().from(exam).where(eq(exam.patientId, patientId));
  return rows.map((r) => ({ ...JSON.parse(r.data), id: r.id, patientId: r.patientId }));
}

export async function readExam(tx: Transaction, id: string) {
  const [row] = await tx.select().from(exam).where(eq(exam.id, id));
  return row;
}

/** '' if unknown; undefined if there is no such patient. */
export async function readBirthDate(tx: Transaction, patientId: string) {
  const [row] = await tx.select({ birthDate: patient.birthDate }).from(patient).where(eq(patient.id, patientId));
  return row?.birthDate;
}

/** Drizzle puts the parameters, here the exam itself, in its error message: it must not get out. */
async function save(write: PromiseLike<unknown>) {
  try {
    await write;
  } catch (e) {
    throw new Error("No se pudo guardar el examen; no se cambió nada.", { cause: (e as Error).cause });
  }
}

export const insertExam = (tx: Transaction, row: typeof exam.$inferInsert) => save(tx.insert(exam).values(row));

export const writeExam = (tx: Transaction, id: string, data: string) => save(tx.update(exam).set({ data }).where(eq(exam.id, id)));
