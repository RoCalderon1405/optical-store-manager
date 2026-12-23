import { validator } from "hono/validator";
import type { z } from "zod";

/** Valida el cuerpo JSON y responde 400 con el primer mensaje entendible. */
export const zValidator = <T extends z.ZodType>(esquema: T) =>
  validator("json", (valor, c) => {
    const r = esquema.safeParse(valor);
    if (!r.success) {
      const falla = r.error.issues[0];
      return c.json({ error: falla?.message ?? "Datos no válidos", campo: falla?.path.join(".") }, 400);
    }
    return r.data as z.output<T>;
  });
