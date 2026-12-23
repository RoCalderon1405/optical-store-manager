import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { crearAuth } from "./auth";
import { conectar } from "./db/conexion";
import { porOptica } from "./db/por-optica";
import type { App, Usuario } from "./entorno";
import { optica } from "./rutas/optica";
import { pacientes } from "./rutas/pacientes";
import { personal } from "./rutas/personal";
import { marca, registro } from "./rutas/publico";

const app = new Hono<App>();

app.use(secureHeaders({ referrerPolicy: "no-referrer", contentSecurityPolicy: { defaultSrc: ["'none'"] } }));
app.use("/api/*", async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
});
app.use("/api/*", bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: "El archivo pesa demasiado" }, 413) }));
app.use("/api/*", csrf({ origin: (o, c) => o === c.env.URL_GESTOR || o === c.env.URL_REGISTRO }));

// Solo lo que la app usa de Better Auth; el resto de sus rutas no existe.
for (const ruta of ["email-otp/send-verification-otp", "sign-in/email-otp", "sign-out"])
  app.post(`/api/auth/${ruta}`, (c) => crearAuth(c.env, (p) => c.executionCtx.waitUntil(p)).handler(c.req.raw));
app.all("/api/auth/*", (c) => c.json({ error: "No encontrado" }, 404));

app.route("/api/registro", registro);
app.route("/marca", marca);

// A partir de aquí todo exige sesión de una persona activa.
app.use("/api/*", async (c, next) => {
  const { headers, response: s } = await crearAuth(c.env, (p) => c.executionCtx.waitUntil(p)).api
    .getSession({ headers: c.req.raw.headers, returnHeaders: true });
  if (!s?.user.activo) return c.json({ error: "Inicia sesión" }, 401);
  const u = s.user;
  c.set("usuario", {
    id: u.id, nombre: u.name, correo: u.email, opticaId: u.opticaId, rol: u.rol as Usuario["rol"], accesoTotal: u.accesoTotal,
  });
  c.set("datos", porOptica(conectar(c.env.DB), u.opticaId, u.id));
  await next();
  // Renueva la cookie cuando Better Auth extiende la sesión.
  for (const cookie of headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
});

app.get("/api/sesion", async (c) => {
  const { id, nombre, correo, rol, accesoTotal } = c.var.usuario;
  const o = await c.var.datos.miOptica();
  return c.json({
    usuario: { id, nombre, correo, rol, accesoTotal },
    optica: {
      nombre: o.nombre, slug: o.slug, colorPrimario: o.colorPrimario, colorAcento: o.colorAcento, logoVersion: o.logoVersion,
      configurada: o.configurada, tieneAviso: o.aviso !== "",
    },
  });
});
app.route("/api/optica", optica);
app.route("/api/personal", personal);
app.route("/api/pacientes", pacientes);

app.notFound((c) => c.json({ error: "No encontrado" }, 404));
app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.status === 403 ? "Origen no permitido" : "Solicitud no válida" }, e.status);
  // Solo la causa: el mensaje de Drizzle incluye los valores de la consulta, que pueden ser datos de salud.
  console.error(c.req.method, c.req.path, e.cause instanceof Error ? e.cause.message : e.name);
  return c.json({ error: "Algo falló. Intenta de nuevo." }, 500);
});

export default app;
