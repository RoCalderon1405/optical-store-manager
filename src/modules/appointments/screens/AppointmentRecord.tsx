/** One appointment: what it says, its status, and the way to move it. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { dayName, timeZone } from "../../../common/dates";
import { Dialog } from "../../../common/Dialog";
import { useSave } from "../../../common/form";
import type { Nav } from "../../../common/nav";
import { notify } from "../../../common/Toast";
import { useRead } from "../../../common/useRead";
import { useToday } from "../../../common/useToday";
import type { Database } from "../../../core/database/connection";
import { StaleError } from "../../../shared/stale";
import { phone, showPhone, whatsappLink } from "../../../shared/validation";
import { contactPhone } from "../../patients/domain";
import type { Store } from "../../store/domain";
import { calendarLink, endOf, reminderText, type Status } from "../domain";
import { findAppointment, type ListedAppointment, updateAppointment } from "../use-cases";
import { InvitationSection, sendAfterSave } from "./Invitations";
import { dayAddress } from "./words";

/** The button that leads to each status, and what is said after. */
const TO: Record<Status, [label: string, done: string]> = {
  Atendida: ["Atendida", "Cambios guardados: cita atendida"],
  "No asistió": ["No asistió", "Cambios guardados: no asistió"],
  Programada: ["Volver a Programada", "Cambios guardados: cita programada"],
  Cancelada: ["Cancelar cita", "Cambios guardados: cita cancelada"],
};

export function AppointmentRecord({ database, store, version, id, nav, onDirty }: {
  database: Database;
  store: Store;
  version: number;
  id: string;
  nav: Nav;
  onDirty: (dirty: boolean) => void;
}) {
  const now = useToday();
  const [changes, setChanges] = useState(0);
  // Neither `version` nor `changes` is used inside: they make it read again.
  const read = useCallback(() => findAppointment(database, id).then((value) => ({ value })), [database, id, version, changes]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, failed, retry } = useRead(read, id);
  const [asking, setAsking] = useState(false);
  const [stale, setStale] = useState("");
  const none = useRef<HTMLFormElement>(null);
  const save = useSave(none, false, onDirty, true);
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = !!data;
  useEffect(() => { if (ready) { window.scrollTo(0, 0); heading.current?.focus(); } }, [ready]);

  const a = data?.value;

  function change(found: ListedAppointment, status: Status) {
    setStale("");
    void save.run(async () => {
      await updateAppointment(database, found.id, found, { status });
      notify(TO[status][1]);
      sendAfterSave(database, found.id);
      setChanges((n) => n + 1);
      setAsking(false);
      // The button that was pressed is gone.
      heading.current?.focus();
    }, (e) => {
      setAsking(false);
      if (!(e instanceof StaleError)) return false;
      setChanges((n) => n + 1);
      setStale(e.message);
      return true;
    });
  }

  if (failed) return (
    <main className="page">
      <p role="alert">No se pudo leer la cita.</p>
      <Button className="mt-4" onClick={retry}>Reintentar</Button>
    </main>
  );
  if (!data) return <main className="page"><p role="status">Cargando…</p></main>;
  if (!a) return (
    <main className="page">
      <h1 ref={heading} tabIndex={-1}>No podemos mostrar esa cita</h1>
      <Button className="mt-4" onClick={() => nav.go("#agenda")}>Ver la agenda</Button>
    </main>
  );

  const to = a.patient && phone.safeParse(contactPhone(a.patient, now)).data;
  const problem = save.failed || Object.values(save.errors)[0] || stale;
  return (
    <main className="page agenda-record">
      <Button variant="text" className="back" onClick={() => nav.leave(dayAddress(a.date, now))}>‹ Volver</Button>
      <h1 ref={heading} tabIndex={-1}>{a.patientName}</h1>
      <p className="agenda-when"><b>{a.start} a {endOf(a)}</b> <span>{dayName(a.date)}</span></p>
      <dl>
        <div><dt>Estado</dt><dd>{a.status}</dd></div>
        <div><dt>Duración</dt><dd>{a.minutes} minutos</dd></div>
        <div><dt>Motivo</dt><dd>{a.reason || "Sin dato"}</dd></div>
      </dl>
      <p className="agenda-links">
        <a href={`#paciente/${a.patientId}`}>Ver ficha del paciente</a>
        <a href={dayAddress(a.date, now)}>Ver ese día</a>
      </p>
      {problem && <p role="alert" className="ui-error mt-4">{problem}</p>}
      <div className="agenda-choices">
        {(["Atendida", "No asistió", "Programada"] as const).filter((s) => s !== a.status).map((s) => (
          <Button key={s} variant={s === "Atendida" ? "solid" : "outline"} disabled={save.saving} onClick={() => change(a, s)}>{TO[s][0]}</Button>
        ))}
        <Button onClick={() => nav.go(`#cita/${a.id}/editar`)}>Editar o mover</Button>
        {a.status !== "Cancelada" && <Button disabled={save.saving} onClick={() => { save.clear(); setStale(""); setAsking(true); }}>{TO.Cancelada[0]}</Button>}
      </div>
      {a.status === "Programada" && (
        <section className="agenda-notice" aria-labelledby="appointment-notice">
          <h2 id="appointment-notice">Avisar al paciente</h2>
          <div className="agenda-choices">
            <a className="ui-button" href={whatsappLink(to, reminderText(a, store))} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
            <a className="ui-button" href={calendarLink(a, store, timeZone())} target="_blank" rel="noopener noreferrer">Agregar a Google Calendar</a>
          </div>
          <p className="ui-hint">{to ? `WhatsApp se abre con el número ${showPhone(to)}.` : "No hay un teléfono: WhatsApp te pedirá elegir el chat."}</p>
          {!store.address && <p className="ui-hint">Agrega la dirección en <a href="#configuracion">Configuración</a> para que vaya en el mensaje.</p>}
        </section>
      )}
      <InvitationSection database={database} appointment={a} version={version} onChanged={() => setChanges((n) => n + 1)} />
      <Dialog open={asking} onClose={() => { if (!save.saving) setAsking(false); }} title="¿Cancelar la cita?" finalFocus={() => heading.current}>
        <p className="mt-3">El horario queda libre. La cita se sigue viendo en la agenda como cancelada.</p>
        <div className="form-actions">
          <Button onClick={() => setAsking(false)} disabled={save.saving}>Volver</Button>
          <Button variant="solid" onClick={() => change(a, "Cancelada")} disabled={save.saving}>{save.saving ? "Guardando…" : "Sí, cancelar"}</Button>
        </div>
      </Dialog>
    </main>
  );
}
