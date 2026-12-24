/** Registering and editing. A page and not a dialog, so that Escape and back do not discard what was typed. */
import { Form } from "@base-ui/react/form";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "../../../common/Button";
import { longDate, today } from "../../../common/dates";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { birthDate, showPhone } from "../../../shared/validation";
import { changesOf, isMinor, type Patient, type PatientDraft, samePhone, StalePatientError } from "../domain";
import { BLANK } from "../registration";
import { createPatient, updatePatient } from "../use-cases";
import { PatientFields, useFocusFirstError } from "./PatientFields";
import { type Invite, RegistrationTools } from "./RegistrationTools";

const EMPTY: Patient = { id: "", ...BLANK };

const LABELS: Record<keyof PatientDraft, string> = {
  name: "Nombre", phone: "Teléfono", email: "Correo", birthDate: "Fecha de nacimiento",
  guardianName: "Tutor", guardianPhone: "Teléfono del tutor",
};
function shown(key: keyof PatientDraft, value: string) {
  if (!value) return "Sin dato";
  if (key === "phone" || key === "guardianPhone") return showPhone(value);
  return key === "birthDate" && z.iso.date().safeParse(value).success ? longDate(value) : value;
}

export function PatientForm({ database, patient, seed, invite, onSetup, list, onDirty, onSaved, onRead, onCancel, onOpen }: {
  database: Database;
  /** Absent when registering. */
  patient?: Patient;
  seed: { name: string; phone: string };
  invite: Invite;
  onSetup: () => void;
  list: Patient[];
  onDirty: (dirty: boolean) => void;
  onSaved: (patient: Patient, stillOpen: boolean) => void;
  /** The stored data turned out to be other than the list's. */
  onRead: (patient: Patient) => void;
  onCancel: () => void;
  onOpen: (id: string) => void;
}) {
  // As it was when the form opened: only what differs from this is sent.
  const [opened, setOpened] = useState(() => patient ?? { ...EMPTY, name: seed.name, phone: seed.phone });
  /** What a save was refused for. */
  const [stale, setStale] = useState<StalePatientError>();
  const [draft, setDraft] = useState<PatientDraft>(() => {
    const { id: _, ...fields } = opened;
    return fields;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Once it had guardian data the fields stay, so they do not vanish while being erased. */
  const [hadGuardian, setHadGuardian] = useState(!!(opened.guardianName || opened.guardianPhone));
  /** Each paste draws the fields anew, so nothing half typed stays in them. */
  const [pasted, setPasted] = useState(0);
  /** A pasted birth date that could not be read, until a valid one is written. */
  const [unreadDate, setUnreadDate] = useState("");
  const busy = useRef(false);
  const alive = useRef(true);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstError(form, errors);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const dirty = Object.keys(changesOf(opened, draft)).length > 0;
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const editing = opened.id !== "";
  const minor = isMinor(draft.birthDate, today());
  const guardian = minor || hadGuardian || !!errors.guardianName || !!errors.guardianPhone;
  const twins = samePhone(list.filter((p) => p.id !== opened.id), draft.phone);

  const bind = (key: keyof PatientDraft) => ({
    name: key,
    value: draft[key],
    autoComplete: "off",
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const { value } = e.target;
      setDraft((d) => ({ ...d, [key]: value }));
      if (key === "guardianName" || key === "guardianPhone") setHadGuardian(true);
      setFailed(false);
      if (key === "birthDate" && birthDate.safeParse(value).success) setUnreadDate("");
    },
  });

  function paste(found: PatientDraft, unread: string) {
    setUnreadDate(unread);
    setDraft(found);
    setHadGuardian(!!(found.guardianName || found.guardianPhone));
    setErrors({});
    setFailed(false);
    setPasted((n) => n + 1);
  }

  async function save() {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setFailed(false);
    setStale(undefined);
    setErrors({});
    try {
      const saved = editing
        ? await updatePatient(database, opened.id, opened, changesOf(opened, draft), today())
        : await createPatient(database, draft, today());
      notify(editing ? "Cambios guardados" : "Paciente guardado");
      onSaved(saved, alive.current);
    } catch (e) {
      // Reversed so that the first message of each field is the one that stays.
      if (e instanceof z.ZodError) setErrors(Object.fromEntries(e.issues.map((i) => [String(i.path[0]), i.message]).reverse()));
      else if (e instanceof StalePatientError) {
        setStale(e);
        // Seen now: saving again writes over it knowingly. What was typed stays.
        setOpened((o) => ({ ...o, ...Object.fromEntries(e.fields.map((k) => [k, e.stored[k]])) }));
        onRead(e.stored);
      } else setFailed(true);
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <Form ref={form} className="patient-form" errors={errors} onFormSubmit={save}>
      <h1 tabIndex={-1}>{editing ? "Editar paciente" : "Nuevo paciente"}</h1>
      {!editing && (
        <RegistrationTools invite={invite} phone={draft.phone} typed={Object.values(draft).some((v) => v.trim())} onSetup={onSetup} onUse={paste} />
      )}
      <div key={pasted}>
        <PatientFields bind={bind} guardian={guardian}
          birthWarning={unreadDate && `No se pudo leer la fecha de nacimiento «${unreadDate}»: escríbela aquí.`} afterPhone={(
          <div role="status">
            {twins.map((t) => (
              <p key={t.id} className="twin">
                Ya está registrado con este teléfono: <a href={`#paciente/${t.id}`} onClick={(e) => { e.preventDefault(); onOpen(t.id); }}>{t.name}</a>
              </p>
            ))}
          </div>
        )} />
      </div>
      {failed && <p role="alert" className="ui-error mt-4">No se pudo guardar y no se cambió nada. Vuelve a intentar.</p>}
      {stale && (
        <div role="alert" className="mt-4">
          <p className="ui-error">{stale.message}</p>
          <p>Ahora dice:</p>
          <ul>{stale.fields.map((k) => <li key={k}>{LABELS[k]}: <b>{shown(k, stale.stored[k])}</b></li>)}</ul>
          <p>Lo que escribiste sigue aquí. Si guardas otra vez, se quedará lo del formulario.</p>
        </div>
      )}
      <div className="form-actions">
        <Button onClick={onCancel}>Cancelar</Button>
        <Button type="submit" variant="solid" disabled={saving}>{saving ? "Guardando…" : editing ? "Guardar cambios" : "Guardar paciente"}</Button>
      </div>
    </Form>
  );
}
