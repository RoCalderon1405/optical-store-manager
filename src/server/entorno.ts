import type { Datos } from "./db/por-optica";

export type Env = {
  DB: D1Database;
  ENTORNO: string;
  URL_GESTOR: string;
  URL_REGISTRO: string;
  CORREO_REMITENTE: string;
  BETTER_AUTH_SECRET: string;
  RESEND_API_KEY?: string;
};

export type Usuario = {
  id: string; nombre: string; correo: string; opticaId: string;
  rol: "admin" | "optometrista"; accesoTotal: boolean;
};

export type App = { Bindings: Env; Variables: { usuario: Usuario; datos: Datos } };
