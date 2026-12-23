import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { session, user } from "../src/server/db/schema";
import { crearOptica, crearPersona, db, entrar, pedir, pedirCodigo } from "./ayuda";

const RUTAS_PRIVADAS = [
  ["GET", "/api/sesion"], ["GET", "/api/optica"], ["PATCH", "/api/optica"], ["PUT", "/api/optica/logo"],
  ["GET", "/api/personal"], ["POST", "/api/personal"], ["PATCH", "/api/personal/x"],
  ["GET", "/api/pacientes"], ["POST", "/api/pacientes"], ["GET", "/api/pacientes/x"], ["PATCH", "/api/pacientes/x"], ["POST", "/api/pacientes/x/enlace"],
] as const;

describe("acceso", () => {
  let a: string, b: string, optometrista: string, idA: string, idB: string, pacienteB: string;

  beforeAll(async () => {
    const [oa, ob] = [await crearOptica("a"), await crearOptica("b")];
    idA = (await crearPersona(oa.id, "admin-a@example.com")).id;
    idB = (await crearPersona(ob.id, "admin-b@example.com")).id;
    await crearPersona(oa.id, "opto-a@example.com", { rol: "optometrista" });
    [a, b, optometrista] = [await entrar("admin-a@example.com"), await entrar("admin-b@example.com"), await entrar("opto-a@example.com")];
    pacienteB = (await pedir("/api/pacientes", { cookie: b, cuerpo: { nombre: "Paciente De B", telefono: "4490000000" } })).json.id;
  });

  it.each(RUTAS_PRIVADAS)("sin sesión rechaza %s %s", async (metodo, ruta) => {
    expect((await pedir(ruta, { metodo, cuerpo: metodo === "GET" ? undefined : {} })).status).toBe(401);
  });

  it("no manda código a desconocidos ni a personas inactivas", async () => {
    await crearPersona((await crearOptica("c")).id, "inactivo@example.com", { activo: false });
    expect(await pedirCodigo("nadie@example.com")).toBeNull();
    expect(await pedirCodigo("inactivo@example.com")).toBeNull();
  });

  it("rechaza un código equivocado y las rutas de Better Auth que no se usan", async () => {
    await pedirCodigo("admin-a@example.com");
    expect((await pedir("/api/auth/sign-in/email-otp", { cuerpo: { email: "admin-a@example.com", otp: "abcdef" } })).status).toBe(400);
    for (const ruta of ["update-user", "sign-up/email", "change-email"])
      expect((await pedir(`/api/auth/${ruta}`, { cookie: a, cuerpo: { rol: "admin", opticaId: "x" } })).status).toBe(404);
  });

  it("limita los códigos pedidos desde una misma dirección", async () => {
    const { exports } = await import("cloudflare:workers");
    const pedirDesdeUna = () => (exports as unknown as { default: Fetcher }).default.fetch("http://gestor.test/api/auth/email-otp/send-verification-otp", {
      method: "POST", headers: { origin: "http://gestor.test", "content-type": "application/json", "cf-connecting-ip": "10.9.9.9" },
      body: JSON.stringify({ email: "nadie@example.com", type: "sign-in" }),
    }).then(async (r) => { await r.text(); return r.status; });
    const estados = [];
    for (let i = 0; i < 5; i++) estados.push(await pedirDesdeUna());
    expect(estados).toContain(429);
  });

  it("una óptica no ve ni toca nada de otra", async () => {
    expect((await pedir("/api/pacientes", { cookie: a })).json).toEqual([]);
    expect((await pedir("/api/pacientes?q=paciente", { cookie: a })).json).toEqual([]);
    expect((await pedir(`/api/pacientes/${pacienteB}`, { cookie: a })).status).toBe(404);
    expect((await pedir(`/api/pacientes/${pacienteB}`, { cookie: a, metodo: "PATCH", cuerpo: { nombre: "Cambiado" } })).status).toBe(404);
    expect((await pedir(`/api/pacientes/${pacienteB}/enlace`, { cookie: a, metodo: "POST" })).status).toBe(404);
    expect((await pedir(`/api/personal/${idB}`, { cookie: a, metodo: "PATCH", cuerpo: { activo: false } })).status).toBe(404);
    const correos = (await pedir("/api/personal", { cookie: a })).json.map((p: { correo: string }) => p.correo);
    expect(correos.sort()).toEqual(["admin-a@example.com", "opto-a@example.com"]);
    expect((await pedir(`/api/pacientes/${pacienteB}`, { cookie: b })).json.nombre).toBe("Paciente De B");
  });

  it("ignora un opticaId mandado por el cliente", async () => {
    const r = await pedir("/api/pacientes", { cookie: a, cuerpo: { nombre: "Intruso Prueba", telefono: "4491112233", opticaId: idB } });
    expect((await pedir(`/api/pacientes/${r.json.id}`, { cookie: b })).status).toBe(404);
  });

  it("el optometrista atiende pacientes pero no administra", async () => {
    expect((await pedir("/api/pacientes", { cookie: optometrista })).status).toBe(200);
    expect((await pedir("/api/personal", { cookie: optometrista })).status).toBe(403);
    expect((await pedir("/api/personal", { cookie: optometrista, cuerpo: { nombre: "Otro Admin", correo: "x@example.com", rol: "admin" } })).status).toBe(403);
    expect((await pedir("/api/optica", { cookie: optometrista, metodo: "PATCH", cuerpo: { nombre: "Otra" } })).status).toBe(403);
    expect((await pedir("/api/optica/logo", { cookie: optometrista, metodo: "PUT", cuerpo: { logo: "AAAA", icono: "AAAA" } })).status).toBe(403);
  });

  it("un admin da acceso total, desactiva al instante y no se bloquea a sí mismo", async () => {
    const alta = await pedir("/api/personal", { cookie: a, cuerpo: { nombre: "Nueva Persona", correo: "Nueva@Example.com", rol: "optometrista" } });
    expect(alta.status).toBe(201);
    expect((await pedir("/api/personal", { cookie: b, cuerpo: { nombre: "Repetida Uno", correo: "nueva@example.com", rol: "admin" } })).status).toBe(409);
    const cookie = await entrar("nueva@example.com");
    expect((await pedir("/api/sesion", { cookie })).json.usuario.accesoTotal).toBe(false);
    await pedir(`/api/personal/${alta.json.id}`, { cookie: a, metodo: "PATCH", cuerpo: { accesoTotal: true } });
    expect((await pedir("/api/sesion", { cookie })).json.usuario.accesoTotal).toBe(true);
    await pedir(`/api/personal/${alta.json.id}`, { cookie: a, metodo: "PATCH", cuerpo: { activo: false } });
    expect((await pedir("/api/sesion", { cookie })).status).toBe(401);
    expect((await pedir(`/api/personal/${idA}`, { cookie: a, metodo: "PATCH", cuerpo: { rol: "optometrista" } })).status).toBe(409);
    expect((await db.select().from(user).where(eq(user.id, idA)))[0]!.rol).toBe("admin");
  });

  it("dos administradores que se desactivan a la vez no dejan la óptica sin administrador", async () => {
    const o = await crearOptica("duelo");
    const [x, y] = [await crearPersona(o.id, "x-duelo@example.com"), await crearPersona(o.id, "y-duelo@example.com")];
    const [cx, cy] = [await entrar(x.email), await entrar(y.email)];
    await Promise.all(([[cx, y.id], [cy, x.id]] as const).map(([cookie, id]) => pedir(`/api/personal/${id}`, { cookie, metodo: "PATCH", cuerpo: { activo: false } })));
    expect((await db.select().from(user).where(eq(user.opticaId, o.id))).filter((u) => u.activo)).toHaveLength(1);
  });

  it("al reactivar a alguien no reviven sesiones anteriores", async () => {
    const o = await crearOptica("revive");
    await crearPersona(o.id, "jefe@example.com");
    const p = await crearPersona(o.id, "revive@example.com", { rol: "optometrista" });
    const jefe = await entrar("jefe@example.com");
    const otp = await pedirCodigo(p.email);
    const activar = (activo: boolean) => pedir(`/api/personal/${p.id}`, { cookie: jefe, metodo: "PATCH", cuerpo: { activo } });
    await activar(false);
    const r = await pedir("/api/auth/sign-in/email-otp", { cuerpo: { email: p.email, otp } });
    expect(r.status).toBe(200);
    const cookie = r.headers.getSetCookie().map((x) => x.split(";")[0]).join("; ");
    await activar(true);
    expect((await pedir("/api/sesion", { cookie })).status).toBe(401);
  });

  it("renueva la cookie de quien usa la app", async () => {
    const p = await crearPersona((await crearOptica("renueva")).id, "renueva@example.com");
    const cookie = await entrar(p.email);
    expect((await pedir("/api/sesion", { cookie })).headers.getSetCookie()).toHaveLength(0);
    await db.update(session).set({ expiresAt: new Date(Date.now() + 5 * 86_400_000) }).where(eq(session.userId, p.id));
    expect((await pedir("/api/sesion", { cookie })).headers.getSetCookie().join()).toContain("session_token");
  });
});
