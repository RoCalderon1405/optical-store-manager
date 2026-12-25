/** Listing, recording, correcting and voiding exams. They are not deleted. */
import type { Database, Transaction } from "../../core/database/connection";
import { StaleError } from "../../shared/stale";
import { type Exam, examData, type ExamDraft, examSchema, parseExam, sortExams } from "./domain";
import { insertExam, readBirthDate, readExam, readExams, writeExam } from "./repository";

export async function listExams(database: Database, patientId: string): Promise<{ exams: Exam[]; unreadable: number }> {
  const { exams, unreadable } = await readExams(database, patientId);
  return { exams: sortExams(exams), unreadable };
}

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
 * `opened` is the exam as the person saw it. An exam is replaced whole, so if the stored one is
 * no longer that one (it arrived from another device meanwhile) nothing is overwritten.
 */
async function readOpened(tx: Transaction, id: string, opened: ExamDraft) {
  const stored = await readExam(tx, id);
  if (!stored) throw new Error("No se encontró ese examen; no se cambió nada.");
  const found = parseExam(stored.data);
  if (!found || examData(found) !== examData(opened)) throw new StaleError("Este examen cambió desde que lo abriste; no se guardó nada. Vuelve a abrirlo y revisa los datos.");
  return { patientId: stored.patientId, found };
}

export function updateExam(database: Database, id: string, opened: ExamDraft, draft: ExamDraft, today: string): Promise<Exam> {
  return database.db.transaction(async (tx) => {
    const { patientId, found } = await readOpened(tx, id, opened);
    if (found.voided) throw new Error("Ese examen está anulado; no se cambió nada.");
    const result = examSchema(today, (await readBirthDate(tx, patientId)) ?? "").parse(draft);
    const data = examData(result);
    if (data !== examData(found)) await writeExam(tx, id, data);
    return { id, patientId, ...result };
  });
}

/** The measurements are kept as they are, not validated again: a mistake can be voided whatever it holds. */
export function voidExam(database: Database, id: string, opened: ExamDraft): Promise<Exam> {
  return database.db.transaction(async (tx) => {
    const { patientId, found } = await readOpened(tx, id, opened);
    const voided: ExamDraft = { ...found, voided: true };
    if (!found.voided) await writeExam(tx, id, examData(voided));
    return { id, patientId, ...voided };
  });
}
