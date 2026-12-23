import { Hono } from "hono";
import { logoNuevo, opticaCambio } from "../../shared/validacion";
import type { App } from "../entorno";
import { soloAdmin, zValidator } from "./comun";

function tipoDeImagen(base64: string) {
  const b = atob(base64.slice(0, 16));
  if (b.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (b.startsWith("RIFF") && b.slice(8, 12) === "WEBP") return "image/webp";
  return null;
}

export const optica = new Hono<App>()
  .get("/", async (c) => {
    const { id: _id, creadoEn: _c, ...visible } = await c.var.datos.miOptica();
    return c.json(visible);
  })

  .patch("/", soloAdmin, zValidator(opticaCambio), async (c) => {
    const { datos } = c.var;
    const cambios = c.req.valid("json");
    const actual = await datos.miOptica();
    const cambiaAviso = cambios.aviso !== undefined && cambios.aviso !== actual.aviso;
    await datos.cambiarMiOptica({ ...cambios, ...(cambiaAviso ? { avisoVersion: actual.avisoVersion + 1 } : {}) });
    await datos.anotar("optica.editar", "", { campos: Object.keys(cambios) });
    return c.json({ ok: true });
  })

  .put("/logo", soloAdmin, zValidator(logoNuevo), async (c) => {
    const { logo, icono } = c.req.valid("json");
    const tipo = tipoDeImagen(logo);
    if (!tipo || tipoDeImagen(icono) !== "image/png") return c.json({ error: "Sube una imagen PNG, JPG, WebP o SVG" }, 400);
    const version = await c.var.datos.guardarLogo({ logo, logoTipo: tipo, icono });
    await c.var.datos.anotar("optica.logo");
    return c.json({ logoVersion: version });
  });
