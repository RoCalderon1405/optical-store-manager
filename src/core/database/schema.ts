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
  // Null only in the payment of a sale without patient.
  patientId: text("patient_id"),
  cents: integer().notNull(),
  date: text().notNull(),
  saleId: text("sale_id"),
  // '' in the payments that are not of a sale.
  method: text().notNull().default(""),
  fee: integer().notNull().default(0),
});

export const sale = sqliteTable("sale", {
  id: text().primaryKey(),
  patientId: text("patient_id"),
  date: text().notNull(),
  // JSON; what was agreed, never edited.
  data: text().notNull(),
});

export const saleProgress = sqliteTable("sale_progress", {
  // The id of its sale.
  id: text().primaryKey(),
  // JSON; merged whole.
  data: text().notNull(),
});

export const saleReturn = sqliteTable("sale_return", {
  id: text().primaryKey(),
  saleId: text("sale_id").notNull(),
  date: text().notNull(),
  credited: integer().notNull(),
  // JSON list.
  products: text().notNull(),
  reason: text().notNull(),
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

export const fixedExpense = sqliteTable("fixed_expense", {
  id: text().primaryKey(),
  // JSON; merged whole.
  data: text().notNull(),
});

export const expense = sqliteTable("expense", {
  id: text().primaryKey(),
  // JSON; merged whole.
  data: text().notNull(),
});

export const cashMovement = sqliteTable("cash_movement", {
  id: text().primaryKey(),
  date: text().notNull(),
  cents: integer().notNull(),
  reason: text().notNull(),
});

export const cashCount = sqliteTable("cash_count", {
  id: text().primaryKey(),
  date: text().notNull(),
  moment: text().notNull(),
  counted: integer().notNull(),
  expected: integer().notNull(),
  note: text().notNull(),
});

// Of this device: not merged and no marks. Fingerprints of what Google Calendar has.
export const invitation = sqliteTable("invitation", {
  appointmentId: text("appointment_id").primaryKey(),
  sent: text().notNull().default(""),
  trying: text().notNull().default(""),
  different: text().notNull().default(""),
});

export const appointment = sqliteTable("appointment", {
  id: text().primaryKey(),
  // JSON; merged whole.
  data: text().notNull(),
});

export const returnReview = sqliteTable("return_review", {
  /** The return's. */
  id: text().primaryKey(),
  // JSON; merged whole.
  data: text().notNull(),
});
