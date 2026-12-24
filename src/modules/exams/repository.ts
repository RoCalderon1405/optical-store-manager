/** The only place in the exams that queries the database. */
import { eq } from "drizzle-orm";
import type { Database, Transaction } from "../../core/database/connection";
import { quietWrite } from "../../core/database/errors";
import { exam, patient } from "../../core/database/schema";
import { type Exam, parseExam } from "./domain";

/** A row that is not an exam is left out and counted; it stays stored. */
export async function readExams(database: Database, patientId: string) {
  const rows = await database.db.select().from(exam).where(eq(exam.patientId, patientId));
  const exams: Exam[] = rows.flatMap((r) => {
    const read = parseExam(r.data);
    return read ? [{ ...read, id: r.id, patientId: r.patientId }] : [];
  });
  return { exams, unreadable: rows.length - exams.length };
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

const save = (write: PromiseLike<unknown>) => quietWrite(write, "No se pudo guardar el examen; no se cambió nada.");

export const insertExam = (tx: Transaction, row: typeof exam.$inferInsert) => save(tx.insert(exam).values(row));

export const writeExam = (tx: Transaction, id: string, data: string) => save(tx.update(exam).set({ data }).where(eq(exam.id, id)));
