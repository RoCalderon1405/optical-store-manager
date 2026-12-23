import { asc, sql } from "drizzle-orm";
import { Hono } from "hono";
import { personaCambio, personaNueva } from "../../shared/validacion";
import { enviarCorreo } from "../correo";
import { user } from "../db/schema";
import type { App } from "../entorno";
import { soloAdmin, zValidator } from "./comun";

export const personal = new Hono<App>()
  .use(soloAdmin)

  .get("/", async (c) => {
    const filas = await c.var.datos.listar(user, { orden: asc(user.name) });
    return c.json(filas.map((u) => ({ id: u.id, nombre: u.name, correo: u.email, rol: u.rol, accesoTotal: u.accesoTotal, activo: u.activo })));
  })

  .post("/", zValidator(personaNueva), async (c) => {
    const { nombre, correo, rol, accesoTotal } = c.req.valid("json");
    const { datos } = c.var;
    const ahora = new Date();
    let fila;
    try {
      fila = await datos.crear(user, {
        id: crypto.randomUUID(), name: nombre, email: correo, rol, accesoTotal, createdAt: ahora, updatedAt: ahora,
      });
    } catch (e) {
      if (String(e instanceof Error ? `${e.message} ${e.cause}` : e).includes("UNIQUE")) return c.json({ error: "Ese correo ya está registrado" }, 409);
      throw e;
    }
    await datos.anotar("personal.crear", fila.id, { rol, accesoTotal });
    const optica = await datos.miOptica();
    let invitacion = "enviada";
    try {
      await enviarCorreo(c.env, optica, {
        para: correo, asunto: `Ya tienes acceso al gestor de ${optica.nombre}`,
        texto: `Hola, ${nombre.split(" ")[0]}. Entra con este correo; te mandaremos un código cada vez que inicies sesión.`,
        boton: { texto: "Entrar al gestor", url: `${c.env.URL_GESTOR}/entrar?optica=${optica.slug}` },
      });
    } catch (e) {
      console.error("No se pudo enviar la invitación", e instanceof Error ? e.message : e);
      invitacion = "error";
    }
    return c.json({ id: fila.id, invitacion }, 201);
  })

  .patch("/:id", zValidator(personaCambio), async (c) => {
    const { datos, usuario } = c.var;
    const cambios = c.req.valid("json");
    const persona = await datos.uno(user, c.req.param("id"));
    if (!persona) return c.json({ error: "Persona no encontrada" }, 404);
    // Así siempre queda al menos un administrador activo.
    if (persona.id === usuario.id && (cambios.activo === false || (cambios.rol && cambios.rol !== "admin")))
      return c.json({ error: "No puedes quitarte a ti mismo el acceso de administrador" }, 409);
    const { nombre, ...resto } = cambios;
    // Se comprueba en la misma operación: dos administradores no pueden quitarse el acceso a la vez.
    const sigoSiendoAdmin = sql`EXISTS (SELECT 1 FROM user yo WHERE yo.id = ${usuario.id} AND yo.rol = 'admin' AND yo.activo = 1)`;
    const hecho = await datos.cambiar(user, persona.id, { ...resto, ...(nombre ? { name: nombre } : {}), updatedAt: new Date() }, sigoSiendoAdmin);
    if (!hecho) return c.json({ error: "Ya no tienes acceso de administrador" }, 403);
    // También al reactivar, por si quedó una sesión abierta con un código pedido antes.
    if (cambios.activo !== undefined) await datos.cerrarSesiones(persona.id);
    await datos.anotar("personal.editar", persona.id, resto);
    return c.json({ ok: true });
  });
