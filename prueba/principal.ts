import { eq, sql } from "drizzle-orm";
import { abrirBase, type Base, ErrorBase } from "../src/nucleo/base/conexion";
import { paciente, pago } from "../src/nucleo/base/esquema";
import { MIGRACIONES } from "../src/nucleo/base/migraciones";
import * as cifrado from "../src/nucleo/cifrado/cifrado";
import * as respaldo from "../src/modulos/respaldo/casos";
import * as reglas from "../src/modulos/respaldo/dominio";
import { CAMPOS } from "../src/modulos/respaldo/repositorio";

// Acceso para las pruebas de Playwright; esta página no se publica.
const api = { cifrado, respaldo, reglas, CAMPOS, abrirBase, MIGRACIONES, ErrorBase, paciente, pago, eq, sql };
declare global {
  interface Window {
    prueba: typeof api;
  }
}
window.prueba = api;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
let base: Base;

function avisar(e: unknown) {
  $("error").textContent = e instanceof ErrorBase ? e.message : "No se pudo guardar. No se cambió nada.";
  $("error").hidden = false;
}

async function pintar() {
  const personas = await base.db.select().from(paciente).orderBy(paciente.nombre);
  const pagos = await base.db.select().from(pago);
  const suma = (lista: typeof pagos) => lista.reduce((t, p) => t + p.centavos, 0);
  $("lista").replaceChildren(
    ...personas.map((p) => {
      const li = document.createElement("li");
      li.textContent = `${p.nombre} · ${p.telefono} · ${pesos.format(suma(pagos.filter((x) => x.pacienteId === p.id)) / 100)}`;
      return li;
    }),
  );
  const select = document.querySelector("select")!;
  const elegido = select.value;
  select.replaceChildren(...personas.map((p) => new Option(p.nombre, p.id)));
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
  base.db.insert(paciente).values({ id: crypto.randomUUID(), nombre: campo("nombre"), telefono: campo("telefono") }),
);
alEnviar("pago", (campo) =>
  base.db.insert(pago).values({
    id: crypto.randomUUID(),
    pacienteId: campo("paciente"),
    centavos: Math.round(Number(campo("importe")) * 100),
    fecha: new Date().toLocaleDateString("en-CA"), // AAAA-MM-DD en la hora del dispositivo
  }),
);

async function iniciar() {
  $("error").hidden = $("reintentar").hidden = true;
  $("estado").textContent = "Abriendo la base…";
  try {
    base = await abrirBase();
    await pintar();
    $("contenido").hidden = false;
    $("estado").textContent = base.persistente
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
