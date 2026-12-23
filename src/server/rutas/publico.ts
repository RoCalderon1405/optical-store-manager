import { and, eq, gt, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { edad, hoyEn, registroCompleto, registroConsulta } from "../../shared/validacion";
import { conectar, type Db } from "../db/conexion";
import { consentimiento, enlace, optica, opticaLogo, paciente } from "../db/schema";
import type { App } from "../entorno";
import { hashToken } from "../token";
import { zValidator } from "./comun";
import { textoBusqueda } from "./pacientes";

const ENLACE_INVALIDO = { error: "Este enlace venció o ya se usó. Pide uno nuevo a tu óptica." };

const marcaVisible = (o: typeof optica.$inferSelect) =>
  ({ nombre: o.nombre, slug: o.slug, colorPrimario: o.colorPrimario, colorAcento: o.colorAcento, logoVersion: o.logoVersion });

async function buscarEnlace(db: Db, token: string) {
  const [fila] = await db.select().from(enlace)
    .innerJoin(paciente, and(eq(paciente.id, enlace.pacienteId), eq(paciente.opticaId, enlace.opticaId)))
    .innerJoin(optica, eq(optica.id, enlace.opticaId))
    .where(and(eq(enlace.tokenHash, await hashToken(token)), isNull(enlace.usadoEn), eq(paciente.estado, "pendiente"), gt(enlace.vence, new Date())))
    .limit(1);
  return fila;
}

/** Sin sesión. El token del enlace es lo único que da acceso, y solo a los datos de contacto. */
export const registro = new Hono<App>()
  .post("/consultar", zValidator(registroConsulta), async (c) => {
    const f = await buscarEnlace(conectar(c.env.DB), c.req.valid("json").token);
    if (!f) return c.json(ENLACE_INVALIDO, 410);
    return c.json({
      optica: marcaVisible(f.optica),
      aviso: { texto: f.optica.aviso, version: f.optica.avisoVersion },
      hoy: hoyEn(f.optica.zona),
      paciente: { nombre: f.paciente.nombre, telefono: f.paciente.telefono, correo: f.paciente.correo },
    });
  })

  .post("/completar", zValidator(registroCompleto), async (c) => {
    const { token, acepta: _a, avisoVersion, firma, ...datos } = c.req.valid("json");
    const db = conectar(c.env.DB);
    const f = await buscarEnlace(db, token);
    if (!f) return c.json(ENLACE_INVALIDO, 410);
    if (avisoVersion !== f.optica.avisoVersion)
      return c.json({ error: "El aviso de privacidad cambió. Recarga la página para leer la versión vigente." }, 409);
    const hoy = hoyEn(f.optica.zona);
    if (datos.nacimiento > hoy) return c.json({ error: "Fecha de nacimiento no válida", campo: "nacimiento" }, 400);
    const menor = edad(datos.nacimiento, hoy) < 18;
    if (menor && datos.tutor.length < 3)
      return c.json({ error: "Escribe el nombre de la madre, padre o tutor", campo: "tutor" }, 400);

    const ahora = new Date();
    try {
      // Todo o nada. El índice único de consentimiento detiene un segundo envío simultáneo.
      await db.batch([
        db.insert(consentimiento).values({
          opticaId: f.optica.id, pacienteId: f.paciente.id, enlaceId: f.enlace_registro.id,
          avisoVersion, avisoTexto: f.optica.aviso, firmante: firma, esTutor: menor, aceptadoEn: ahora,
        }),
        db.update(enlace).set({ usadoEn: ahora }).where(eq(enlace.id, f.enlace_registro.id)),
        db.update(paciente).set({ ...datos, tutor: menor ? datos.tutor : "", estado: "completo", busqueda: textoBusqueda(datos) })
          .where(and(eq(paciente.id, f.paciente.id), eq(paciente.opticaId, f.optica.id))),
      ]);
    } catch (e) {
      if (String(e instanceof Error ? `${e.message} ${e.cause}` : e).includes("UNIQUE")) return c.json(ENLACE_INVALIDO, 410);
      throw e;
    }
    return c.json({ ok: true });
  });

/** Marca de la óptica para la pantalla de acceso, los correos y el icono instalado. */
export const marca = new Hono<App>()
  .use("/:slug/*", async (c, next) => {
    await next();
    if (c.res.ok) c.header("cache-control", c.req.query("v") ? "public, max-age=31536000, immutable" : "public, max-age=300");
  })
  .get("/:slug/datos", async (c) => {
    const [o] = await conectar(c.env.DB).select().from(optica).where(eq(optica.slug, c.req.param("slug")));
    return o ? c.json(marcaVisible(o)) : c.json({ error: "Óptica no encontrada" }, 404);
  })
  .get("/:slug/manifest.webmanifest", async (c) => {
    const [o] = await conectar(c.env.DB).select().from(optica).where(eq(optica.slug, c.req.param("slug")));
    if (!o) return c.json({ error: "Óptica no encontrada" }, 404);
    const icons = o.logoVersion
      ? [{ src: `/marca/${o.slug}/icono?v=${o.logoVersion}`, sizes: "512x512", type: "image/png", purpose: "any maskable" }]
      : [{ src: "/icono.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }];
    return c.body(JSON.stringify({
      id: `/?optica=${o.slug}`, name: o.nombre, short_name: o.nombre.slice(0, 12), start_url: `/?optica=${o.slug}`,
      scope: "/", display: "standalone", lang: "es-MX", background_color: "#FFFFFF", theme_color: o.colorPrimario, icons,
    }), 200, { "content-type": "application/manifest+json" });
  })
  .get("/:slug/:archivo{logo|icono}", async (c) => {
    const [f] = await conectar(c.env.DB).select({ l: opticaLogo }).from(opticaLogo)
      .innerJoin(optica, eq(optica.id, opticaLogo.opticaId)).where(eq(optica.slug, c.req.param("slug")));
    if (!f) return c.json({ error: "Sin logo" }, 404);
    const esLogo = c.req.param("archivo") === "logo";
    const bytes = Uint8Array.from(atob(esLogo ? f.l.logo : f.l.icono), (x) => x.charCodeAt(0));
    return c.body(bytes, 200, { "content-type": esLogo ? f.l.logoTipo : "image/png" });
  });
