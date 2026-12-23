/** Rules for creating and recovering the access. No database, network or clock. */
import { z } from "zod";
import { email } from "../../shared/validation";

export const MIN_PASSWORD = 10;

const same = (a: string, b: string) => a.normalize("NFC") === b.normalize("NFC");
// Never trimmed: spaces are part of the password.
const password = z.string().refine((p) => [...p.normalize("NFC")].length >= MIN_PASSWORD, `Usa al menos ${MIN_PASSWORD} caracteres`);
const repeated = <T extends z.ZodType<{ password: string; repeat: string }>>(schema: T) =>
  schema.refine((v) => same(v.password, v.repeat), { path: ["repeat"], message: "Las contraseñas no coinciden" });

export const newAccess = repeated(z.object({ email, password, repeat: z.string() }));
export const recovery = repeated(z.object({ code: z.string().trim().min(1, "Escribe tu código de recuperación"), password, repeat: z.string() }));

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

/** The message for each field, or undefined if the failure is not about what was typed. */
export function fieldErrors(e: unknown): Record<string, string> | undefined {
  if (e instanceof AccessError) return { [e.field]: e.message };
  // Reversed so that the first problem of each field is the one that stays.
  if (e instanceof z.ZodError) return Object.fromEntries(e.issues.map((i) => [String(i.path[0]), i.message]).reverse());
}
