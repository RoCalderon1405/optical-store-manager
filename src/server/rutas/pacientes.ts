import { desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { pacienteCambio, pacienteNuevo } from "../../shared/validacion";
import { enviarCorreo } from "../correo";
import { consentimiento, paciente } from "../db/schema";
import type { App } from "../entorno";
import { hashToken, nuevoToken } from "../token";
import { zValidator } from "./comun";

const DIAS_ENLACE = 7;

export const normalizar = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const textoBusqueda = (p: { nombre: string; telefono: string; correo: string }) =>
  normalizar(`${p.nombre} ${p.telefono} ${p.correo}`);

export const pacientes = new Hono<App>()
  .get("/", async (c) => {
    const q = normalizar(c.req.query("q") ?? "").trim();
    const filas = await c.var.datos.listar(paciente, {
      filtro: q ? sql`instr(${paciente.busqueda}, ${q}) > 0` : undefined,
      orden: desc(paciente.creadoEn), limite: 100,
    });
    return c.json(filas.map(({ id, nombre, telefono, estado, creadoEn }) => ({ id, nombre, telefono, estado, creadoEn })));
  })

  .post("/", zValidator(pacienteNuevo), async (c) => {
    const valores = c.req.valid("json");
    const { datos } = c.var;
    const fila = await datos.crear(paciente, { ...valores, busqueda: textoBusqueda(valores), creadoPor: datos.usuarioId });
    await datos.anotar("paciente.crear", fila.id);
    return c.json({ id: fila.id }, 201);
  })

  .get("/:id", async (c) => {
    const fila = await c.var.datos.uno(paciente, c.req.param("id"));
    if (!fila) return c.json({ error: "Paciente no encontrado" }, 404);
    const [firma] = await c.var.datos.listar(consentimiento, {
      filtro: eq(consentimiento.pacienteId, fila.id), orden: desc(consentimiento.aceptadoEn), limite: 1,
    });
    const { busqueda: _b, opticaId: _o, ...visible } = fila;
    return c.json({
      ...visible,
      consentimiento: firma ? { firmante: firma.firmante, esTutor: firma.esTutor, avisoVersion: firma.avisoVersion, aceptadoEn: firma.aceptadoEn } : null,
    });
  })

  .patch("/:id", zValidator(pacienteCambio), async (c) => {
    const { datos } = c.var;
    const actual = await datos.uno(paciente, c.req.param("id"));
    if (!actual) return c.json({ error: "Paciente no encontrado" }, 404);
    const cambios = c.req.valid("json");
    await datos.cambiar(paciente, actual.id, { ...cambios, busqueda: textoBusqueda({ ...actual, ...cambios }) });
    await datos.anotar("paciente.editar", actual.id, { campos: Object.keys(cambios) });
    return c.json({ ok: true });
  })

  /** Crea un enlace nuevo, anula los anteriores y lo manda por correo si el paciente tiene. */
  .post("/:id/enlace", async (c) => {
    const { datos } = c.var;
    const [fila, optica] = await Promise.all([datos.uno(paciente, c.req.param("id")), datos.miOptica()]);
    if (!fila) return c.json({ error: "Paciente no encontrado" }, 404);
    if (fila.estado === "completo") return c.json({ error: "Este paciente ya completó su registro" }, 409);
    if (!optica.aviso) return c.json({ error: "Falta el aviso de privacidad. Un administrador debe agregarlo en Configuración." }, 409);

    const token = nuevoToken();
    await datos.reemplazarEnlace(fila.id, await hashToken(token), new Date(Date.now() + DIAS_ENLACE * 86_400_000));
    // El token va después de # para que no quede en registros del servidor.
    const url = `${c.env.URL_REGISTRO}/registro#${token}`;

    let correo: "enviado" | "sin-correo" | "error" = "sin-correo";
    if (fila.correo) {
      try {
        await enviarCorreo(c.env, optica, {
          para: fila.correo, asunto: `Completa tu registro en ${optica.nombre}`,
          texto: `Hola, ${fila.nombre.split(" ")[0]}. Completa tu registro antes de tu visita. El enlace vence en ${DIAS_ENLACE} días y se usa una sola vez.`,
          boton: { texto: "Completar mi registro", url },
        });
        correo = "enviado";
      } catch (e) {
        console.error("No se pudo enviar el enlace", e instanceof Error ? e.message : e);
        correo = "error";
      }
    }
    await datos.anotar("paciente.enlace", fila.id, { correo });
    return c.json({ url, correo });
  });
