/** The exams inside the patient record: the newest one in sight, the earlier ones folded. */
import { useEffect, useState } from "react";
import { Button } from "../../../common/Button";
import { longDate } from "../../../common/dates";
import type { Database } from "../../../core/database/connection";
import type { Exam, Eye } from "../domain";
import { listExams } from "../use-cases";
import "./exams.css";

/** Set by the form, so that what was just saved is not left folded. */
export const justSaved = { id: "" };

const COLUMNS: [keyof Eye, string][] = [["sphere", "Esfera"], ["cylinder", "Cilindro"], ["axis", "Eje"], ["addition", "Adición"], ["acuity", "Agudeza"]];

const absent = <><span aria-hidden="true">—</span><span className="sr-only">Sin dato</span></>;

function Measures({ exam }: { exam: Exam }) {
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

export function ExamSection({ database, patientId, onNew, onEdit }: { database: Database; patientId: string; onNew: () => void; onEdit: (examId: string) => void }) {
  // Remounted for each patient, so one person's exams are never drawn under another's name.
  const [exams, setExams] = useState<Exam[] | "failed">();
  const [attempt, setAttempt] = useState(0);
  const [open] = useState(() => justSaved.id);

  useEffect(() => { justSaved.id = ""; }, []);
  useEffect(() => {
    listExams(database, patientId).then(setExams, () => setExams("failed"));
  }, [database, patientId, attempt]);

  const edit = (exam: Exam) => <Button className="exam-edit" onClick={() => onEdit(exam.id)}>Editar examen</Button>;
  const [newest, ...earlier] = Array.isArray(exams) ? exams : [];

  return (
    <>
      <section className="exams" aria-labelledby="exams-title">
        <div className="exams-head">
          <h2 id="exams-title">Graduación</h2>
          {Array.isArray(exams) && <Button onClick={onNew}>Nuevo examen</Button>}
        </div>
        {exams === "failed" ? (
          <>
            <p role="alert">No se pudieron leer los exámenes.</p>
            <Button onClick={() => { setExams(undefined); setAttempt((n) => n + 1); }}>Reintentar</Button>
          </>
        ) : !exams ? <p role="status">Cargando…</p> : !newest ? <p>Sin examen. Captúralo en esta visita.</p> : (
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
