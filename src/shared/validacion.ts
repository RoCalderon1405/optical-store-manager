import { z } from "zod";
import { esLegible } from "./paleta";

const corto = (max = 120) => z.string().trim().max(max);
const nombre = corto().min(3, "Escribe el nombre completo");
/** Acepta espacios, guiones y +52; guarda solo los 10 dígitos. */
const telefono = z.string().transform((t) => t.replace(/\D/g, "").replace(/^521?(?=\d{10}$)/, ""))
  .refine((t) => /^\d{10}$/.test(t), "El teléfono debe tener 10 dígitos");
const correo = z.string().trim().toLowerCase().pipe(z.email("Correo no válido"));
const correoOpcional = z.union([z.literal(""), correo]);
const color = z.string().refine(esLegible, "Ese color no se lee bien; elige uno más oscuro");

export const hoyEn = (zona: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zona }).format(new Date());

export function edad(nacimiento: string, hoy: string) {
  const anios = Number(hoy.slice(0, 4)) - Number(nacimiento.slice(0, 4));
  return hoy.slice(5) < nacimiento.slice(5) ? anios - 1 : anios;
}

const nacimiento = z.iso.date("Fecha de nacimiento no válida").refine((f) => f >= "1900-01-01", "Fecha de nacimiento no válida");

export const antecedentes = z.object({
  usaLentes: z.boolean(),
  diabetes: z.boolean(),
  hipertension: z.boolean(),
  cirugiaOcular: z.boolean(),
  alergias: corto(500),
  medicamentos: corto(500),
  otros: corto(1000),
});
export type Antecedentes = z.infer<typeof antecedentes>;

export const pacienteNuevo = z.object({ nombre, telefono, correo: correoOpcional.default("") });
export const pacienteCambio = z.object({
  nombre, telefono, correo: correoOpcional,
  nacimiento: nacimiento.nullable(), ocupacion: corto(), tutor: corto(), notas: corto(2000),
}).partial();

export const registroConsulta = z.object({ token: z.string().regex(/^[\w-]{43}$/, "Enlace no válido") });
export const registroCompleto = registroConsulta.extend({
  nombre, telefono, correo: correoOpcional, nacimiento,
  ocupacion: corto(), tutor: corto(), antecedentes, firma: nombre,
  acepta: z.literal(true, "Debes aceptar el aviso de privacidad"),
  avisoVersion: z.number().int().positive(),
});

export const opticaCambio = z.object({
  nombre: corto(80).min(2, "Escribe el nombre de tu óptica"),
  telefono: z.union([z.literal(""), telefono]),
  correo: correoOpcional,
  direccion: corto(250),
  colorPrimario: color,
  colorAcento: color,
  aviso: z.string().trim().max(20000).refine((a) => !a.includes("[ESCRIBE"), "Completa los datos entre corchetes del aviso de privacidad"),
  configurada: z.literal(true),
}).partial();

const base64 = z.string().max(400_000, "La imagen pesa demasiado").regex(/^[A-Za-z0-9+/]+=*$/, "Imagen no válida");
export const logoNuevo = z.object({ logo: base64, icono: base64 });

export const rol = z.enum(["admin", "optometrista"]);
export const personaNueva = z.object({ nombre, correo, rol, accesoTotal: z.boolean().default(false) });
export const personaCambio = z.object({ nombre, rol, accesoTotal: z.boolean(), activo: z.boolean() }).partial();
