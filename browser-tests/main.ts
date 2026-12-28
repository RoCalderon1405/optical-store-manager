import "../src/app/zod";
import { eq, sql } from "drizzle-orm";
import { type Database, DatabaseError, openDatabase } from "../src/core/database/connection";
import { patient, payment } from "../src/core/database/schema";
import { MIGRATIONS } from "../src/core/database/migrations";
import * as access from "../src/modules/access/use-cases";
import * as appointments from "../src/modules/appointments/use-cases";
import * as closings from "../src/modules/closings/use-cases";
import * as dashboard from "../src/modules/dashboard/use-cases";
import * as exams from "../src/modules/exams/use-cases";
import * as expenses from "../src/modules/expenses/use-cases";
import * as inventory from "../src/modules/inventory/use-cases";
import * as patients from "../src/modules/patients/use-cases";
import * as sales from "../src/modules/sales/use-cases";
import * as store from "../src/modules/store/use-cases";
import * as encryption from "../src/core/encryption/encryption";
import { createCalendar } from "../src/core/google/calendar";
import { createDrive } from "../src/core/google/drive";
import * as backup from "../src/modules/backup/use-cases";
import * as rules from "../src/modules/backup/domain";
import { readDeviceState } from "../src/modules/backup/repository";
import { FIELDS } from "../src/modules/backup/repository";

// Access for the Playwright tests; this page is not published.
const api = { createCalendar, createDrive, readDeviceState, access, appointments, closings, dashboard, exams, expenses, inventory, patients, sales, store, encryption, backup, rules, FIELDS, openDatabase, MIGRATIONS, DatabaseError, patient, payment, eq, sql };
declare global {
  interface Window {
    testApi: typeof api;
  }
}
window.testApi = api;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
let database: Database;

function report(e: unknown) {
  $("error").textContent = e instanceof DatabaseError ? e.message : "No se pudo guardar. No se cambió nada.";
  $("error").hidden = false;
}

async function render() {
  const people = await database.db.select().from(patient).orderBy(patient.name);
  const payments = await database.db.select().from(payment);
  const sum = (list: typeof payments) => list.reduce((t, p) => t + p.cents, 0);
  $("list").replaceChildren(
    ...people.map((p) => {
      const li = document.createElement("li");
      li.textContent = `${p.name} · ${p.phone} · ${money.format(sum(payments.filter((x) => x.patientId === p.id)) / 100)}`;
      return li;
    }),
  );
  const select = document.querySelector("select")!;
  const selected = select.value;
  select.replaceChildren(...people.map((p) => new Option(p.name, p.id)));
  if (people.some((p) => p.id === selected)) select.value = selected;
  $("total").textContent = money.format(sum(payments) / 100);
}

function onSubmit(id: string, save: (field: (name: string) => string) => Promise<unknown>) {
  const form = $<HTMLFormElement>(id);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button")!;
    const data = new FormData(form);
    button.disabled = true; // avoids saving twice with a double tap
    $("error").hidden = true;
    try {
      await save((name) => String(data.get(name) ?? "").trim());
      form.reset();
      await render();
    } catch (e) {
      report(e);
    } finally {
      button.disabled = false;
    }
  });
}

onSubmit("patient", (field) =>
  database.db.insert(patient).values({ id: crypto.randomUUID(), name: field("name"), phone: field("phone") }),
);
onSubmit("payment", (field) =>
  database.db.insert(payment).values({
    id: crypto.randomUUID(),
    patientId: field("patient"),
    cents: Math.round(Number(field("amount")) * 100),
    date: new Date().toLocaleDateString("en-CA"), // YYYY-MM-DD in the device's time
  }),
);

async function start() {
  $("error").hidden = $("retry").hidden = true;
  $("status").textContent = "Abriendo la base…";
  try {
    database = await openDatabase();
    await render();
    $("content").hidden = false;
    $("status").textContent = database.persistent
      ? "Guardado en este dispositivo. Almacenamiento protegido: sí."
      : "Guardado en este dispositivo. Almacenamiento protegido: no; el navegador podría borrarlo si falta espacio.";
  } catch (e) {
    $("status").textContent = "La base no está abierta.";
    report(e);
    $("retry").hidden = false;
  }
}
$("retry").addEventListener("click", start);

navigator.serviceWorker
  ?.register("/sw.js")
  .then(() => navigator.serviceWorker.ready)
  .then(() => ($("offline").textContent = "Lista para abrir sin internet."))
  .catch(() => ($("offline").textContent = "Sin internet no abrirá: el navegador no lo permitió."));

// The migration tests open the database themselves.
if (!new URLSearchParams(location.search).has("no-open")) void start();
