/** The exams inside the patient record: the newest one in sight, the earlier ones folded. */
import { type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { longDate } from "../../../common/dates";
import { Dialog } from "../../../common/Dialog";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { StaleError } from "../../../shared/stale";
import { currentExam, type Exam, type ExamDraft, type Eye, parseExam } from "../domain";
import { listExams, voidExam } from "../use-cases";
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

const Voided = () => <b className="exam-voided">Anulado</b>;

/** A stored exam, whole, for choosing between two. */
export function ExamValue({ value }: { value: string }) {
  const exam = parseExam(value);
  if (!exam) return <b>No se puede mostrar</b>;
  return (
    <>
      <p>Examen del {longDate(exam.date)} {exam.voided && <Voided />}</p>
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
  const [open, setOpen] = useState(() => justSaved.id);
  const [voiding, setVoiding] = useState<Exam>();
  const busy = useRef(false);
  const afterDialog = useRef("");

  useEffect(() => { justSaved.id = ""; }, []);
  useEffect(() => {
    listExams(database, patientId).then(setFound, () => setFound("failed"));
  }, [database, patientId, attempt, version]);

  const actions = (exam: Exam) => (
    <div className="exam-actions">
      <Button onClick={() => onEdit(exam.id)}>Editar examen</Button>
      <Button variant="text" onClick={() => { afterDialog.current = ""; setVoiding(exam); }}>Anular examen</Button>
    </div>
  );
  const reload = () => listExams(database, patientId).then(setFound, () => setFound("failed"));

  async function voided(id: string) {
    notify("Examen anulado");
    // The list first, so that the dialog closes onto what it left.
    await reload();
    afterDialog.current = `exam-${id}`;
    setOpen(id);
    setVoiding(undefined);
  }

  const read = found === "failed" ? undefined : found;
  const current = read && currentExam(read.exams);
  const others = read?.exams.filter((exam) => exam !== current) ?? [];
  const unreadable = read?.unreadable ?? 0;

  return (
    <>
      <section className="exams" aria-labelledby="exams-title">
        <div className="exams-head">
          <h2 id="exams-title" tabIndex={-1}>Graduación</h2>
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
        ) : !read ? <p role="status">Cargando…</p> : current ? (
          <>
            {/* The date of an unreadable exam is not known: it may be the newest one. */}
            {unreadable > 0 ? <p><b>Último examen que se pudo leer: {longDate(current.date)}. Puede no ser el actual.</b></p> : <p>Examen del {longDate(current.date)}</p>}
            <Measures exam={current} />
            {actions(current)}
          </>
        ) : !unreadable && <p>{others.length ? "No hay un examen válido: todos están anulados. Captura uno en esta visita." : "Sin examen. Captúralo en esta visita."}</p>}
      </section>
      {others.length > 0 && (
        <section className="exams" aria-labelledby="earlier-title">
          {/* A voided one can be newer than the current one, so then they are not all "earlier". */}
          <div className="exams-head"><h2 id="earlier-title">{others.some((e) => e.voided) ? "Otros exámenes" : "Exámenes anteriores"}</h2></div>
          {others.map((exam) => (
            <details key={exam.id} open={exam.id === open}>
              <summary id={`exam-${exam.id}`}>Examen del {longDate(exam.date)} {exam.voided && <Voided />}</summary>
              <Measures exam={exam} />
              {!exam.voided && actions(exam)}
            </details>
          ))}
        </section>
      )}
      <Dialog
        open={!!voiding}
        onClose={() => { if (!busy.current) setVoiding(undefined); }}
        title="¿Anular el examen?"
        finalFocus={() => (afterDialog.current ? document.getElementById(afterDialog.current) : true)}
      >
        {voiding && (
          <ConfirmVoid database={database} exam={voiding} busyRef={busy} onVoided={() => voided(voiding.id)} onCancel={() => setVoiding(undefined)}
            // What is behind is already another thing: show it, and do not count on the button that opened this.
            onStale={() => { afterDialog.current = "exams-title"; void reload(); }} />
        )}
      </Dialog>
    </>
  );
}

function ConfirmVoid({ database, exam, busyRef, onVoided, onStale, onCancel }: {
  database: Database;
  exam: Exam;
  /** Shared with the dialog, which must not close halfway. */
  busyRef: RefObject<boolean>;
  onVoided: () => Promise<void>;
  onStale: () => void;
  onCancel: () => void;
}) {
  const [failure, setFailure] = useState<{ stale?: string }>();
  const [saving, setSaving] = useState(false);

  async function confirm() {
    if (busyRef.current) return;
    busyRef.current = true;
    setSaving(true);
    setFailure(undefined);
    try {
      await voidExam(database, exam.id, exam);
      await onVoided();
    } catch (e) {
      const stale = e instanceof StaleError ? e.message : undefined;
      setFailure({ stale });
      setSaving(false);
      if (stale) onStale();
    } finally {
      busyRef.current = false;
    }
  }

  return (
    <>
      <p className="mt-3">
        El examen del <b>{longDate(exam.date)}</b> seguirá guardado y a la vista, marcado como «Anulado», y ya no contará como graduación actual.
        No se puede deshacer.
      </p>
      {failure && <p role="alert" className="ui-error mt-3">{failure.stale ?? "No se pudo anular y no se cambió nada. Vuelve a intentar."}</p>}
      <div className="exam-confirm">
        <Button onClick={onCancel} disabled={saving}>{failure?.stale ? "Cerrar" : "Cancelar"}</Button>
        {!failure?.stale && <Button variant="solid" onClick={confirm} disabled={saving}>{saving ? "Anulando…" : "Anular examen"}</Button>}
      </div>
    </>
  );
}
