/** Appointments: what is valid to store and which ones take the same time. No database, network or clock. */
import { z } from "zod";
import { dayName } from "../../common/dates";
import { UserError } from "../../shared/errors";
import { collapse, isDate, parser } from "../../shared/validation";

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

/** A Google Calendar event already filled in; opening it needs no permission. The hours are those of `timeZone`. */
export function calendarLink({ date, start, minutes }: Pick<AppointmentData, "date" | "start" | "minutes">, { name, address }: Where, timeZone: string) {
  // In UTC only to add: one that ends at midnight is on the next day.
  const stamp = (plus: number) => new Date(Date.parse(`${date}T${start}:00Z`) + plus * 60_000).toISOString().replace(/[-:]/g, "").slice(0, 15);
  const query = new URLSearchParams({
    action: "TEMPLATE", text: `Cita en ${name ?? "la óptica"}`, dates: `${stamp(0)}/${stamp(minutes)}`, ctz: timeZone,
    ...(address && { location: address }),
  });
  return `https://calendar.google.com/calendar/render?${query}`;
}
