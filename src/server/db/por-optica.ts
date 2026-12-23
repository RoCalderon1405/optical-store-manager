import { and, desc, eq, isNull, sql, type InferInsertModel, type InferSelectModel, type SQL } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Db } from "./conexion";
import { bitacora, enlace, optica, opticaLogo, session } from "./schema";

type TablaDeOptica = SQLiteTable & { id: SQLiteColumn; opticaId: SQLiteColumn };
type Nuevo<T extends TablaDeOptica> = Omit<T["$inferInsert"], "opticaId">;
type Cambio<T extends TablaDeOptica> = Partial<Omit<T["$inferInsert"], "id" | "opticaId">>;

/**
 * Único acceso a datos para las rutas con sesión. Toda lectura y escritura queda
 * limitada a una óptica; un id de otra óptica se comporta como inexistente.
 */
export function porOptica(db: Db, opticaId: string, usuarioId: string) {
  const donde = (tabla: TablaDeOptica, ...filtros: (SQL | undefined)[]) => and(eq(tabla.opticaId, opticaId), ...filtros);

  return {
    opticaId,
    usuarioId,

    async listar<T extends TablaDeOptica>(tabla: T, op: { filtro?: SQL; orden?: SQL; limite?: number } = {}) {
      const filas = await db.select().from(tabla as TablaDeOptica).where(donde(tabla, op.filtro))
        .orderBy(op.orden ?? desc(tabla.id)).limit(op.limite ?? 200);
      return filas as InferSelectModel<T>[];
    },

    async uno<T extends TablaDeOptica>(tabla: T, id: string) {
      const [fila] = await db.select().from(tabla as TablaDeOptica).where(donde(tabla, eq(tabla.id, id))).limit(1);
      return fila as InferSelectModel<T> | undefined;
    },

    async crear<T extends TablaDeOptica>(tabla: T, valores: Nuevo<T>) {
      const [fila] = await db.insert(tabla as TablaDeOptica).values({ ...valores, opticaId } as never).returning();
      return fila as InferSelectModel<T>;
    },

    async cambiar<T extends TablaDeOptica>(tabla: T, id: string, valores: Cambio<T>, filtro?: SQL) {
      const r = await db.update(tabla as TablaDeOptica).set(valores as never).where(donde(tabla, eq(tabla.id, id), filtro));
      return r.meta.changes > 0;
    },

    /** Anula el enlace vigente y crea otro en una sola operación. */
    async reemplazarEnlace(pacienteId: string, tokenHash: string, vence: Date) {
      await db.batch([
        db.delete(enlace).where(donde(enlace, eq(enlace.pacienteId, pacienteId), isNull(enlace.usadoEn))),
        db.insert(enlace).values({ opticaId, pacienteId, tokenHash, vence }),
      ]);
    },

    async miOptica() {
      const [fila] = await db.select().from(optica).where(eq(optica.id, opticaId)).limit(1);
      return fila!;
    },

    async cambiarMiOptica(valores: Partial<Omit<InferInsertModel<typeof optica>, "id" | "slug">>) {
      const [fila] = await db.update(optica).set(valores).where(eq(optica.id, opticaId)).returning();
      return fila!;
    },

    async guardarLogo(valores: Omit<InferInsertModel<typeof opticaLogo>, "opticaId">) {
      const [, [fila]] = await db.batch([
        db.insert(opticaLogo).values({ ...valores, opticaId }).onConflictDoUpdate({ target: opticaLogo.opticaId, set: valores }),
        db.update(optica).set({ logoVersion: sql`${optica.logoVersion} + 1` }).where(eq(optica.id, opticaId))
          .returning({ version: optica.logoVersion }),
      ]);
      return fila!.version;
    },

    /** Quien llama debe comprobar antes, con uno(), que la persona es de esta óptica. */
    async cerrarSesiones(personaId: string) {
      await db.delete(session).where(eq(session.userId, personaId));
    },

    async anotar(accion: string, entidadId = "", detalle?: Record<string, unknown>) {
      await db.insert(bitacora).values({ opticaId, usuarioId, accion, entidadId, detalle });
    },
  };
}

export type Datos = ReturnType<typeof porOptica>;
