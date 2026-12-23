import { env, exports } from "cloudflare:workers";
import { vi } from "vitest";
import { conectar } from "../src/server/db/conexion";
import { optica, user } from "../src/server/db/schema";
import type { Env } from "../src/server/entorno";

export const entorno = env as unknown as Env;
export const db = conectar(entorno.DB);
const trabajador = (exports as unknown as { default: Fetcher }).default;
let ip = 1;

export async function pedir(ruta: string, op: { metodo?: string; cuerpo?: unknown; cookie?: string; origen?: string } = {}) {
  const r = await trabajador.fetch(`http://gestor.test${ruta}`, {
    method: op.metodo ?? (op.cuerpo === undefined ? "GET" : "POST"),
    headers: {
      origin: op.origen ?? "http://gestor.test", "cf-connecting-ip": `10.0.0.${ip++ % 250}`,
      ...(op.cuerpo === undefined ? {} : { "content-type": "application/json" }), ...(op.cookie ? { cookie: op.cookie } : {}),
    },
    body: op.cuerpo === undefined ? undefined : JSON.stringify(op.cuerpo),
  });
  const texto = await r.text();
  let json;
  try { json = JSON.parse(texto); } catch { json = texto; }
  return { status: r.status, json, headers: r.headers };
}

export async function crearOptica(slug: string, aviso = "Aviso de prueba") {
  const [o] = await db.insert(optica).values({ slug, nombre: `Óptica ${slug}`, aviso, avisoVersion: aviso ? 1 : 0 }).returning();
  return o!;
}

export async function crearPersona(opticaId: string, correo: string, extra: Partial<typeof user.$inferInsert> = {}) {
  const ahora = new Date();
  const [u] = await db.insert(user).values({
    id: crypto.randomUUID(), name: "Persona Prueba", email: correo, opticaId, rol: "admin", createdAt: ahora, updatedAt: ahora, ...extra,
  }).returning();
  return u!;
}

/** Pide el código y lo lee del correo local. Devuelve null si no se mandó ninguno. */
export async function pedirCodigo(correo: string) {
  const espia = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await pedir("/api/auth/email-otp/send-verification-otp", { cuerpo: { email: correo, type: "sign-in" } });
    return await vi.waitFor(() => {
      const linea = espia.mock.calls.map((x) => String(x[0])).find((x) => x.includes(correo));
      if (!linea) throw new Error("sin correo");
      return linea.match(/\| (\d{6})$/)![1]!;
    }, { timeout: 600 }).catch(() => null);
  } finally {
    espia.mockRestore();
  }
}

export async function entrar(correo: string) {
  const otp = await pedirCodigo(correo);
  const r = await pedir("/api/auth/sign-in/email-otp", { cuerpo: { email: correo, otp } });
  if (r.status !== 200) throw new Error(`No entró: ${r.status} ${JSON.stringify(r.json)}`);
  return r.headers.getSetCookie().map((x) => x.split(";")[0]).join("; ");
}

export const registroValido = (token: string) => ({
  token, nombre: "Ana Pérez López", telefono: "4491234567", correo: "", nacimiento: "1990-05-10", ocupacion: "", tutor: "",
  antecedentes: { usaLentes: true, diabetes: false, hipertension: false, cirugiaOcular: false, alergias: "", medicamentos: "", otros: "" },
  firma: "Ana Pérez López", acepta: true, avisoVersion: 1,
});
