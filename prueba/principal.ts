import { eq, sql } from "drizzle-orm";
import { type Database, DatabaseError, openDatabase } from "../src/core/database/connection";
import { patient, payment } from "../src/core/database/schema";
import { MIGRATIONS } from "../src/core/database/migrations";
import * as encryption from "../src/core/encryption/encryption";
import * as respaldo from "../src/modulos/respaldo/casos";
import * as reglas from "../src/modulos/respaldo/dominio";
import { CAMPOS } from "../src/modulos/respaldo/repositorio";

// Acceso para las pruebas de Playwright; esta página no se publica.
const api = { encryption, respaldo, reglas, CAMPOS, openDatabase, MIGRATIONS, DatabaseError, patient, payment, eq, sql };
declare global {
  interface Window {
    prueba: typeof api;
  }
}
window.prueba = api;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
let base: Database;

function avisar(e: unknown) {
  $("error").textContent = e instanceof DatabaseError ? e.message : "No se pudo guardar. No se cambió nada.";
  $("error").hidden = false;
}

async function pintar() {
  const personas = await base.db.select().from(patient).orderBy(patient.name);
  const pagos = await base.db.select().from(payment);
  const suma = (lista: typeof pagos) => lista.reduce((t, p) => t + p.cents, 0);
  $("lista").replaceChildren(
    ...personas.map((p) => {
      const li = document.createElement("li");
      li.textContent = `${p.name} · ${p.phone} · ${pesos.format(suma(pagos.filter((x) => x.patientId === p.id)) / 100)}`;
      return li;
    }),
  );
  const select = document.querySelector("select")!;
  const elegido = select.value;
  select.replaceChildren(...personas.map((p) => new Option(p.name, p.id)));
  if (personas.some((p) => p.id === elegido)) select.value = elegido;
  $("total").textContent = pesos.format(suma(pagos) / 100);
}

function alEnviar(id: string, guardar: (campo: (nombre: string) => string) => Promise<unknown>) {
  const form = $<HTMLFormElement>(id);
  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const boton = form.querySelector("button")!;
    const datos = new FormData(form);
    boton.disabled = true; // evita guardar dos veces con doble toque
    $("error").hidden = true;
    try {
      await guardar((nombre) => String(datos.get(nombre) ?? "").trim());
      form.reset();
      await pintar();
    } catch (e) {
      avisar(e);
    } finally {
      boton.disabled = false;
    }
  });
}

alEnviar("paciente", (campo) =>
  base.db.insert(patient).values({ id: crypto.randomUUID(), name: campo("nombre"), phone: campo("telefono") }),
);
alEnviar("pago", (campo) =>
  base.db.insert(payment).values({
    id: crypto.randomUUID(),
    patientId: campo("paciente"),
    cents: Math.round(Number(campo("importe")) * 100),
    date: new Date().toLocaleDateString("en-CA"), // AAAA-MM-DD en la hora del dispositivo
  }),
);

async function iniciar() {
  $("error").hidden = $("reintentar").hidden = true;
  $("estado").textContent = "Abriendo la base…";
  try {
    base = await openDatabase();
    await pintar();
    $("contenido").hidden = false;
    $("estado").textContent = base.persistent
      ? "Guardado en este dispositivo. Almacenamiento protegido: sí."
      : "Guardado en este dispositivo. Almacenamiento protegido: no; el navegador podría borrarlo si falta espacio.";
  } catch (e) {
    $("estado").textContent = "La base no está abierta.";
    avisar(e);
    $("reintentar").hidden = false;
  }
}
$("reintentar").addEventListener("click", iniciar);

navigator.serviceWorker
  ?.register("/sw.js")
  .then(() => navigator.serviceWorker.ready)
  .then(() => ($("sin-internet").textContent = "Lista para abrir sin internet."))
  .catch(() => ($("sin-internet").textContent = "Sin internet no abrirá: el navegador no lo permitió."));

// Las pruebas de migración abren la base ellas mismas.
if (!new URLSearchParams(location.search).has("sin-abrir")) void iniciar();
