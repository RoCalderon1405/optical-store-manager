// Espejo de las tablas para consultar con Drizzle; las crea migraciones.ts.
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const paciente = sqliteTable("paciente", {
  id: text().primaryKey(),
  nombre: text().notNull(),
  telefono: text().notNull(),
});

export const pago = sqliteTable("pago", {
  id: text().primaryKey(),
  pacienteId: text("paciente_id").notNull(),
  centavos: integer().notNull(),
  fecha: text().notNull(),
});
