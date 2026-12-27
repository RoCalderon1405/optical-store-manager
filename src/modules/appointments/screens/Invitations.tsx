/**
 * Invitations by email, through the store's Google Calendar: the state of one in its record, the pending ones in the
 * agenda and sending right after saving. Google's window only opens from a button that says so.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../../../common/Button";
import { longDate, today } from "../../../common/dates";
import { Dialog } from "../../../common/Dialog";
import { notify } from "../../../common/Toast";
import { useRead } from "../../../common/useRead";
import { useToday } from "../../../common/useToday";
import type { Database } from "../../../core/database/connection";
import { CALENDAR_SCOPE, GoogleError, hasPermission, isConfigured, signIn } from "../../../core/google/auth";
import { createCalendar } from "../../../core/google/calendar";
import { UserError } from "../../../shared/errors";
import type { Appointment } from "../domain";
import { type InvitationStatus, invitationStatus, listInvitations, sendInvitation, sendInvitations, updateAppointment } from "../use-cases";

const calendar = createCalendar();
const context = (database: Database) => ({ database, calendar, today: today() });
const messageOf = (e: unknown) => (e instanceof GoogleError || e instanceof UserError ? e.message : "No se pudo enviar la invitación.");
const permitted = () => hasPermission(CALENDAR_SCOPE);

/* What is being sent or failed, by appointment: it goes on after the screen that started it is left. */
const runs = new Map<string, { running?: boolean; error?: string }>();
const listeners = new Set<() => void>();
let changes = 0;
const changed = () => { changes++; listeners.forEach((listener) => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => void listeners.delete(listener); };
/** Renders again, and gives a new number, when something starts or ends being sent. */
const useSends = () => useSyncExternalStore(subscribe, () => changes);

async function send(database: Database, id: string, force = false) {
  runs.set(id, { running: true });
  changed();
  try {
    const result = await sendInvitation(context(database), id, { force });
    runs.delete(id);
    return result;
  } catch (e) {
    runs.set(id, { error: messageOf(e) });
    throw e;
  } finally {
    changed();
  }
}

/** With permission it goes now; without it, it stays pending and visible. It never fails: what failed is told and shown in the record. */
export function sendAfterSave(database: Database, id: string) {
  runs.delete(id);
  if (!isConfigured() || !permitted()) return;
  send(database, id).then(
    (result) => {
      if (result === "sent") notify("Se envió el correo al paciente");
      else if (result === "different") notify("La invitación necesita revisión");
    },
    () => notify("La cita se guardó, pero no se pudo enviar la invitación"),
  );
}

/** Asking Google for permission from a click. `alive` says whether the screen is still there. */
function useConnect(failed: (message: string) => void) {
  const [signing, setSigning] = useState<AbortController>();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Leaving or locking closes the Google window.
  useEffect(() => () => signing?.abort(), [signing]);

  /** Runs `action` now, or once the permission is given. Call it directly from the click. */
  function connect(action: () => void) {
    if (permitted()) return action();
    const stop = new AbortController();
    // Nothing is awaited before this: the browser would block the window.
    const permission = signIn(CALENDAR_SCOPE, { signal: stop.signal });
    setSigning(stop);
    permission.then(
      () => {
        if (!alive.current) return;
        setSigning(undefined);
        action();
      },
      (e: unknown) => {
        if (!alive.current) return;
        setSigning(undefined);
        failed(messageOf(e));
      },
    );
  }
  return { signing, connect, alive };
}

const WAITING = "Completa el permiso en la ventana de Google.";
const WHAT = { invitation: "invitación", change: "cambio", cancellation: "cancelación" };

const NoZone = () => <p>Para enviar invitaciones, elige la zona horaria de la óptica en <a href="#configuracion">Configuración</a>.</p>;

function describe({ state, kind, canAsk, noEmail, unknown }: InvitationStatus) {
  if (state === "different") return "El evento en Google Calendar no es el que envió este dispositivo: se cambió allá o desde otro dispositivo. No se cambió nada.";
  if (state === "pending" && unknown && kind === "invitation") return "Se recuperaron datos anteriores: falta comprobar la invitación en Google Calendar.";
  if (state === "pending") return kind === "invitation" ? "Este dispositivo todavía no ha enviado la invitación." : `Falta enviar ${kind === "change" ? "el cambio" : "la cancelación"}.`;
  if (state === "sent") return "Google Calendar ya tiene esta invitación.";
  if (noEmail) return "Falta un correo válido del paciente para enviar la invitación.";
  if (state === "cancelled") return "La cancelación ya está en Google Calendar.";
  return canAsk ? "No se ha pedido enviar invitación." : "No se pidió invitación y el paciente no tiene un correo válido.";
}

export function InvitationSection(props: { database: Database; appointment: Appointment; version: number; onChanged: () => void }) {
  return isConfigured() ? <OneInvitation {...props} /> : null;
}

function OneInvitation({ database, appointment, version, onChanged }: Parameters<typeof InvitationSection>[0]) {
  const { id } = appointment;
  const sends = useSends();
  const now = useToday();
  // `appointment`, `version`, `sends` and `now` are not used inside: they make it read again.
  const read = useCallback(() => invitationStatus(database, id, context(database)), [database, id, appointment, version, sends, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, failed, retry } = useRead(read, id);
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState(false);
  const confirmed = useRef(false);
  const line = useRef<HTMLParagraphElement>(null);
  const { signing, connect, alive } = useConnect(setProblem);
  const run = runs.get(id);

  if (failed) return <p role="alert" className="ui-error mt-4">No se pudo revisar la invitación. <Button onClick={retry}>Reintentar</Button></p>;
  if (!data) return null;
  const { state, kind, canAsk, noEmail, noZone } = data;
  // Past, attended or never asked for: there is nothing to say.
  if (state === "none" && !canAsk && !noEmail && !(appointment.status === "Programada" && appointment.date >= now)) return null;
  const left = state === "pending" || state === "different";
  // With something left to send, the button sends that: it must not turn the invitation back on.
  const ask = canAsk && !left;

  async function go(force: boolean) {
    try {
      // Asked for here: stored first, so that it stays pending if sending fails.
      if (ask) {
        await updateAppointment(database, id, appointment, { invite: true });
        if (alive.current) onChanged();
      }
    } catch (e) {
      if (!alive.current) return;
      setProblem(messageOf(e));
      return onChanged();
    }
    // What failed stays in `runs`.
    await send(database, id, force).catch(() => {});
  }
  function press(force = false) {
    setProblem("");
    runs.delete(id);
    // The button goes away: the focus stays on what says how it went.
    line.current?.focus();
    connect(() => void go(force));
  }

  const error = problem || (left || ask ? run?.error : undefined);
  const label = ask ? WHAT.invitation : WHAT[kind ?? "invitation"];
  return (
    <section className="agenda-notice" aria-labelledby="appointment-invitation">
      <h2 id="appointment-invitation">Invitación por correo</h2>
      <p ref={line} tabIndex={-1} role="status">{signing ? WAITING : run?.running && left ? "Enviando…" : describe(data)}</p>
      {noEmail && <p><a href={`#paciente/${appointment.patientId}`}>Agregar el correo en su ficha</a></p>}
      {error && <p role="alert" className="ui-error">{error}</p>}
      {signing ? <Button onClick={() => signing.abort()}>Cancelar</Button> : !run?.running && (
        noZone && (left || ask) ? <NoZone />
          : state === "different" ? <Button onClick={() => { confirmed.current = false; setAsking(true); }}>Reemplazar en Google</Button>
          : (state === "pending" || ask) && (
            <Button variant="solid" onClick={() => press()}>{permitted() ? `Enviar ${label}` : `Conectar con Google y enviar ${label}`}</Button>
          )
      )}
      <Dialog open={asking} onClose={() => setAsking(false)} title="¿Reemplazar en Google?" finalFocus={() => (confirmed.current ? line.current : true)}>
        <p className="mt-3">{kind === "cancellation" ? "Se cancelará el evento en Google Calendar" : "Lo que hay en Google Calendar se reemplazará por esta cita"} y el paciente recibirá un correo.</p>
        <p className="mt-3">Si la cita se cambió en otro dispositivo, primero sincroniza con «Buscar cambios» en Respaldo.</p>
        <div className="form-actions">
          <Button onClick={() => setAsking(false)}>Volver</Button>
          <Button variant="solid" onClick={() => { confirmed.current = true; setAsking(false); press(true); }}>{`${permitted() ? "Sí, " : "Conectar con Google y "}${kind === "cancellation" ? "cancelar el evento" : "reemplazar"}`}</Button>
        </div>
      </Dialog>
    </section>
  );
}

const invitations = (n: number) => (n === 1 ? "1 invitación" : `${n} invitaciones`);

function summary({ sent, current, different, failed, messages }: Awaited<ReturnType<typeof sendInvitations>>) {
  return [
    sent && `${sent === 1 ? "Se envió" : "Se enviaron"} ${invitations(sent)}.`,
    current && `${invitations(current)} ya ${current === 1 ? "estaba" : "estaban"} en Google: no se envió otro correo.`,
    failed && `No se ${failed === 1 ? "pudo" : "pudieron"} enviar ${invitations(failed)}. ${messages.join(" ")}`,
    different && `${invitations(different)} por revisar: no se cambió nada.`,
  ].filter(Boolean).join(" ") || "No había nada por enviar.";
}

/** In the agenda: every invitation from today on that is left to send or to look at. */
export function PendingInvitations(props: { database: Database; version: number }) {
  return isConfigured() ? <Pending {...props} /> : null;
}

function Pending({ database, version }: { database: Database; version: number }) {
  const sends = useSends();
  const now = useToday();
  // `version`, `sends` and `now` are not used inside: they make it read again.
  const read = useCallback(() => listInvitations(database, context(database)), [database, version, sends, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, failed, retry } = useRead(read, database);
  const [result, setResult] = useState<{ text: string; error?: boolean }>();
  const [sending, setSending] = useState(false);
  const line = useRef<HTMLParagraphElement>(null);
  const { signing, connect, alive } = useConnect((text) => setResult({ text, error: true }));

  const pending = (data ?? []).filter((a) => a.state === "pending" && !runs.get(a.id)?.running).length;
  const different = (data ?? []).filter((a) => a.state === "different");
  const noZone = !!data?.[0]?.noZone;

  async function sendAll() {
    setSending(true);
    const said = await sendInvitations(context(database)).then(
      (counts) => ({ text: summary(counts), error: counts.failed > 0 }),
      (e: unknown) => ({ text: messageOf(e), error: true }),
    );
    changed();
    if (!alive.current) return;
    setSending(false);
    setResult(said);
  }
  function press() {
    setResult(undefined);
    line.current?.focus();
    connect(() => void sendAll());
  }

  return (
    <div className="agenda-invitations">
      {failed && <p role="alert" className="ui-error">No se pudieron revisar las invitaciones. <Button onClick={retry}>Reintentar</Button></p>}
      <p>{pending > 0 && <b>{invitations(pending)} por enviar</b>}</p>
      <p ref={line} tabIndex={-1} role={result?.error ? "alert" : "status"} className={result?.error ? "ui-error" : undefined}>
        {signing ? WAITING : sending ? "Enviando…" : result?.text}
      </p>
      {signing ? <Button onClick={() => signing.abort()}>Cancelar</Button> : pending > 0 && !sending && (noZone ? <NoZone /> : (
        <>
          <Button variant="solid" onClick={press}>{permitted() ? "Enviar invitaciones" : "Conectar con Google y enviar"}</Button>
          <p className="ui-hint">Si otro dispositivo ya {pending === 1 ? "la" : "las"} envió, no se repite el correo.</p>
        </>
      ))}
      {different.length > 0 && (
        <div>
          <p><b>{invitations(different.length)} por revisar</b>: Google Calendar no coincide con este dispositivo.</p>
          <ul>
            {different.map((a) => <li key={a.id}><a href={`#cita/${a.id}`}>{a.patientName}, {longDate(a.date)}, {a.start}</a></li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
