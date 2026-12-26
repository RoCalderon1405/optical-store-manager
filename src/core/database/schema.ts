// Mirror of the tables for querying with Drizzle; migrations.ts creates them.
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const patient = sqliteTable("patient", {
  id: text().primaryKey(),
  name: text().notNull(),
  phone: text().notNull(),
  // '' means absent.
  email: text().notNull().default(""),
  birthDate: text("birth_date").notNull().default(""),
  guardianName: text("guardian_name").notNull().default(""),
  guardianPhone: text("guardian_phone").notNull().default(""),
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

export const exam = sqliteTable("exam", {
  id: text().primaryKey(),
  patientId: text("patient_id").notNull(),
  // JSON; merged whole.
  data: text().notNull(),
});

export const product = sqliteTable("product", {
  id: text().primaryKey(),
  // JSON; merged whole.
  data: text().notNull(),
});

export const stockMovement = sqliteTable("stock_movement", {
  id: text().primaryKey(),
  productId: text("product_id").notNull(),
  quantity: integer().notNull(),
  kind: text().notNull(),
  date: text().notNull(),
  unitCost: integer("unit_cost"),
  reason: text().notNull(),
});
