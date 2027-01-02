/** How a conflict or a failure is put into words. No database, network or clock. */
import { z } from "zod";
import { longDate } from "../../../common/dates";
import { DatabaseError } from "../../../core/database/errors";
import { EncryptionError } from "../../../core/encryption/encryption";
import { GoogleError } from "../../../core/google/auth";
import { showPhone } from "../../../shared/validation";
import { FEE_METHODS, parseFees, parseReview } from "../../sales/domain";
import { TIME_ZONES } from "../../store/domain";
import { type Conflict, RowMismatchError } from "../domain";

export type Kind = "text" | "phone" | "date" | "brand" | "exam" | "product" | "progress" | "review" | "expense" | "fixed" | "appointment" | "fees" | "timeZone" | "password" | "unknown";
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
  "store-time-zone": ["Zona horaria", "timeZone"],
  "store-address": ["Dirección de la óptica", "text"],
  password: ["Contraseña", "password"],
  "payment-fees": ["Comisiones por método de pago", "fees"],
};

/**
 * Only these carry a message written for the person, without data of anyone. For anything else it is
 * not said that nothing changed: it may have failed after merging.
 */
export const messageOf = (e: unknown) =>
  e instanceof EncryptionError || e instanceof RowMismatchError || e instanceof GoogleError || (e instanceof DatabaseError && e.code !== "unexpected")
    ? e.message
    : "Algo falló y no se pudo terminar. Recarga la app, revisa tus datos y vuelve a intentar.";

/** What a key of the backup is about. Without `patientId`, it is something of the store. */
export function subjectOf(key: string): { label: string; kind: Kind; patientId?: string } {
  const [table, id = "", field = ""] = key.split("/");
  if (table === "exam") return { label: "Examen de la vista", kind: "exam", patientId: id };
  if (table === "product") return { label: "Producto del inventario", kind: "product" };
  if (table === "sale_progress") return { label: "Avance de una venta", kind: "progress" };
  if (table === "return_review") return { label: "Devolución posiblemente repetida", kind: "review" };
  if (table === "expense") return { label: "Gasto", kind: "expense" };
  if (table === "fixed_expense") return { label: "Gasto fijo", kind: "fixed" };
  if (table === "appointment") return { label: "Cita", kind: "appointment" };
  const [label, kind] = (table === "patient" ? PATIENT_FIELDS[field] : SETTINGS[id]) ?? ["Otro dato", "unknown" as const];
  return { label, kind, ...(table === "patient" && { patientId: id }) };
}

/** A return of a sale this device does not have yet: there is no folio nor patient to choose by. */
export const unknownSale = (kind: Kind, found: boolean) =>
  kind === "review" && !found ? "Esa venta todavía no está en este dispositivo. Cancela y responde en uno de los que ya la tienen." : undefined;

/** A value that is read as a line of text. Exams, products, sales, expenses, appointments and brands are drawn by their own modules. */
export function textOf(kind: Kind, value: string) {
  if (kind === "unknown") return UNREADABLE;
  if (!value) return kind === "timeZone" ? "La de este dispositivo" : "Sin dato";
  if (kind === "timeZone") return TIME_ZONES.find((z) => z.value === value)?.label ?? UNREADABLE;
  if (kind === "review") {
    const review = parseReview(value);
    return review ? (review.voided ? "Anularla: está repetida" : "Contarla: son dos distintas") : UNREADABLE;
  }
  if (kind === "phone") return showPhone(value);
  if (kind === "date") return z.iso.date().safeParse(value).success ? longDate(value) : UNREADABLE;
  if (kind === "fees") {
    const fees = parseFees(value);
    return FEE_METHODS.map((method) => `${method}: ${fees[method] / 100} %`).join(" · ");
  }
  return value;
}

/** The stored name; for someone who is only in the file, the one that comes in the conflicts. */
export function patientName(id: string, patients: { id: string; name: string }[], conflicts: Conflict[]) {
  return patients.find((p) => p.id === id)?.name
    || conflicts.find((c) => c.key === `patient/${id}/name`)?.options.find((o) => o.value)?.value
    || "Paciente";
}

/** What was wrong with the backups in Drive, without file names or codes. */
export function driveWarnings(notices: { code: string; message?: string }[]) {
  const codes = new Set(notices.map((n) => n.code));
  const warnings: string[] = [];
  // Its message says which kind of row it is.
  if (codes.delete("row-mismatch")) warnings.push(notices.find((n) => n.code === "row-mismatch")!.message!);
  codes.delete("not-deleted"); // an old copy that stayed harms nothing
  if (codes.delete("newer-version")) warnings.push("En tu Drive hay un respaldo de una versión más nueva de la app. Actualízala para poder usarlo.");
  if (codes.size) warnings.push("Algún respaldo de tu Drive no se pudo abrir y se dejó fuera. Los demás sí se usaron.");
  return warnings;
}
