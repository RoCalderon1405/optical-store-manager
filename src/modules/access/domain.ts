/** Rules for creating and recovering the access. No database, network or clock. */
import { z } from "zod";
import { DatabaseError } from "../../core/database/errors";
import { EncryptionError } from "../../core/encryption/encryption";
import { email } from "../../shared/validation";

export const MIN_PASSWORD = 10;

const same = (a: string, b: string) => a.normalize("NFC") === b.normalize("NFC");
// Never trimmed: spaces are part of the password.
const password = z.string().refine((p) => [...p.normalize("NFC")].length >= MIN_PASSWORD, `Usa al menos ${MIN_PASSWORD} caracteres`);
const repeated = <T extends z.ZodType<{ password: string; repeat: string }>>(schema: T) =>
  schema.refine((v) => same(v.password, v.repeat), { path: ["repeat"], message: "Las contraseñas no coinciden" });

export const newAccess = repeated(z.object({ email, password, repeat: z.string() }));
export const recovery = repeated(z.object({ code: z.string().trim().min(1, "Escribe tu código de recuperación"), password, repeat: z.string() }));

const backupFile = z.instanceof(Blob, { error: "Elige el archivo de respaldo" });
export const openingByPassword = z.object({ file: backupFile, password: z.string().min(1, "Escribe tu contraseña") });
export const openingByCode = z.object({ file: backupFile, code: z.string().trim().min(1, "Escribe tu código de recuperación") });

/** The person types the last 4 characters of the code to show they saved it. */
export function confirmsCode(recoveryCode: string, typed: string) {
  const clean = (t: string) => t.replace(/[\s\p{Pd}]/gu, "").toUpperCase();
  return clean(typed) === clean(recoveryCode).slice(-4);
}

/** Something the person typed is wrong; `field` says where to show it. */
export class AccessError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "AccessError";
    this.field = field;
  }
}

/**
 * A failure of opening a backup, in words for the person and at its place; "form" is no field in
 * particular. "No se cambió nada" is only said where it is certain: anything unknown may have
 * happened after the data was already replaced.
 */
export function openingError(e: unknown, secret: "password" | "code") {
  if (e instanceof AccessError) return e;
  if (e instanceof EncryptionError) {
    if (e.code !== "secret") return new AccessError("file", e.message);
    return new AccessError(secret, secret === "password"
      ? "La contraseña no es correcta. Usa la que tenía tu óptica cuando se guardó el archivo."
      : "El código de recuperación no es correcto. Es el que guardaste al crear tu acceso.");
  }
  if (e instanceof DatabaseError) {
    // These two end with a technical detail in English, which is left out.
    if (e.code === "invalid-file") return new AccessError("file", "El archivo no es una copia válida del gestor; no se cambió nada.");
    if (e.code === "migration") return new AccessError("file", "No se pudieron actualizar los datos del archivo; no se cambió nada.");
    if (e.code === "newer-version") return new AccessError("file", e.message);
    if (e.code !== "unexpected") return new AccessError("form", e.message);
  }
  return new AccessError("form", "Algo falló y no se pudo terminar. Recarga la app y vuelve a intentar.");
}

/** The message for each field, or undefined if the failure is not about what was typed. */
export function fieldErrors(e: unknown): Record<string, string> | undefined {
  if (e instanceof AccessError) return { [e.field]: e.message };
  // Reversed so that the first problem of each field is the one that stays.
  if (e instanceof z.ZodError) return Object.fromEntries(e.issues.map((i) => [String(i.path[0]), i.message]).reverse());
}
