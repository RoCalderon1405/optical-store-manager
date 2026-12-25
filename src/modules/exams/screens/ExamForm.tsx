/** Recording and correcting an exam. A page, like the patient form. The patient's name stays in sight. */
import { Form } from "@base-ui/react/form";
import { type ChangeEvent, type RefObject, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "../../../common/Button";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { StaleError } from "../../../shared/stale";
import { type Exam, examData, type ExamDraft, type Eye } from "../domain";
import { createExam, listExams, updateExam } from "../use-cases";
import { justSaved } from "./ExamSection";
import "./exams.css";

type Patient = { id: string; name: string };
type Props = {
  database: Database;
  patient: Patient;
  onDirty: (dirty: boolean) => void;
  onSaved: () => void;
  onCancel: () => void;
};

const EYE: Eye = { sphere: "", cylinder: "", axis: "", addition: "", acuity: "" };
const blank = (): ExamDraft => ({ date: today(), right: EYE, left: EYE, pupillaryDistance: "", notes: "" });
const SIDES = [["right", "Ojo derecho (OD)", "del ojo derecho"], ["left", "Ojo izquierdo (OI)", "del ojo izquierdo"]] as const;

/** Where "-" can be typed the sign buttons stay out of the Tab order. */
const hasKeyboard = () => window.matchMedia("(pointer: fine)").matches;
/** Only ever on request: the first press writes a minus, the next one changes it. */
const otherSign = (text: string) => {
  const clean = text.trim();
  if (/^[-\u2010-\u2015\u2212\uFE63\uFF0D]/.test(clean)) return `+${clean.slice(1)}`;
  return `-${clean.replace(/^\+/, "")}`;
};

/** `examId` is absent for a new exam. */
export function ExamForm({ examId, guard, onBack, ...props }: Props & { examId?: string; guard: (action: () => void) => void; onBack: () => void }) {
  const { database, patient } = props;
  const [state, setState] = useState<Exam | ExamDraft | "loading" | "failed" | "missing">(() => (examId ? "loading" : blank()));
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!examId) return;
    let current = true;
    // Only this patient's exams: one of somebody else is not found.
    listExams(database, patient.id).then(
      ({ exams }) => { if (current) setState(exams.find((e) => e.id === examId) ?? "missing"); },
      () => { if (current) setState("failed"); },
    );
    return () => { current = false; };
  }, [database, patient.id, examId, attempt]);

  const voided = typeof state === "object" && state.voided;
  const reload = () => {
    heading.current?.focus();
    window.scrollTo(0, 0);
    setState("loading");
    setAttempt((n) => n + 1);
  };

  return (
    <div className="exam-form">
      <h1 ref={heading} tabIndex={-1}>{state === "missing" ? "No encontramos ese examen" : voided ? "Examen anulado" : examId ? "Editar examen" : "Nuevo examen"}</h1>
      <p className="exam-who">Paciente: <b>{patient.name}</b></p>
      {state === "loading" ? <p role="status">Cargando…</p> : state === "failed" ? (
        <>
          <p role="alert">No se pudo leer el examen.</p>
          <div className="form-actions">
            <Button onClick={onBack}>Volver al paciente</Button>
            <Button variant="solid" onClick={reload}>Reintentar</Button>
          </div>
        </>
      ) : state === "missing" ? <Button className="mt-4" onClick={onBack}>Volver al paciente</Button> : state.voided ? (
        <>
          <p className="mt-4">Este examen está anulado y no se puede corregir.</p>
          <Button className="mt-4" onClick={onBack}>Volver al paciente</Button>
        </>
      ) : (
        <Fields {...props} opened={state} heading={heading} onReload={() => guard(reload)} />
      )}
    </div>
  );
}

function Fields({ database, patient, opened, heading, onDirty, onSaved, onCancel, onReload }: Props & {
  /** As it was when the form opened: with an `id` if it is being corrected. */
  opened: Exam | ExamDraft;
  heading: RefObject<HTMLHeadingElement | null>;
  onReload: () => void;
}) {
  const [draft, setDraft] = useState<ExamDraft>(opened);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<{ stale?: string }>();
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const alive = useRef(true);
  const toFocus = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const id = "id" in opened ? opened.id : undefined;

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Coming from a reload the focus was on the heading, or nowhere.
  useEffect(() => { if (document.activeElement === document.body) heading.current?.focus(); }, [heading]);
  // Only after saving: typing must not move the focus. First in page order.
  useEffect(() => {
    if (!toFocus.current) return;
    toFocus.current = false;
    [...(form.current?.querySelectorAll<HTMLInputElement>("input, textarea") ?? [])].find((input) => errors[input.name])?.focus();
  }, [errors]);

  const dirty = examData(draft) !== examData(opened);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  // What Base UI forgets when a field changes is forgotten here too, or it would come back with the next change.
  const forget = (...names: string[]) => {
    setFailure((f) => (f?.stale ? f : undefined));
    setErrors((all) => Object.fromEntries(Object.entries(all).filter(([name]) => name && !names.includes(name))));
  };
  const set = (key: "date" | "pupillaryDistance" | "notes", value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
    forget(key);
  };
  const setEye = (side: "right" | "left", key: keyof Eye, value: string) => {
    setDraft((d) => ({ ...d, [side]: { ...d[side], [key]: value } }));
    // The axis is judged against the cylinder.
    forget(`${side}.${key}`, ...(key === "cylinder" ? [`${side}.axis`] : []));
  };

  const top = (key: "date" | "pupillaryDistance" | "notes") => ({
    name: key,
    value: draft[key],
    autoComplete: "off",
    onChange: (e: ChangeEvent<HTMLInputElement>) => set(key, e.target.value),
  });

  async function save() {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setFailure(undefined);
    setErrors({});
    try {
      const saved = id
        ? await updateExam(database, id, opened, draft, today())
        : await createExam(database, patient.id, draft, today());
      notify(id ? "Cambios guardados" : "Examen guardado");
      // If the form is already gone, the unsaved flag belongs to whatever is open now.
      if (!alive.current) return;
      justSaved.id = saved.id;
      onDirty(false);
      onSaved();
    } catch (e) {
      if (e instanceof z.ZodError) {
        toFocus.current = true;
        // Reversed so that the first message of each field is the one that stays.
        setErrors(Object.fromEntries(e.issues.map((i) => [i.path.join("."), i.message]).reverse()));
      } else setFailure({ stale: e instanceof StaleError ? e.message : undefined });
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <Form ref={form} errors={errors} onFormSubmit={save}>
      <Field {...top("date")} label="Fecha del examen" type="date" />
      {SIDES.map(([side, legend, of]) => (
        <fieldset key={side}>
          <legend>{legend}</legend>
          <div className="eye">
            {([
              ["sphere", "Esfera", "de la esfera", "decimal"],
              ["cylinder", "Cilindro", "del cilindro", "decimal"],
              ["axis", "Eje", "", "numeric"],
              ["addition", "Adición", "", "decimal"],
              ["acuity", "Agudeza", "", "text"],
            ] as const).map(([key, label, signOf, inputMode]) => (
              <Field
                key={key}
                name={`${side}.${key}`}
                label={<>{label}<span className="sr-only"> {of}</span></>}
                value={draft[side][key]}
                inputMode={inputMode}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => setEye(side, key, e.target.value)}
                action={signOf && (
                  <Button
                    aria-label={`Cambiar el signo ${signOf} ${of}`}
                    tabIndex={hasKeyboard() ? -1 : 0}
                    // The field keeps the focus, so the keyboard of a phone stays as it is.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setEye(side, key, otherSign(draft[side][key]))}
                  >+/−</Button>
                )}
              />
            ))}
          </div>
        </fieldset>
      ))}
      <Field {...top("pupillaryDistance")} label="Distancia pupilar (mm)" inputMode="decimal" />
      <Field {...top("notes")} label="Notas" render={<textarea rows={4} />} />
      {errors[""] && <p role="alert" className="ui-error mt-4">{errors[""]}</p>}
      {failure && (failure.stale ? (
        <div className="stale">
          <p role="alert" className="ui-error">{failure.stale}</p>
          <Button onClick={onReload}>Volver a abrir el examen</Button>
        </div>
      ) : <p role="alert" className="ui-error mt-4">No se pudo guardar y no se cambió nada. Vuelve a intentar.</p>)}
      <div className="form-actions">
        <Button onClick={onCancel}>Cancelar</Button>
        <Button type="submit" variant="solid" disabled={saving}>{saving ? "Guardando…" : id ? "Guardar cambios" : "Guardar examen"}</Button>
      </div>
    </Form>
  );
}
