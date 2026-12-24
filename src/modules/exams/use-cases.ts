/** Listing, recording and correcting exams. They are not deleted. */
import type { Database } from "../../core/database/connection";
import { type Exam, examData, type ExamDraft, examSchema, sortExams, StaleExamError } from "./domain";
import { insertExam, readBirthDate, readExam, readExams, writeExam } from "./repository";

export const listExams = async (database: Database, patientId: string): Promise<Exam[]> => sortExams(await readExams(database, patientId));

export function createExam(database: Database, patientId: string, draft: ExamDraft, today: string): Promise<Exam> {
  return database.db.transaction(async (tx) => {
    const birthDate = await readBirthDate(tx, patientId);
    if (birthDate === undefined) throw new Error("No se encontró a ese paciente; no se guardó nada.");
    const result = examSchema(today, birthDate).parse(draft);
    const id = crypto.randomUUID();
    await insertExam(tx, { id, patientId, data: examData(result) });
    return { id, patientId, ...result };
  });
}

/**
 * `opened` is the exam the form was opened with. An exam is replaced whole, so if the stored one is
 * no longer that one (it arrived from another device meanwhile) nothing is overwritten.
 */
export function updateExam(database: Database, id: string, opened: ExamDraft, draft: ExamDraft, today: string): Promise<Exam> {
  return database.db.transaction(async (tx) => {
    const stored = await readExam(tx, id);
    if (!stored) throw new Error("No se encontró ese examen; no se cambió nada.");
    const current = examData(JSON.parse(stored.data));
    if (current !== examData(opened)) throw new StaleExamError();
    const { patientId } = stored;
    const result = examSchema(today, (await readBirthDate(tx, patientId)) ?? "").parse(draft);
    const data = examData(result);
    if (data !== current) await writeExam(tx, id, data);
    return { id, patientId, ...result };
  });
}
