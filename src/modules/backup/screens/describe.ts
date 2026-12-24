/** How a conflict or a failure is put into words. No database, network or clock. */
import { z } from "zod";
import { longDate } from "../../../common/dates";
import { DatabaseError } from "../../../core/database/errors";
import { EncryptionError } from "../../../core/encryption/encryption";
import { showPhone } from "../../../shared/validation";
import { type Conflict, PaymentMismatchError } from "../domain";

export type Kind = "text" | "phone" | "date" | "brand" | "exam" | "password" | "unknown";
type Entry = [label: string, kind: Kind];

export const UNREADABLE = "No se puede mostrar";

const PATIENT_FIELDS: Record<string, Entry> = {
  name: ["Nombre", "text"],
  phone: ["Teléfono", "phone"],
  email: ["Correo", "text"],
  birth_date: ["Fecha de nacimiento", "date"],
  guardian_name: ["Nombre de su mamá, papá o tutor", "text"],
  guardian_phone: ["Teléfono del tutor", "phone"],
};
const SETTINGS: Record<string, Entry> = {
  "store-name": ["Nombre", "text"],
  brand: ["Logo y colores", "brand"],
  "store-phone": ["WhatsApp", "phone"],
  password: ["Contraseña", "password"],
};

/**
 * Only these carry a message written for the person, without data of anyone. For anything else it is
 * not said that nothing changed: it may have failed after merging.
 */
export const messageOf = (e: unknown) =>
  e instanceof EncryptionError || e instanceof PaymentMismatchError || (e instanceof DatabaseError && e.code !== "unexpected")
    ? e.message
    : "Algo falló y no se pudo terminar. Recarga la app, revisa tus datos y vuelve a intentar.";

/** What a key of the backup is about. Without `patientId`, it is something of the store. */
export function subjectOf(key: string): { label: string; kind: Kind; patientId?: string } {
  const [table, id = "", field = ""] = key.split("/");
  if (table === "exam") return { label: "Examen de la vista", kind: "exam", patientId: id };
  const [label, kind] = (table === "patient" ? PATIENT_FIELDS[field] : SETTINGS[id]) ?? ["Otro dato", "unknown" as const];
  return { label, kind, ...(table === "patient" && { patientId: id }) };
}

/** A value that is read as a line of text. Exams and brands are drawn by their own modules. */
export function textOf(kind: Kind, value: string) {
  if (kind === "unknown") return UNREADABLE;
  if (!value) return "Sin dato";
  if (kind === "phone") return showPhone(value);
  if (kind === "date") return z.iso.date().safeParse(value).success ? longDate(value) : UNREADABLE;
  return value;
}

/** The stored name; for someone who is only in the file, the one that comes in the conflicts. */
export function patientName(id: string, patients: { id: string; name: string }[], conflicts: Conflict[]) {
  return patients.find((p) => p.id === id)?.name
    || conflicts.find((c) => c.key === `patient/${id}/name`)?.options.find((o) => o.value)?.value
    || "Paciente";
}
