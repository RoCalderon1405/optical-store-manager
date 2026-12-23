import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { consentimiento, enlace, paciente } from "../src/server/db/schema";
import { crearOptica, crearPersona, db, entrar, pedir, registroValido } from "./ayuda";

describe("registro por enlace", () => {
  let cookie: string;
  let telefono = 4490000001;

  async function nuevo() {
    const { json } = await pedir("/api/pacientes", { cookie, cuerpo: { nombre: "Ana Pérez", telefono: `+52 ${telefono++}` } });
    const r = await pedir(`/api/pacientes/${json.id}/enlace`, { cookie, metodo: "POST" });
    return { id: json.id as string, token: (r.json.url as string).split("#")[1]!, correo: r.json.correo };
  }
  const completar = (cuerpo: unknown) => pedir("/api/registro/completar", { cuerpo, origen: "http://registro.test" });
  const consultar = (token: string) => pedir("/api/registro/consultar", { cuerpo: { token }, origen: "http://registro.test" });

  beforeAll(async () => {
    await crearPersona((await crearOptica("reg")).id, "reg@example.com");
    cookie = await entrar("reg@example.com");
  });

  it("funciona sin correo y guarda consentimiento con el texto aceptado", async () => {
    const p = await nuevo();
    expect(p.correo).toBe("sin-correo");
    const vista = await consultar(p.token);
    expect(Object.keys(vista.json.paciente)).toEqual(["nombre", "telefono", "correo"]);
    expect((await completar(registroValido(p.token))).status).toBe(200);
    const ficha = (await pedir(`/api/pacientes/${p.id}`, { cookie })).json;
    expect(ficha).toMatchObject({ estado: "completo", nacimiento: "1990-05-10", antecedentes: { usaLentes: true }, consentimiento: { esTutor: false, avisoVersion: 1 } });
    const [firma] = await db.select().from(consentimiento).where(eq(consentimiento.pacienteId, p.id));
    expect(firma!.avisoTexto).toBe("Aviso de prueba");
    expect((await pedir("/api/pacientes?q=perez lopez", { cookie })).json).toHaveLength(1);
  });

  it("rechaza enlaces usados, vencidos, alterados y reemplazados", async () => {
    const usado = await nuevo();
    await completar(registroValido(usado.token));
    expect((await completar(registroValido(usado.token))).status).toBe(410);
    expect((await consultar(usado.token)).status).toBe(410);
    expect((await pedir(`/api/pacientes/${usado.id}/enlace`, { cookie, metodo: "POST" })).status).toBe(409);

    const vencido = await nuevo();
    await db.update(enlace).set({ vence: new Date(Date.now() - 1000) }).where(eq(enlace.pacienteId, vencido.id));
    expect((await completar(registroValido(vencido.token))).status).toBe(410);

    const viejo = await nuevo();
    expect((await consultar(viejo.token.replace(/^./, (x) => (x === "A" ? "B" : "A")))).status).toBe(410);
    expect((await consultar("corto")).status).toBe(400);
    await pedir(`/api/pacientes/${viejo.id}/enlace`, { cookie, metodo: "POST" });
    expect((await consultar(viejo.token)).status).toBe(410);
  });

  it("con dos envíos simultáneos solo cuenta uno", async () => {
    const p = await nuevo();
    const r = await Promise.all([completar(registroValido(p.token)), completar(registroValido(p.token))]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 410]);
    expect(await db.select().from(consentimiento).where(eq(consentimiento.pacienteId, p.id))).toHaveLength(1);
  });

  it("dos enlaces pedidos a la vez dejan uno solo vigente", async () => {
    const p = await nuevo();
    const r = await Promise.all([1, 2].map(() => pedir(`/api/pacientes/${p.id}/enlace`, { cookie, metodo: "POST" })));
    const estados = await Promise.all(r.map(async (x) => (await consultar(x.json.url.split("#")[1])).status));
    expect(estados.sort()).toEqual([200, 410]);
  });

  it("un registro completo no se puede abrir aunque quede un enlace sin usar", async () => {
    const p = await nuevo();
    await db.update(paciente).set({ estado: "completo" }).where(eq(paciente.id, p.id));
    expect((await consultar(p.token)).status).toBe(410);
  });

  it("exige tutor a menores, aceptar el aviso y la versión vigente", async () => {
    const p = await nuevo();
    const menor = { ...registroValido(p.token), nacimiento: `${new Date().getFullYear() - 8}-01-01` };
    expect((await completar(menor)).json.campo).toBe("tutor");
    expect((await completar({ ...menor, acepta: false })).status).toBe(400);
    expect((await completar({ ...menor, tutor: "Mamá De Ana", avisoVersion: 9 })).status).toBe(409);
    expect((await completar({ ...menor, nacimiento: "2999-01-01" })).status).toBe(400);
    expect((await completar({ ...menor, tutor: "Mamá De Ana" })).status).toBe(200);
    expect((await pedir(`/api/pacientes/${p.id}`, { cookie })).json.consentimiento.esTutor).toBe(true);
  });

  it("no crea enlaces si falta el aviso de privacidad", async () => {
    await crearPersona((await crearOptica("sin-aviso", "")).id, "sin-aviso@example.com");
    const otra = await entrar("sin-aviso@example.com");
    const { json } = await pedir("/api/pacientes", { cookie: otra, cuerpo: { nombre: "Luis Gómez", telefono: "4491231234" } });
    expect((await pedir(`/api/pacientes/${json.id}/enlace`, { cookie: otra, metodo: "POST" })).status).toBe(409);
  });
});
