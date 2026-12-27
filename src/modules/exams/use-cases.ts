/** Listing, recording, correcting and voiding exams. They are not deleted. */
import type { Database } from "../../core/database/connection";
import { type Exam, examData, type ExamDraft, examSchema, sortExams } from "./domain";
import { exams, readBirthDate, readExams } from "./repository";

export async function listExams(database: Database, patientId: string): Promise<{ exams: Exam[]; unreadable: number }> {
  const { values, unreadable } = await readExams(database, patientId);
  return { exams: sortExams(values), unreadable };
}

export function createExam(database: Database, patientId: string, draft: ExamDraft, today: string): Promise<Exam> {
  return database.db.transaction(async (tx) => {
    const birthDate = await readBirthDate(tx, patientId);
    if (birthDate === undefined) throw new Error("No se encontró a ese paciente; no se guardó nada.");
    const result = examSchema(today, birthDate).parse(draft);
    const id = crypto.randomUUID();
    await exams.insert(tx, { id, patientId, data: examData(result) });
    return { id, patientId, ...result };
  });
}

export function updateExam(database: Database, id: string, opened: ExamDraft, draft: ExamDraft, today: string): Promise<Exam> {
  return database.db.transaction(async (tx) => {
    const { row, found, replace } = await exams.open(tx, id, opened);
    if (found.voided) throw new Error("Ese examen está anulado; no se cambió nada.");
    const result = examSchema(today, (await readBirthDate(tx, row.patientId)) ?? "").parse(draft);
    await replace(result);
    return { id, patientId: row.patientId, ...result };
  });
}

/** The measurements are kept as they are, not validated again: a mistake can be voided whatever it holds. */
export function voidExam(database: Database, id: string, opened: ExamDraft): Promise<Exam> {
  return database.db.transaction(async (tx) => {
    const { row, found, replace } = await exams.open(tx, id, opened);
    const voided: ExamDraft = { ...found, voided: true };
    await replace(voided);
    return { id, patientId: row.patientId, ...voided };
  });
}
