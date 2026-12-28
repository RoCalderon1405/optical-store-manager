/**
 * Booking, moving and changing the status of appointments. None is deleted. Each action is one transaction.
 * A new one takes the id that the form created: saving it again with the same data succeeds without writing,
 * and with other data fails.
 * Invitations are sent apart: saving never depends on Google. They need the store's saved time zone: the device's
 * would tell the patient another hour.
 */
import type { Database, Transaction } from "../../core/database/connection";
import { GoogleError } from "../../core/google/auth";
import { email } from "../../shared/validation";
import type { Calendar, CalendarEvent } from "../../core/google/calendar";
import type { Patient } from "../patients/domain";
import { findPatient, hasPatient } from "../patients/use-cases";
import { readStore } from "../store/use-cases";
import {
  type Appointment, type AppointmentData, appointmentData, type AppointmentDraft, AppointmentError, appointmentSchema, CANCELLED, endOf,
  eventOf, guestsOf, invitationOfEvent, invitationText, isPending, newId, nextStep, type Note, overlap, takesTime, UNKNOWN, wantedInvitation,
} from "./domain";
import { appointments, readAppointmentRow, readAppointmentRows, readNote, writeNote } from "./repository";

export type ListedAppointment = Appointment & { patientName: string };

const REPEATED = "Esto ya se había guardado con otros datos; no se guardó nada. Vuelve a abrirlo y revísalo.";
const read = async (tx: Transaction) => appointments.readable(await readAppointmentRows(tx));

async function checkPatient(tx: Transaction, id: string) {
  if (!(await hasPatient(tx, id))) throw new AppointmentError("No se encontró a ese paciente; no se guardó nada.");
}

/** Inside the transaction that writes, so two saves at once cannot both take the time. It says the time, never who. */
async function checkFree(tx: Transaction, value: AppointmentData, id: string) {
  const taken = (await read(tx)).values.find((other) => other.id !== id && overlap(value, other));
  if (taken) throw new AppointmentError(`Ese horario se encima con otra cita de ${taken.start} a ${endOf(taken)}; no se guardó nada.`);
}

export function createAppointment(database: Database, draft: AppointmentDraft & { id: string }): Promise<Appointment> {
  return database.db.transaction(async (tx) => {
    const id = newId.parse(draft.id);
    const value: AppointmentData = appointmentSchema.parse({ ...draft, status: "Programada" });
    const data = appointmentData(value);
    const stored = await readAppointmentRow(tx, id);
    if (stored) {
      if (stored.data !== data) throw new AppointmentError(REPEATED);
      return { ...value, id };
    }
    await checkPatient(tx, value.patientId);
    await checkFree(tx, value, id);
    await appointments.insert(tx, { id, data });
    return { ...value, id };
  });
}

/**
 * Also how one is moved or gets another status. `opened` is the appointment as the screen showed it. The time is
 * checked only when it moves or takes time again: one that a merge left overlapping can still be marked or corrected.
 */
export function updateAppointment(database: Database, id: string, opened: AppointmentData, changes: Partial<AppointmentData>): Promise<Appointment> {
  return database.db.transaction(async (tx) => {
    const { found, replace } = await appointments.open(tx, id, opened);
    const value: AppointmentData = appointmentSchema.parse({ ...found, ...changes });
    if (value.patientId !== found.patientId) await checkPatient(tx, value.patientId);
    const moved = value.date !== found.date || value.start !== found.start || value.minutes !== found.minutes;
    if (takesTime(value.status) && (moved || !takesTime(found.status))) await checkFree(tx, value, id);
    await replace(value);
    return { ...value, id };
  });
}

const listed = async (tx: Transaction, a: Appointment): Promise<ListedAppointment> =>
  ({ ...a, patientName: (await findPatient(tx, a.patientId))?.name ?? "Paciente" });

/** Those from `from` to `to`, both included, in order. `unreadable` counts the damaged ones of any date. For whoever has its own transaction. */
export async function readAppointments(tx: Transaction, from: string, to: string) {
  const { values, unreadable } = await read(tx);
  const shown = values
    .filter((a) => a.date >= from && a.date <= to)
    .sort((a, b) => `${a.date} ${a.start} ${a.id}`.localeCompare(`${b.date} ${b.start} ${b.id}`));
  const named: ListedAppointment[] = [];
  // Only the patients of the range: there may be thousands.
  for (const a of shown) named.push(await listed(tx, a));
  return { values: named, unreadable };
}

export const listAppointments = (database: Database, from: string, to: string) => database.db.transaction((tx) => readAppointments(tx, from, to));

/** With its patient, to reach them. Nothing when there is none with that id or it cannot be read. */
export function findAppointment(database: Database, id: string): Promise<(ListedAppointment & { patient?: Patient }) | undefined> {
  return database.db.transaction(async (tx) => {
    const row = await readAppointmentRow(tx, id);
    const [value] = row ? appointments.readable([row]).values : [];
    if (!value) return undefined;
    const patient = await findPatient(tx, value.patientId);
    return { ...value, patientName: patient?.name ?? "Paciente", patient };
  });
}

/* Invitations through Google Calendar. */

/** `today` is the store's. */
type When = { today: string };
type Sending = When & { database: Database; calendar: Calendar };
/** "current": Google already had it, nobody was emailed. "different": it was changed elsewhere and nothing was written. */
export type Sent = "sent" | "current" | "different" | "nothing";

/** Only a hash is kept: the text carries the patient's email. */
async function fingerprint(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** '' when none was chosen. */
const zoneOf = async (tx: Transaction) => (await readStore(tx)).timeZone ?? "";

/** What is left to tell Google about an appointment; nothing when there is nothing. Without a zone, an invitation stays pending. */
async function due(tx: Transaction, a: Appointment, { today }: When, timeZone: string) {
  const note = await readNote(tx, a.id);
  const patient = await findPatient(tx, a.patientId);
  const wanted = wantedInvitation(a, patient?.email ?? "", today, !!(note.sent || note.trying));
  if (!wanted) return undefined;
  const invitation = wanted === "none" ? undefined : { ...wanted, timeZone };
  const print = invitation ? await fingerprint(invitationText(invitation)) : CANCELLED;
  return isPending(note, print) ? { note, invitation, print } : undefined;
}

/** What can be sent now: nothing without the store's zone, not even a cancellation. */
async function sendable(tx: Transaction, id: string, when: When) {
  const store = await readStore(tx);
  if (!store.timeZone) return undefined;
  const row = await readAppointmentRow(tx, id);
  const [a] = row ? appointments.readable([row]).values : [];
  const found = a && (await due(tx, a, when, store.timeZone));
  return found && { ...found, store, timeZone: store.timeZone };
}

async function printOfEvent(event: CalendarEvent, timeZone: string) {
  if (event.status === "cancelled") return CANCELLED;
  const found = invitationOfEvent(event, timeZone);
  return fingerprint(found ? invitationText(found) : "");
}

const settled = (print: string): Note => ({ sent: print, trying: "", different: "" });

async function send({ database, calendar, ...when }: Sending, id: string, force: boolean): Promise<Sent> {
  const eventId = id.replaceAll("-", "");
  // Twice: the second when the event changed between reading and writing it.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!(await database.db.transaction((tx) => sendable(tx, id, when)))) return "nothing";
    const event = await calendar.get(eventId);
    // Read again: the appointment may have changed while Google answered. What is being tried is noted before writing.
    const step = await database.db.transaction(async (tx) => {
      const found = await sendable(tx, id, when);
      if (!found) return undefined;
      const { note, print } = found;
      const google = event && (await printOfEvent(event, found.timeZone));
      const action = nextStep(print, note, google, force);
      if (action === "note") await writeNote(tx, id, settled(print));
      else if (action === "different") await writeNote(tx, id, { ...note, different: print });
      else {
        // What Google showed of our own counts as confirmed, or a failure now would leave it unrecognised.
        const sent = google && (google === note.sent || google === note.trying) ? google : note.sent;
        await writeNote(tx, id, { sent, trying: print, different: "" });
      }
      return { ...found, action };
    });
    if (!step) return "nothing";
    const { action, invitation, print, store } = step;
    if (action === "note") return "current";
    if (action === "different") return "different";

    let written: boolean;
    if (!invitation) written = await calendar.delete(eventId, event!.etag);
    else {
      const body = eventOf(invitation, store);
      const attendees = [{ email: invitation.email }];
      written = action === "insert"
        ? await calendar.insert({ id: eventId, ...body, attendees })
        // The guests only when the email changed: sending them again would lose the patient's answer.
        : await calendar.patch(eventId, { ...body, status: "confirmed", ...(guestsOf(event!) !== invitation.email && { attendees }) }, event!.etag);
    }
    if (written) {
      await database.db.transaction((tx) => writeNote(tx, id, settled(print)));
      return "sent";
    }
  }
  throw new GoogleError("failure", "La invitación cambió en Google mientras se enviaba. Inténtalo de nuevo.");
}

/** One at a time, so that two clicks do not email twice. */
let sending: Promise<unknown> = Promise.resolve();

/** `force` writes what is here over a "different" event. Fails with a `GoogleError`; what is left stays pending. */
export function sendInvitation(context: Sending, id: string, { force = false } = {}): Promise<Sent> {
  const result = sending.then(() => send(context, id, force));
  sending = result.catch(() => {});
  return result;
}

export type InvitationStatus = {
  /** "none": nothing was asked of Google and there is nothing to tell it. "cancelled": the cancellation is there. */
  state: "pending" | "different" | "sent" | "cancelled" | "none";
  /** What sending would tell the patient. */
  kind?: "invitation" | "change" | "cancellation";
  /** Scheduled and not past, without invitation: it can be asked for. */
  canAsk: boolean;
  /** Asked for, but the patient has no valid email. */
  noEmail: boolean;
  /** The store has no time zone chosen: nothing can be sent. */
  noZone: boolean;
  /** The data came from a file: what Google has is not known until it is asked. */
  unknown?: boolean;
};

/** Of one appointment, as far as this device knows. Nothing when there is no such appointment. */
export function invitationStatus(database: Database, id: string, when: When): Promise<InvitationStatus | undefined> {
  return database.db.transaction(async (tx) => {
    const row = await readAppointmentRow(tx, id);
    const [a] = row ? appointments.readable([row]).values : [];
    if (!a) return undefined;
    const mail = (await findPatient(tx, a.patientId))?.email ?? "";
    const valid = email.safeParse(mail).success;
    const open = a.status === "Programada" && a.date >= when.today;
    const zone = await zoneOf(tx);
    const asking = { canAsk: open && !a.invite && valid, noEmail: open && a.invite && !valid, noZone: !zone };
    const pending = await due(tx, a, when, zone);
    if (pending) {
      const { note, invitation, print } = pending;
      return {
        ...asking,
        state: zone && note.different === print ? "different" : "pending",
        unknown: note.sent === UNKNOWN,
        kind: !invitation ? "cancellation" : note.sent && note.sent !== CANCELLED && note.sent !== UNKNOWN ? "change" : "invitation",
      };
    }
    const note = await readNote(tx, id);
    const wanted = wantedInvitation(a, mail, when.today, !!(note.sent || note.trying));
    return { ...asking, state: wanted === undefined ? "none" : wanted === "none" ? "cancelled" : "sent" };
  });
}

export type PendingInvitation = ListedAppointment & { state: "pending" | "different"; noZone: boolean };

/** Every one from `today` on that is left to send or to look at. For whoever has its own transaction. */
export async function readInvitations(tx: Transaction, when: When) {
  const zone = await zoneOf(tx);
  const found: PendingInvitation[] = [];
  for (const a of (await readAppointments(tx, when.today, "9999-12-31")).values) {
    const pending = await due(tx, a, when, zone);
    if (pending) found.push({ ...a, state: zone && pending.note.different === pending.print ? "different" : "pending", noZone: !zone });
  }
  return found;
}

export const listInvitations = (database: Database, when: When) => database.db.transaction((tx) => readInvitations(tx, when));

/** Without permission or connection, the others would fail the same way. */
const STOPS = new Set(["expired", "scope-missing", "denied", "not-configured", "offline", "timeout"]);

/** Every pending one. A failure of one does not stop the others, unless it is of permission or connection. */
export async function sendInvitations(context: Sending) {
  const counts = { sent: 0, current: 0, different: 0, failed: 0 };
  const messages = new Set<string>();
  for (const { id } of await listInvitations(context.database, context)) {
    try {
      const result = await sendInvitation(context, id);
      if (result !== "nothing") counts[result]++;
    } catch (e) {
      counts.failed++;
      messages.add(e instanceof GoogleError ? e.message : "No se pudo enviar una invitación.");
      if (e instanceof GoogleError && STOPS.has(e.code)) break;
    }
  }
  return { ...counts, messages: [...messages] };
}
