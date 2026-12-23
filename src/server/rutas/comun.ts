import { zValidator } from "./validar";
import { createMiddleware } from "hono/factory";
import type { App } from "../entorno";

export { zValidator };

export const soloAdmin = createMiddleware<App>(async (c, next) => {
  if (c.var.usuario.rol !== "admin") return c.json({ error: "Solo un administrador puede hacer esto" }, 403);
  await next();
});

/** Gastos y cortes: admin, u optometrista con acceso total. */
export const veDinero = createMiddleware<App>(async (c, next) => {
  const { rol, accesoTotal } = c.var.usuario;
  if (rol !== "admin" && !accesoTotal) return c.json({ error: "No tienes acceso a esta sección" }, 403);
  await next();
});
