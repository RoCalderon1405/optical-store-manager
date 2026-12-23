import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { enviarCorreo } from "./correo";
import { conectar } from "./db/conexion";
import * as schema from "./db/schema";
import type { Env } from "./entorno";

export function crearAuth(env: Env, enSegundoPlano: (p: Promise<unknown>) => void) {
  const db = conectar(env.DB);
  return betterAuth({
    baseURL: env.URL_GESTOR,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.URL_GESTOR],
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: true, storage: "database", window: 60, max: 60 },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    user: {
      additionalFields: {
        opticaId: { type: "string", required: true, input: false },
        rol: { type: "string", required: true, input: false },
        accesoTotal: { type: "boolean", required: true, input: false },
        activo: { type: "boolean", required: true, input: false },
      },
    },
    plugins: [
      emailOTP({
        disableSignUp: true,
        storeOTP: "hashed",
        expiresIn: 600,
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== "sign-in") return;
          enSegundoPlano((async () => {
            const [f] = await db.select().from(schema.user)
              .innerJoin(schema.optica, eq(schema.optica.id, schema.user.opticaId)).where(eq(schema.user.email, email));
            if (!f?.user.activo) return;
            await enviarCorreo(env, f.optica, {
              para: email, asunto: `${otp} es tu código de acceso`, codigo: otp,
              texto: "Usa este código para entrar al gestor. Vence en 10 minutos. Si no lo pediste, ignora este correo.",
            });
          })());
        },
      }),
    ],
  });
}
