/** Ayudantes de las pruebas en Edge con perfil en disco. Solo datos ficticios. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type BrowserContext, chromium, type Page, test as pruebaBase } from "@playwright/test";
import type { Database } from "../src/core/database/connection";

declare global {
  interface Window {
    base: Database;
  }
}

/**
 * Abre un navegador completo sobre un perfil en disco; cerrarlo equivale a cerrar la app.
 * Cada nombre de dispositivo tiene su propio perfil.
 */
export const test = pruebaBase.extend<{ navegador: (dispositivo?: string) => Promise<BrowserContext> }>({
  navegador: async ({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, locale, timezoneId, baseURL }, use) => {
    const perfiles = mkdtempSync(path.join(tmpdir(), "gestor-prueba-"));
    const abiertos: BrowserContext[] = [];
    await use(async (dispositivo = "uno") => {
      const c = await chromium.launchPersistentContext(path.join(perfiles, dispositivo), { channel: "msedge", viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, locale, timezoneId, baseURL });
      abiertos.push(c);
      return c;
    });
    for (const c of abiertos) await c.close();
    rmSync(perfiles, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
});

export async function visitar(contexto: BrowserContext, url = "/") {
  const pagina = await contexto.newPage();
  await pagina.goto(url);
  return pagina;
}
/** Página con la base abierta por la prueba, con las migraciones originales más las extra. */
export async function conBase(contexto: BrowserContext) {
  const pagina = await visitar(contexto, "/?sin-abrir");
  await pagina.waitForFunction(() => !!window.prueba);
  return pagina;
}
/** Devuelve el código de error, o "abierta". */
export const abrir = (p: Page, extra: string[] = []) =>
  p.evaluate(async (extra) => {
    try {
      window.base = await window.prueba.openDatabase([...window.prueba.MIGRATIONS, ...extra]);
      return "abierta";
    } catch (e) {
      return (e as { code: string }).code;
    }
  }, extra);
export const cerrar = (p: Page) => p.evaluate(() => window.base.close());
export const sembrar = (p: Page, nombre = "Persona Ficticia") =>
  p.evaluate(async (nombre) => {
    const { patient, payment } = window.prueba;
    const id = crypto.randomUUID();
    await window.base.db.insert(patient).values({ id, name: nombre, phone: "449" });
    await window.base.db.insert(payment).values({ id: crypto.randomUUID(), patientId: id, cents: 15050, date: "2026-12-23" });
  }, nombre);
export const estado = (p: Page) =>
  p.evaluate(async () => {
    const { sql } = window.prueba;
    const valores = async (consulta: string) => (await window.base.db.values(sql.raw(consulta))).map((f) => (f as unknown[]).join("|"));
    return {
      version: (await valores("PRAGMA user_version"))[0],
      columnas: await valores("SELECT name FROM pragma_table_info('patient')"),
      pacientes: await valores("SELECT name FROM patient ORDER BY name"),
      pagos: await valores("SELECT cents, date FROM payment"),
    };
  });
export const huella = (p: Page) =>
  p.evaluate(async () => {
    const resumen = await crypto.subtle.digest("SHA-256", new Uint8Array(await window.base.exportBytes()));
    return Array.from(new Uint8Array(resumen), (b) => b.toString(16).padStart(2, "0")).join("");
  });

/**
 * Antes de abrir páginas: permite que las escrituras del worker fallen como con el disco lleno.
 * Sin service worker, que serviría el worker sin pasar por aquí.
 */
export async function discoRompible(contexto: BrowserContext) {
  await contexto.addInitScript(() => Object.defineProperty(navigator, "serviceWorker", { value: undefined }));
  await contexto.route(/\/worker-[^/]*\.js$/, async (ruta) => {
    const respuesta = await ruta.fetch();
    const romper = `let roto, quedan = 0;
      new BroadcastChannel("romper").onmessage = ({ data }) => { roto = data.archivo; quedan = data.despues; };
      const escribir = FileSystemSyncAccessHandle.prototype.write;
      FileSystemSyncAccessHandle.prototype.write = function (datos, opciones) {
        const nombre = new Uint8Array(64);
        this.read(nombre, { at: 0 });
        if (opciones.at >= 4096 && new TextDecoder().decode(nombre).split("\\0")[0] === roto && quedan-- <= 0) throw new DOMException("lleno", "QuotaExceededError");
        return escribir.call(this, datos, opciones);
      };`;
    await ruta.fulfill({ response: respuesta, body: `${romper}\n${await respuesta.text()}` });
  });
}
/**
 * Falla la escritura en `archivo` tras `despues` intentos; "" es un archivo que se está importando
 * (aún sin nombre). Sin `archivo`, el disco se recupera.
 */
export const romperDisco = (p: Page, archivo?: string, despues = 0) =>
  p.evaluate(
    async (v) => {
      new BroadcastChannel("romper").postMessage(v);
      await new Promise((r) => setTimeout(r, 200));
    },
    { archivo, despues },
  );
