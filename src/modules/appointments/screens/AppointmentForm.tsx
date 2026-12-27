/** Booking an appointment, or editing and moving one. A page, so that back does not discard what was typed. */
import { Form } from "@base-ui/react/form";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { Checkbox } from "../../../common/Checkbox";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { errorsOf, FormEnd, useSave } from "../../../common/form";
import type { Nav } from "../../../common/nav";
import { PatientPicker } from "../../../common/PatientPicker";
import { Select } from "../../../common/Select";
import { StaleNotice } from "../../../common/StaleNotice";
import { notify } from "../../../common/Toast";
import { useOpened } from "../../../common/useOpened";
import { useRead } from "../../../common/useRead";
import { useToday } from "../../../common/useToday";
import type { Database } from "../../../core/database/connection";
import { isConfigured } from "../../../core/google/auth";
import { email } from "../../../shared/validation";
import { type Patient, searchPatients } from "../../patients/domain";
import { listPatients } from "../../patients/use-cases";
import { type Appointment, appointmentData, appointmentSchema } from "../domain";
import { createAppointment, findAppointment, updateAppointment } from "../use-cases";
import { AppointmentValue } from "./AppointmentValue";
import { sendAfterSave } from "./Invitations";

const DURATIONS = [15, 20, 30, 45, 60, 90];

type Props = {
  database: Database;
  version: number;
  /** The one being edited; absent when booking. */
  id?: string;
  /** What a new one starts with. */
  patientId?: string;
  date?: string;
  nav: Nav;
  onDirty: (dirty: boolean) => void;
};

/** Reads what the form needs before it opens: it starts from what is stored. */
export function AppointmentForm(props: Props) {
  const { database, version, id } = props;
  const [again, setAgain] = useState(0);
  // Neither `version` nor `again` is used inside: they make it read again.
  const read = useCallback(
    () => Promise.all([listPatients(database), id ? findAppointment(database, id) : undefined]).then(([patients, appointment]) => ({ patients, appointment })),
    [database, id, version, again], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const { data, failed, retry } = useRead(read, id ?? "");
  if (failed) return (
    <main className="page">
      <p role="alert">No se pudo abrir el formulario.</p>
      <Button className="mt-4" onClick={retry}>Reintentar</Button>
    </main>
  );
  if (!data) return <main className="page"><p role="status">Cargando…</p></main>;
  if (id && !data.appointment) return (
    <main className="page">
      <h1 tabIndex={-1}>No podemos mostrar esa cita</h1>
      <Button className="mt-4" onClick={() => props.nav.go("#agenda")}>Ver la agenda</Button>
    </main>
  );
  return <Fields {...props} patients={data.patients} appointment={data.appointment} onRead={async () => setAgain((n) => n + 1)} />;
}

/** As it is in the fields. `invite` is null in a new one until the person touches it: it follows the patient. */
const typed = (a: Appointment) => ({ patientId: a.patientId, date: a.date, start: a.start, minutes: a.minutes, reason: a.reason, invite: a.invite as boolean | null });

function Fields({ database, patients, appointment, patientId, date, nav, onDirty, onRead }: Props & { patients: Patient[]; appointment?: Appointment; onRead: () => Promise<void> }) {
  // Made when the form opens: saving it twice books one.
  const [newId] = useState(() => crypto.randomUUID());
  const { opened, draft, setDraft, dirty, stale, forget, refused } = useOpened({
    current: appointment, data: appointmentData, typed, onRead,
    blank: () => ({ patientId: patients.some((p) => p.id === patientId) ? patientId! : "", date: date ?? today(), start: "", minutes: 30, reason: "", invite: null as boolean | null }),
    read: (before) => findAppointment(database, before.id),
  });
  const form = useRef<HTMLFormElement>(null);
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, dirty, onDirty);
  const now = useToday();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { window.scrollTo(0, 0); heading.current?.focus(); }, []);

  const set = (change: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...change }));
  const bind = (key: "date" | "start" | "reason") => ({
    name: key, value: draft[key], autoComplete: "off", onChange: (e: ChangeEvent<HTMLInputElement>) => set({ [key]: e.target.value }),
  });
  const hasEmail = email.safeParse(patients.find((p) => p.id === draft.patientId)?.email).success;
  // A stored one stays as it is until the person changes it, even without an email or without Google.
  const invite = opened ? draft.invite ?? opened.invite : isConfigured() && hasEmail && (draft.invite ?? true);
  const durations = [...new Set([...DURATIONS, draft.minutes])].sort((a, b) => a - b);

  function save() {
    const value = { ...draft, invite };
    const found = errorsOf(appointmentSchema.safeParse({ ...value, status: "Programada" }).error);
    if (!draft.date) found.date = "Escribe la fecha";
    if (!draft.start) found.start = "Escribe la hora de inicio";
    if (Object.keys(found).length) return setErrors(found);
    forget();
    void run(async () => {
      // The status stays as it is stored.
      const saved = opened ? await updateAppointment(database, opened.id, opened, value) : await createAppointment(database, { ...value, id: newId });
      notify(opened ? "Cambios guardados" : "Cita guardada");
      // Not awaited: saving never waits for Google.
      sendAfterSave(database, saved.id);
      // If the form is already gone, the unsaved flag belongs to whatever is open now.
      if (!alive.current) return;
      onDirty(false);
      if (opened) nav.saved(`#cita/${saved.id}`);
      else nav.replace(`#cita/${saved.id}`);
    }, refused);
  }

  const nameOf = (id: string) => patients.find((p) => p.id === id)?.name;
  return (
    <main className="page">
      <Form ref={form} className="appointment-form" errors={errors} onFormSubmit={save} onChange={clear}>
        <h1 ref={heading} tabIndex={-1}>{opened ? "Editar cita" : "Nueva cita"}</h1>
        <PatientPicker title="Paciente" value={draft.patientId || null} name={nameOf(draft.patientId)} find={(text) => searchPatients(text, patients)}
          onPick={(picked) => { set({ patientId: picked ?? "" }); clear(); }} none="Nadie coincide. Regístralo en «Pacientes»." />
        <Field {...bind("date")} label="Fecha" type="date" warning={draft.date && draft.date < now ? "Esa fecha ya pasó." : undefined} />
        <Field {...bind("start")} label="Hora de inicio" type="time" />
        <div className="ui-field">
          <span className="label" aria-hidden="true">Duración</span>
          <Select label="Duración" value={String(draft.minutes)} options={durations.map((m) => ({ value: String(m), label: `${m} minutos` }))}
            onValueChange={(v) => { set({ minutes: Number(v) }); clear(); }} />
          {errors.minutes && <p role="alert" className="ui-error">{errors.minutes}</p>}
        </div>
        <Field {...bind("reason")} label="Motivo (opcional)" hint="Se queda en la app: nunca se envía." />
        {isConfigured() && (
          <div className="mt-4">
            <Checkbox label="Enviar invitación por correo" checked={invite} disabled={!hasEmail && !invite} aria-describedby="invite-hint"
              onChange={(e) => set({ invite: e.target.checked })} />
            <p id="invite-hint" className="ui-hint">
              {hasEmail ? "El correo solo dice la óptica, la fecha, la hora y la dirección; nunca el motivo."
                : draft.patientId ? "El paciente no tiene un correo válido: agrégalo en su ficha." : "Elige primero al paciente."}
            </p>
          </div>
        )}
        {stale && (
          <StaleNotice message={stale.message}>
            <p>Paciente: <b>{nameOf(stale.now.patientId) ?? "Paciente"}</b></p>
            <AppointmentValue value={appointmentData(stale.now)} />
          </StaleNotice>
        )}
        <FormEnd errors={errors} failed={failed} saving={saving} label={opened ? "Guardar cambios" : "Guardar cita"} onCancel={() => nav.guard(() => nav.leave(opened ? `#cita/${opened.id}` : "#agenda"))} />
      </Form>
    </main>
  );
}
