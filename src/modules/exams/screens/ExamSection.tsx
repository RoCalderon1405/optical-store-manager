/** The exams inside the patient record: the newest one in sight, the earlier ones folded. */
import { useEffect, useState } from "react";
import { Button } from "../../../common/Button";
import { longDate } from "../../../common/dates";
import type { Database } from "../../../core/database/connection";
import { type Exam, type ExamDraft, type Eye, parseExam } from "../domain";
import { listExams } from "../use-cases";
import "./exams.css";

/** Set by the form, so that what was just saved is not left folded. */
export const justSaved = { id: "" };

const COLUMNS: [keyof Eye, string][] = [["sphere", "Esfera"], ["cylinder", "Cilindro"], ["axis", "Eje"], ["addition", "Adición"], ["acuity", "Agudeza"]];

const absent = <><span aria-hidden="true">—</span><span className="sr-only">Sin dato</span></>;

function Measures({ exam }: { exam: ExamDraft }) {
  return (
    <>
      <table className="rx">
        <caption className="sr-only">Graduación del {longDate(exam.date)}</caption>
        <thead>
          <tr><th scope="col">Ojo</th>{COLUMNS.map(([key, label]) => <th key={key} scope="col">{label}</th>)}</tr>
        </thead>
        <tbody>
          {([["OD", "Ojo derecho", exam.right], ["OI", "Ojo izquierdo", exam.left]] as const).map(([short, name, eye]) => (
            <tr key={short}>
              <th scope="row"><abbr title={name} aria-hidden="true">{short}</abbr><span className="sr-only">{name}</span></th>
              {COLUMNS.map(([key]) => <td key={key} className={key}>{eye[key] ? `${eye[key]}${key === "axis" ? "°" : ""}` : absent}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p>Distancia pupilar: <b>{exam.pupillaryDistance ? `${exam.pupillaryDistance} mm` : absent}</b></p>
      {exam.notes && <p className="exam-notes">{exam.notes}</p>}
    </>
  );
}

/** A stored exam, whole, for choosing between two. */
export function ExamValue({ value }: { value: string }) {
  const exam = parseExam(value);
  if (!exam) return <b>No se puede mostrar</b>;
  return (
    <>
      <p>Examen del {longDate(exam.date)}</p>
      {/* A table inside a description is read without its cells: the two options would sound the same. */}
      <p className="sr-only">
        {([["Ojo derecho", exam.right], ["Ojo izquierdo", exam.left]] as const).map(([name, eye]) =>
          `${name}: ${COLUMNS.filter(([key]) => eye[key]).map(([key, label]) => `${label} ${eye[key]}`).join(", ") || "sin dato"}. `)}
      </p>
      <Measures exam={exam} />
    </>
  );
}

export function ExamSection({ database, version, patientId, onNew, onEdit }: { database: Database; version: number; patientId: string; onNew: () => void; onEdit: (examId: string) => void }) {
  // Remounted for each patient, so one person's exams are never drawn under another's name.
  const [found, setFound] = useState<{ exams: Exam[]; unreadable: number } | "failed">();
  const [attempt, setAttempt] = useState(0);
  const [open] = useState(() => justSaved.id);

  useEffect(() => { justSaved.id = ""; }, []);
  useEffect(() => {
    listExams(database, patientId).then(setFound, () => setFound("failed"));
  }, [database, patientId, attempt, version]);

  const edit = (exam: Exam) => <Button className="exam-edit" onClick={() => onEdit(exam.id)}>Editar examen</Button>;
  const read = found === "failed" ? undefined : found;
  const [newest, ...earlier] = read?.exams ?? [];
  const unreadable = read?.unreadable ?? 0;

  return (
    <>
      <section className="exams" aria-labelledby="exams-title">
        <div className="exams-head">
          <h2 id="exams-title">Graduación</h2>
          {read && <Button onClick={onNew}>Nuevo examen</Button>}
        </div>
        {unreadable > 0 && (
          <p role="alert" className="ui-warning">
            {unreadable === 1 ? "No se pudo leer un examen de este paciente. No se borró: sigue guardado."
              : `No se pudieron leer ${unreadable} exámenes de este paciente. No se borraron: siguen guardados.`}
          </p>
        )}
        {found === "failed" ? (
          <>
            <p role="alert">No se pudieron leer los exámenes.</p>
            <Button onClick={() => { setFound(undefined); setAttempt((n) => n + 1); }}>Reintentar</Button>
          </>
        ) : !read ? <p role="status">Cargando…</p> : !newest ? !unreadable && <p>Sin examen. Captúralo en esta visita.</p> : (
          <>
            <p>Examen del {longDate(newest.date)}</p>
            <Measures exam={newest} />
            {edit(newest)}
          </>
        )}
      </section>
      {earlier.length > 0 && (
        <section className="exams" aria-labelledby="earlier-title">
          <div className="exams-head"><h2 id="earlier-title">Exámenes anteriores</h2></div>
          {earlier.map((exam) => (
            <details key={exam.id} open={exam.id === open}>
              <summary>Examen del {longDate(exam.date)}</summary>
              <Measures exam={exam} />
              {edit(exam)}
            </details>
          ))}
        </section>
      )}
    </>
  );
}
