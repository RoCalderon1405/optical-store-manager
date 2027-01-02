import { z } from "zod";

/** A name as it is stored: no spaces at the ends and only one between words. */
export const collapse = (text: string) => text.trim().replace(/\s+/g, " ");
/** A person's name: each word starts with a capital. The other letters stay as typed (McGregor). */
export const capitalized = (text: string) =>
  collapse(text).replace(/(?<=^| )\p{Ll}/gu, (letter) => letter.toLocaleUpperCase("es-MX"));
/** Without accents or case, for searching. */
export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const fullName = z.string().transform(capitalized)
  .pipe(z.string().min(3, "Escribe el nombre completo").max(120, "Usa 120 caracteres como máximo"));
/** Accepts spaces, hyphens and +52; stores only the 10 digits. */
export const phone = z.string().transform((t) => t.replace(/\D/g, "").replace(/^521?(?=\d{10}$)/, ""))
  .refine((t) => /^\d{10}$/.test(t), "El teléfono debe tener 10 dígitos");
/** The 10 digits if it is a phone; otherwise what was typed. For telling whether it changed. */
export const cleanPhone = (text: string) => phone.safeParse(text).data ?? text.trim();
/** A stored phone as it is read: 449 555 0101. Anything else stays as it is. Only for showing. */
export const showPhone = (text: string) => text.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1 $2 $3");
/** Without a phone, WhatsApp asks which chat to send it to. */
export function whatsappLink(to: string | undefined, text: string) {
  const digits = phone.safeParse(to).data;
  return `https://wa.me/${digits ? `52${digits}` : ""}?text=${encodeURIComponent(text)}`;
}
export const email = z.string().trim().toLowerCase().pipe(z.email("Correo no válido"));
export const optionalEmail = z.union([z.literal(""), email]);
export const birthDate = z.iso.date("Fecha de nacimiento no válida").refine((d) => d >= "1900-01-01", "Fecha de nacimiento no válida");

export const todayIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());

export function age(birthDate: string, today: string) {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

/** A typed count of pieces; NaN, which the rules refuse, if it is not only digits. */
export const units = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : NaN);

/** A business date as it is accepted: YYYY-MM-DD that exists. */
export const isDate = (date: string) => z.iso.date().safeParse(date).success && date >= "1900-01-01";

/** Reads a stored JSON text: nothing if it cannot be read, since it may come from a file or another device. */
export function parser<T>(schema: z.ZodType<T>) {
  return (data: string): T | undefined => {
    try { return schema.safeParse(JSON.parse(data)).data; } catch { return undefined; }
  };
}
