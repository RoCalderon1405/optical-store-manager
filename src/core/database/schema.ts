// Mirror of the tables for querying with Drizzle; migrations.ts creates them.
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const patient = sqliteTable("patient", {
  id: text().primaryKey(),
  name: text().notNull(),
  phone: text().notNull(),
});

export const payment = sqliteTable("payment", {
  id: text().primaryKey(),
  patientId: text("patient_id").notNull(),
  cents: integer().notNull(),
  date: text().notNull(),
});

export const access = sqliteTable("access", {
  id: integer().primaryKey(),
  email: text().notNull(),
  store: text().notNull(),
  codeEnvelope: text("code_envelope").notNull(),
});
