import { z } from "zod";

/** A name as it is stored: no spaces at the ends and only one between words. */
export const collapse = (text: string) => text.trim().replace(/\s+/g, " ");

export const fullName = z.string().transform(collapse)
  .pipe(z.string().min(3, "Escribe el nombre completo").max(120, "Usa 120 caracteres como máximo"));
/** Accepts spaces, hyphens and +52; stores only the 10 digits. */
export const phone = z.string().transform((t) => t.replace(/\D/g, "").replace(/^521?(?=\d{10}$)/, ""))
  .refine((t) => /^\d{10}$/.test(t), "El teléfono debe tener 10 dígitos");
/** The 10 digits if it is a phone; otherwise what was typed. For telling whether it changed. */
export const cleanPhone = (text: string) => phone.safeParse(text).data ?? text.trim();
export const email = z.string().trim().toLowerCase().pipe(z.email("Correo no válido"));
export const optionalEmail = z.union([z.literal(""), email]);
export const birthDate = z.iso.date("Fecha de nacimiento no válida").refine((d) => d >= "1900-01-01", "Fecha de nacimiento no válida");

export const todayIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());

export function age(birthDate: string, today: string) {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}
