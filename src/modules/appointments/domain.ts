/** Appointments: what is valid to store and which ones take the same time. No database, network or clock. */
import { z } from "zod";
import { dayName } from "../../common/dates";
import { UserError } from "../../shared/errors";
import { collapse, email, isDate, parser } from "../../shared/validation";

export const STATUSES = ["Programada", "Atendida", "No asistió", "Cancelada"] as const;
export type Status = (typeof STATUSES)[number];
/** `date` is of the store's time zone, `start` is "HH:MM" in 24 hours. It ends on the same day. '' means absent. */
export type AppointmentData = { patientId: string; date: string; start: string; minutes: number; reason: string; status: Status; invite: boolean };
export type Appointment = AppointmentData & { id: string };

export class AppointmentError extends UserError {
  readonly code = "appointment";
}

/* The stored text. The keys are listed so that equal values always give equal text: it is what gets compared and merged. */
export const appointmentData = ({ patientId, date, start, minutes, reason, status, invite }: AppointmentData) =>
  JSON.stringify({ patientId, date, start, minutes, reason, status, invite });

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const sameDay = (a: { start: string; minutes: number }) => toMinutes(a.start) + a.minutes <= 24 * 60;
const PAST_MIDNIGHT = { path: ["minutes"], message: "La cita debe terminar el mismo día" };

export const parseAppointment = parser<AppointmentData>(
  z.object({
    patientId: z.string().min(1), date: z.string().refine(isDate), start: z.string().regex(TIME), minutes: z.int().min(5).max(480),
    reason: z.string(), status: z.enum(STATUSES), invite: z.boolean(),
  }).refine(sameDay),
);

/* What is typed. */

const DURATION = "La duración debe ser de 5 a 480 minutos";
export const newId = z.uuid("No se pudo identificar lo que se iba a guardar");
export const appointmentSchema = z.object({
  patientId: z.string("Elige al paciente").min(1, "Elige al paciente"),
  date: z.string().refine(isDate, "Fecha no válida"),
  start: z.string().regex(TIME, "Hora no válida"),
  minutes: z.int(DURATION).min(5, DURATION).max(480, DURATION),
  reason: z.string().transform(collapse).pipe(z.string().max(200, "Usa 200 caracteres como máximo")).default(""),
  status: z.enum(STATUSES, "Elige el estado"),
  invite: z.boolean().default(false),
}).refine(sameDay, PAST_MIDNIGHT);

/** A new one is always Programada. Its `id` is made when the form opens, so that saving twice does not save two. */
export type AppointmentDraft = Pick<AppointmentData, "patientId" | "date" | "start" | "minutes"> & Partial<Pick<AppointmentData, "reason" | "invite">>;

/* Time. */

/** "24:00" for one that ends at midnight. */
export function endOf({ start, minutes }: Pick<AppointmentData, "start" | "minutes">) {
  const end = toMinutes(start) + minutes;
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

export const takesTime = (status: Status) => status === "Programada" || status === "Atendida";

type Slot = Pick<AppointmentData, "date" | "start" | "minutes" | "status">;
/** One that ends when the other starts does not overlap it. */
export const overlap = (a: Slot, b: Slot) =>
  a.date === b.date && takesTime(a.status) && takesTime(b.status) && a.start < endOf(b) && b.start < endOf(a);

/** The ones that share time with another of the list: a merge can bring them, and they are warned about. */
export const overlapping = <T extends Slot>(list: T[]) => list.filter((a) => list.some((b) => a !== b && overlap(a, b)));

/* Telling the patient. Only the store, when and where: never who it is, why, or anything clinical. */

type Where = { name: string | null; address: string | null };

export function reminderText({ date, start }: Pick<AppointmentData, "date" | "start">, { name, address }: Where) {
  return [
    "Hola.",
    `Te esperamos${name ? ` en ${name}` : ""} el ${dayName(date).toLowerCase()} a las ${start}.`,
    address && `Dirección: ${address.replace(/\.+$/, "")}.`,
    "Si necesitas cambiar tu cita, responde a este mensaje.",
  ].filter(Boolean).join(" ");
}

const eventTitle = (name: string | null) => `Cita en ${name ?? "la óptica"}`;

/** "2026-12-23T10:00:00", `plus` minutes later. In UTC only to add: one that ends at midnight is on the next day. */
const wallTime = (date: string, start: string, plus: number) => new Date(Date.parse(`${date}T${start}:00Z`) + plus * 60_000).toISOString().slice(0, 19);

/** A Google Calendar event already filled in; opening it needs no permission. The hours are those of `timeZone`. */
export function calendarLink({ date, start, minutes }: Pick<AppointmentData, "date" | "start" | "minutes">, { name, address }: Where, timeZone: string) {
  const stamp = (plus: number) => wallTime(date, start, plus).replace(/[-:]/g, "");
  const query = new URLSearchParams({
    action: "TEMPLATE", text: eventTitle(name), dates: `${stamp(0)}/${stamp(minutes)}`, ctz: timeZone,
    ...(address && { location: address }),
  });
  return `https://calendar.google.com/calendar/render?${query}`;
}

/* Invitations: the event in the store's Google Calendar, which Google emails to the patient. */

/** What matters to the patient: a change in any of these is told to them. The store's name and address are not here. */
export type Invitation = { date: string; start: string; minutes: number; timeZone: string; email: string };
export const invitationText = ({ date, start, minutes, timeZone, email }: Invitation) => JSON.stringify([date, start, minutes, timeZone, email]);

/**
 * An event, "none" (the one sent is cancelled) or undefined (Google is left as it is).
 * `sentBefore`: this device sent it, or tried to.
 */
export function wantedInvitation({ date, start, minutes, status, invite }: AppointmentData, mail: string, today: string, sentBefore: boolean) {
  if (date < today || (status !== "Programada" && status !== "Cancelada")) return undefined;
  const to = email.safeParse(mail).data;
  if (status === "Programada" && invite && to) return { date, start, minutes, email: to };
  return sentBefore ? "none" : undefined;
}

export function eventOf({ date, start, minutes, timeZone }: Invitation, { name, address }: Where) {
  const at = (plus: number) => ({ dateTime: wallTime(date, start, plus), timeZone });
  return { summary: eventTitle(name), location: address ?? "", start: at(0), end: at(minutes) };
}

type Event = {
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string };
  attendees?: { email: string; organizer?: boolean }[];
};

/** The organizer may be listed with the others; alone, it is the patient with the store's own address. */
export function guestsOf({ attendees = [] }: Event) {
  const guests = attendees.length > 1 ? attendees.filter((a) => !a.organizer) : attendees;
  return guests.map((a) => a.email.toLowerCase()).sort().join();
}

/** What Google has, to compare. Google may answer in another offset, so the hours are read back in the event's zone. */
export function invitationOfEvent(event: Event, timeZone: string): Invitation | undefined {
  const zone = event.start?.timeZone || timeZone;
  try {
    const clock = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "medium" });
    const wall = (moment = "") => clock.format(new Date(moment)).replace(" ", "T");
    const [from, to] = [wall(event.start?.dateTime), wall(event.end?.dateTime)];
    return { date: from.slice(0, 10), start: from.slice(11, 16), minutes: (Date.parse(`${to}Z`) - Date.parse(`${from}Z`)) / 60_000, timeZone: zone, email: guestsOf(event) };
  } catch {
    // All day, or a zone or a time that cannot be read: it is not what was sent.
    return undefined;
  }
}

/** In place of a fingerprint: the event is cancelled. */
export const CANCELLED = "cancelled";
/** In place of a fingerprint: the data was replaced by a file (worker.ts), so what this device sent is not known. */
export const UNKNOWN = "unknown";
/** Fingerprints: the last one Google confirmed, the one being attempted and the one refused as different. '' is none. */
export type Note = { sent: string; trying: string; different: string };

export const isPending = ({ sent, trying }: Note, wanted: string) => sent !== wanted || (trying !== "" && trying !== wanted);

/**
 * What to do with Google, which has `google` (undefined: no event). It only writes over what this device sent
 * or was sending, so a device with old data does not overwrite a newer invitation; `force` writes anyway.
 */
export function nextStep(wanted: string, { sent, trying }: Note, google: string | undefined, force: boolean) {
  if (google === wanted || (wanted === CANCELLED && google === undefined)) return "note";
  const ours = google === undefined ? sent === "" || sent === CANCELLED || sent === UNKNOWN : google === sent || google === trying;
  if (!ours && !force) return "different";
  if (google === undefined) return "insert";
  return wanted === CANCELLED ? "delete" : "patch";
}
