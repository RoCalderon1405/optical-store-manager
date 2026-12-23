import { z } from "zod";

const short = (max = 120) => z.string().trim().max(max);
const fullName = short().min(3, "Escribe el nombre completo");
/** Accepts spaces, hyphens and +52; stores only the 10 digits. */
const phone = z.string().transform((t) => t.replace(/\D/g, "").replace(/^521?(?=\d{10}$)/, ""))
  .refine((t) => /^\d{10}$/.test(t), "El teléfono debe tener 10 dígitos");
export const email = z.string().trim().toLowerCase().pipe(z.email("Correo no válido"));
const optionalEmail = z.union([z.literal(""), email]);

export const todayIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());

export function age(birthDate: string, today: string) {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

const birthDate = z.iso.date("Fecha de nacimiento no válida").refine((d) => d >= "1900-01-01", "Fecha de nacimiento no válida");

export const medicalHistory = z.object({
  usaLentes: z.boolean(),
  diabetes: z.boolean(),
  hipertension: z.boolean(),
  cirugiaOcular: z.boolean(),
  alergias: short(500),
  medicamentos: short(500),
  otros: short(1000),
});
export type MedicalHistory = z.infer<typeof medicalHistory>;

export const patientNew = z.object({ nombre: fullName, telefono: phone, correo: optionalEmail.default("") });
export const patientChange = z.object({
  nombre: fullName, telefono: phone, correo: optionalEmail,
  nacimiento: birthDate.nullable(), ocupacion: short(), tutor: short(), notas: short(2000),
}).partial();

export const consultRegistration = z.object({ token: z.string().regex(/^[\w-]{43}$/, "Enlace no válido") });
export const completeRegistration = consultRegistration.extend({
  nombre: fullName, telefono: phone, correo: optionalEmail, nacimiento: birthDate,
  ocupacion: short(), tutor: short(), antecedentes: medicalHistory, firma: fullName,
  acepta: z.literal(true, "Debes aceptar el aviso de privacidad"),
  avisoVersion: z.number().int().positive(),
});

export const role = z.enum(["admin", "optometrista"]);
export const newStaff = z.object({ nombre: fullName, correo: email, rol: role, accesoTotal: z.boolean().default(false) });
export const staffChange = z.object({ nombre: fullName, rol: role, accesoTotal: z.boolean(), activo: z.boolean() }).partial();
