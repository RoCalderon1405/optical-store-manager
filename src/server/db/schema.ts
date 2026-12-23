import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const fecha = (nombre: string) => integer(nombre, { mode: "timestamp_ms" });
const creado = () => fecha("creado_en").notNull().$defaultFn(() => new Date());
const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());

export const optica = sqliteTable("optica", {
  id: id(),
  slug: text("slug").notNull().unique(),
  nombre: text("nombre").notNull(),
  telefono: text("telefono").notNull().default(""),
  correo: text("correo").notNull().default(""),
  direccion: text("direccion").notNull().default(""),
  zona: text("zona").notNull().default("America/Mexico_City"),
  colorPrimario: text("color_primario").notNull().default("#1F2937"),
  colorAcento: text("color_acento").notNull().default("#4B5563"),
  logoVersion: integer("logo_version").notNull().default(0),
  aviso: text("aviso").notNull().default(""),
  avisoVersion: integer("aviso_version").notNull().default(0),
  configurada: integer("configurada", { mode: "boolean" }).notNull().default(false),
  creadoEn: creado(),
});

/** Imágenes ya reducidas en el navegador, en base64. Aparte para no cargarlas en cada petición. */
export const opticaLogo = sqliteTable("optica_logo", {
  opticaId: text("optica_id").primaryKey().references(() => optica.id),
  logo: text("logo").notNull(),
  logoTipo: text("logo_tipo").notNull(),
  icono: text("icono").notNull(),
});

// Tablas de Better Auth: los nombres de las propiedades los fija la librería.
export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: fecha("created_at").notNull(),
  updatedAt: fecha("updated_at").notNull(),
  opticaId: text("optica_id").notNull().references(() => optica.id),
  rol: text("rol", { enum: ["admin", "optometrista"] }).notNull().default("optometrista"),
  accesoTotal: integer("acceso_total", { mode: "boolean" }).notNull().default(false),
  activo: integer("activo", { mode: "boolean" }).notNull().default(true),
}, (t) => [index("user_optica").on(t.opticaId)]);

export const session = sqliteTable("session", {
  id: text("id").primaryKey(),
  token: text("token").notNull().unique(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  expiresAt: fecha("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: fecha("created_at").notNull(),
  updatedAt: fecha("updated_at").notNull(),
}, (t) => [index("session_user").on(t.userId)]);

export const account = sqliteTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: fecha("access_token_expires_at"),
  refreshTokenExpiresAt: fecha("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: fecha("created_at").notNull(),
  updatedAt: fecha("updated_at").notNull(),
});

export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: fecha("expires_at").notNull(),
  createdAt: fecha("created_at").notNull(),
  updatedAt: fecha("updated_at").notNull(),
}, (t) => [index("verification_identifier").on(t.identifier)]);

export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});

export const paciente = sqliteTable("paciente", {
  id: id(),
  opticaId: text("optica_id").notNull().references(() => optica.id),
  nombre: text("nombre").notNull(),
  telefono: text("telefono").notNull(),
  correo: text("correo").notNull().default(""),
  nacimiento: text("nacimiento"),
  ocupacion: text("ocupacion").notNull().default(""),
  tutor: text("tutor").notNull().default(""),
  antecedentes: text("antecedentes", { mode: "json" }).$type<Record<string, unknown>>(),
  notas: text("notas").notNull().default(""),
  estado: text("estado", { enum: ["pendiente", "completo"] }).notNull().default("pendiente"),
  /** Nombre, teléfono y correo en minúsculas y sin acentos. */
  busqueda: text("busqueda").notNull(),
  creadoPor: text("creado_por").notNull(),
  creadoEn: creado(),
}, (t) => [index("paciente_optica").on(t.opticaId, t.creadoEn)]);

export const enlace = sqliteTable("enlace_registro", {
  id: id(),
  opticaId: text("optica_id").notNull().references(() => optica.id),
  pacienteId: text("paciente_id").notNull().references(() => paciente.id),
  /** SHA-256 del token; el token en claro nunca se guarda. */
  tokenHash: text("token_hash").notNull().unique(),
  vence: fecha("vence").notNull(),
  usadoEn: fecha("usado_en"),
  creadoEn: creado(),
}, (t) => [
  // Un solo enlace vigente por paciente.
  uniqueIndex("enlace_vigente").on(t.pacienteId).where(sql`usado_en IS NULL`),
]);

export const consentimiento = sqliteTable("consentimiento", {
  id: id(),
  opticaId: text("optica_id").notNull().references(() => optica.id),
  pacienteId: text("paciente_id").notNull().references(() => paciente.id),
  enlaceId: text("enlace_id").notNull(),
  avisoVersion: integer("aviso_version").notNull(),
  /** Copia exacta del texto aceptado. */
  avisoTexto: text("aviso_texto").notNull(),
  firmante: text("firmante").notNull(),
  esTutor: integer("es_tutor", { mode: "boolean" }).notNull(),
  aceptadoEn: fecha("aceptado_en").notNull(),
}, (t) => [
  // Un enlace solo produce un consentimiento, aunque lleguen dos envíos a la vez.
  uniqueIndex("consentimiento_enlace").on(t.enlaceId),
  index("consentimiento_paciente").on(t.pacienteId),
]);

export const bitacora = sqliteTable("bitacora", {
  id: id(),
  opticaId: text("optica_id").notNull().references(() => optica.id),
  usuarioId: text("usuario_id").notNull(),
  accion: text("accion").notNull(),
  entidadId: text("entidad_id").notNull().default(""),
  /** Sin datos de salud. */
  detalle: text("detalle", { mode: "json" }).$type<Record<string, unknown>>(),
  fecha: creado(),
}, (t) => [index("bitacora_optica").on(t.opticaId, t.fecha)]);
