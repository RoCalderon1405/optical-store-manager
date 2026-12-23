/** La base local contra la página real en Edge, con perfil en disco. Solo datos ficticios. */
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { type BrowserContext, chromium, expect, type Page, test as pruebaBase } from "@playwright/test";
import { preview } from "vite";
import type { Base } from "../src/nucleo/base/conexion";

declare global {
  interface Window {
    base: Base;
  }
}

/** Abre un navegador completo sobre el mismo perfil; cerrarlo equivale a cerrar la app. */
const test = pruebaBase.extend<{ navegador: () => Promise<BrowserContext> }>({
  navegador: async ({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, locale, timezoneId, baseURL }, use) => {
    const perfil = mkdtempSync(path.join(tmpdir(), "gestor-prueba-"));
    const abiertos: BrowserContext[] = [];
    await use(async () => {
      const c = await chromium.launchPersistentContext(perfil, { channel: "msedge", viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, locale, timezoneId, baseURL });
      abiertos.push(c);
      return c;
    });
    for (const c of abiertos) await c.close();
    rmSync(perfil, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
});

async function visitar(contexto: BrowserContext, url = "/") {
  const pagina = await contexto.newPage();
  await pagina.goto(url);
  return pagina;
}
const lista = (p: Page) => p.locator("#lista");

async function agregarPaciente(p: Page, nombre: string) {
  await p.getByLabel("Nombre").fill(nombre);
  await p.getByLabel("Teléfono").fill("449 000 0000");
  await p.getByRole("button", { name: "Agregar paciente" }).click();
  await expect(lista(p)).toContainText(nombre);
}
async function agregarPago(p: Page, nombre: string, importe: string) {
  await p.getByLabel("De quién").selectOption({ label: nombre });
  await p.getByLabel("Importe en pesos").fill(importe);
  await p.getByRole("button", { name: "Agregar pago" }).click();
}

/** Página con la base abierta por la prueba, con las migraciones originales más las extra. */
async function conBase(contexto: BrowserContext) {
  const pagina = await visitar(contexto, "/?sin-abrir");
  await pagina.waitForFunction(() => !!window.prueba);
  return pagina;
}
/** Devuelve el código de error, o "abierta". */
const abrir = (p: Page, extra: string[] = []) =>
  p.evaluate(async (extra) => {
    try {
      window.base = await window.prueba.abrirBase([...window.prueba.MIGRACIONES, ...extra]);
      return "abierta";
    } catch (e) {
      return (e as { codigo: string }).codigo;
    }
  }, extra);
const cerrar = (p: Page) => p.evaluate(() => window.base.cerrar());
const sembrar = (p: Page, nombre = "Persona Ficticia") =>
  p.evaluate(async (nombre) => {
    const { paciente, pago } = window.prueba;
    const id = crypto.randomUUID();
    await window.base.db.insert(paciente).values({ id, nombre, telefono: "449" });
    await window.base.db.insert(pago).values({ id: crypto.randomUUID(), pacienteId: id, centavos: 15050, fecha: "2026-12-23" });
  }, nombre);
const estado = (p: Page) =>
  p.evaluate(async () => {
    const { sql } = window.prueba;
    const valores = async (consulta: string) => (await window.base.db.values(sql.raw(consulta))).map((f) => (f as unknown[]).join("|"));
    return {
      version: (await valores("PRAGMA user_version"))[0],
      columnas: await valores("SELECT name FROM pragma_table_info('paciente')"),
      pacientes: await valores("SELECT nombre FROM paciente ORDER BY nombre"),
      pagos: await valores("SELECT centavos, fecha FROM pago"),
    };
  });
const huella = (p: Page) =>
  p.evaluate(async () => {
    const resumen = await crypto.subtle.digest("SHA-256", new Uint8Array(await window.base.exportar()));
    return Array.from(new Uint8Array(resumen), (b) => b.toString(16).padStart(2, "0")).join("");
  });

test("los datos siguen al cerrar el navegador por completo", async ({ navegador }, info) => {
  let contexto = await navegador();
  let pagina = await contexto.newPage();
  const respuesta = await pagina.goto("/");
  expect(respuesta!.headers()["content-security-policy"]).toContain("script-src 'self' 'wasm-unsafe-eval'");
  const errores: string[] = [];
  pagina.on("pageerror", (e) => errores.push(e.message));
  await expect(pagina.locator("#estado")).toContainText("Almacenamiento protegido:");
  await agregarPaciente(pagina, "Persona Ficticia");
  await agregarPago(pagina, "Persona Ficticia", "150.50");
  await expect(pagina.locator("#total")).toHaveText("$150.50");
  await info.attach("estado", { body: (await pagina.locator("#estado").textContent())!, contentType: "text/plain" });
  console.log(`[${info.project.name}] ${await pagina.locator("#estado").textContent()}`);
  await pagina.screenshot({ path: `test-results/prueba/capturas/${info.project.name}-lista.png`, fullPage: true });
  await contexto.close();

  contexto = await navegador();
  pagina = await visitar(contexto);
  await expect(lista(pagina)).toContainText("Persona Ficticia · 449 000 0000 · $150.50");
  await expect(pagina.locator("#total")).toHaveText("$150.50");
  expect(errores).toEqual([]);
});

test("abre, consulta y guarda sin internet y sin servidor", async ({ navegador }) => {
  // Servidor propio que se apaga: así no queda duda de que nada sale de la red.
  const servidor = await preview({ configFile: path.join(import.meta.dirname, "vite.config.ts"), preview: { port: 0 }, logLevel: "warn" });
  const url = servidor.resolvedUrls!.local[0]!;
  let contexto = await navegador();
  let pagina = await visitar(contexto, url);
  await expect(pagina.locator("#sin-internet")).toHaveText("Lista para abrir sin internet.");
  await agregarPaciente(pagina, "Antes Ficticio");
  await contexto.close();
  (servidor.httpServer as Server).closeAllConnections();
  await servidor.close();

  contexto = await navegador();
  await contexto.setOffline(true);
  pagina = await visitar(contexto, url);
  await expect(lista(pagina)).toContainText("Antes Ficticio");
  await agregarPaciente(pagina, "Después Ficticio");
  await pagina.reload();
  await expect(lista(pagina)).toContainText("Después Ficticio");
});

test("una transacción que falla no deja nada y dos a la vez no se mezclan", async ({ navegador }) => {
  const pagina = await conBase(await navegador());
  expect(await abrir(pagina)).toBe("abierta");
  const resultado = await pagina.evaluate(async () => {
    const { paciente } = window.prueba;
    const { db } = window.base;
    const persona = (nombre: string) => ({ id: crypto.randomUUID(), nombre, telefono: "" });
    const pausa = () => new Promise((r) => setTimeout(r, 100));
    let tardia: (() => Promise<unknown>) | undefined;

    const falla = db.transaction(async (tx) => {
      tardia = async () => await tx.insert(paciente).values(persona("Tardía"));
      await tx.insert(paciente).values(persona("Deshecha"));
      await pausa();
      throw new Error("a la mitad");
    });
    const suelta = db.insert(paciente).values(persona("Suelta")).then(() => "guardada");
    const otra = db.transaction(async (tx) => {
      await tx.insert(paciente).values(persona("Otra 1"));
      await pausa();
      await tx.insert(paciente).values(persona("Otra 2"));
      return "guardada";
    });
    const mala = db.transaction(async (tx) => {
      await tx.insert(paciente).values(persona("También deshecha"));
      await tx.insert(paciente).values(persona("  ")); // lo rechaza la base
    });
    const fin = await Promise.allSettled([falla, suelta, otra, mala]);
    const despues = await tardia!().then(() => "se coló", () => "rechazada");
    return {
      fin: fin.map((f) => f.status),
      despues,
      nombres: (await db.select().from(paciente).orderBy(paciente.nombre)).map((p) => p.nombre),
    };
  });
  expect(resultado).toEqual({
    fin: ["rejected", "fulfilled", "fulfilled", "rejected"],
    despues: "rechazada",
    nombres: ["Otra 1", "Otra 2", "Suelta"],
  });
});

test("cerrar la app a media transacción no deja nada", async ({ navegador }) => {
  let contexto = await navegador();
  let pagina = await conBase(contexto);
  await abrir(pagina);
  await sembrar(pagina);
  await pagina.evaluate(async () => {
    const { paciente } = window.prueba;
    await new Promise<void>((escrita) => {
      void window.base.db.transaction(async (tx) => {
        // Suficiente volumen para que SQLite ya haya escrito en el archivo antes del corte.
        for (let i = 0; i < 40; i++) await tx.insert(paciente).values({ id: crypto.randomUUID(), nombre: "x".repeat(200_000), telefono: "" });
        escrita();
        await new Promise(() => {});
      });
    });
  });
  await contexto.close();

  contexto = await navegador();
  pagina = await conBase(contexto);
  expect(await abrir(pagina)).toBe("abierta");
  expect((await estado(pagina)).pacientes).toEqual(["Persona Ficticia"]);
});

test("migrar conserva los datos y guarda una copia recuperable", async ({ navegador }) => {
  const pagina = await conBase(await navegador());
  await abrir(pagina);
  await sembrar(pagina);
  await cerrar(pagina);

  expect(await abrir(pagina, ["ALTER TABLE paciente ADD COLUMN correo TEXT"])).toBe("abierta");
  const migrada = await estado(pagina);
  expect(migrada).toMatchObject({ version: "2", pacientes: ["Persona Ficticia"], pagos: ["15050|2026-12-23"] });
  expect(migrada.columnas).toContain("correo");

  // La copia es la base de la versión 1 y se puede volver a cargar.
  const copias = await pagina.evaluate(async () => {
    const nombres = await window.base.copias();
    const bytes = await window.base.exportarCopia(nombres[0]!);
    const version = new DataView(new Uint8Array(bytes).buffer).getUint32(60);
    await window.base.reemplazar(bytes);
    return { total: nombres.length, version };
  });
  expect(copias).toEqual({ total: 1, version: 1 });
  expect(await estado(pagina)).toMatchObject({ version: "2", pacientes: ["Persona Ficticia"] });
});

test("una migración que falla deja todo igual", async ({ navegador }) => {
  const pagina = await conBase(await navegador());
  await abrir(pagina);
  await sembrar(pagina);
  const antes = await estado(pagina);
  const bytes = await huella(pagina);
  await cerrar(pagina);

  const rota = ["ALTER TABLE paciente ADD COLUMN correo TEXT", "UPDATE paciente SET nombre = 'Cambiada'; INSERT INTO no_existe VALUES (1)"];
  expect(await abrir(pagina, rota)).toBe("migracion");
  expect(await abrir(pagina, rota)).toBe("migracion"); // repetir tampoco daña
  expect(await abrir(pagina)).toBe("abierta");
  expect(await estado(pagina)).toEqual(antes);
  expect(await huella(pagina)).toBe(bytes);
});

test("una base de una versión más nueva se rechaza sin tocarla", async ({ navegador }) => {
  const pagina = await conBase(await navegador());
  const nueva = ["ALTER TABLE paciente ADD COLUMN correo TEXT"];
  await abrir(pagina, nueva);
  await sembrar(pagina);
  const bytes = await huella(pagina);
  await cerrar(pagina);

  expect(await abrir(pagina)).toBe("version-nueva");
  expect(await abrir(pagina, nueva)).toBe("abierta");
  expect(await huella(pagina)).toBe(bytes);
});

test("reemplazar con un archivo malo no cambia nada; con uno bueno funciona", async ({ navegador }) => {
  const contexto = await navegador();
  const pagina = await conBase(contexto);
  await abrir(pagina);
  await sembrar(pagina, "Respaldada");
  await pagina.evaluate(async () => {
    Object.assign(window, { bueno: await window.base.exportar() });
  });
  await sembrar(pagina, "Posterior");
  const bytes = await huella(pagina);

  const rechazos = await pagina.evaluate(async () => {
    const bueno = new Uint8Array((window as unknown as { bueno: Uint8Array }).bueno);
    const danado = bueno.slice();
    danado.fill(0x5a, 4096, 4096 * 3); // encabezado correcto, páginas basura
    const ajeno = bueno.slice();
    ajeno.fill(0, 68, 72); // sin la marca del gestor
    const nuevo = bueno.slice();
    nuevo[63] = 99; // user_version
    const casos = [new TextEncoder().encode("esto no es una base"), bueno.slice(0, 1000), bueno.slice(0, bueno.length - 4096), danado, ajeno, nuevo];
    const codigos: string[] = [];
    for (const caso of casos) codigos.push(await window.base.reemplazar(caso).then(() => "reemplazó", (e: { codigo: string }) => e.codigo));
    return codigos;
  });
  expect(rechazos).toEqual([...Array(5).fill("archivo-invalido"), "version-nueva"]);
  expect(await huella(pagina)).toBe(bytes);

  await pagina.evaluate(() => window.base.reemplazar((window as unknown as { bueno: Uint8Array }).bueno));
  expect((await estado(pagina)).pacientes).toEqual(["Respaldada"]);
  // La copia previa permite deshacer.
  const copias = await pagina.evaluate(() => window.base.copias());
  expect(copias).toHaveLength(1);
  await pagina.close();

  const otra = await conBase(contexto);
  await abrir(otra);
  expect((await estado(otra)).pacientes).toEqual(["Respaldada"]);
  await otra.evaluate(async (nombre) => window.base.reemplazar(await window.base.exportarCopia(nombre)), copias[0]!);
  expect((await estado(otra)).pacientes).toEqual(["Posterior", "Respaldada"]);
});

test("los pagos no se editan ni se borran y las referencias se respetan", async ({ navegador }) => {
  const pagina = await conBase(await navegador());
  await abrir(pagina);
  await sembrar(pagina);
  const antes = await estado(pagina);
  const intentos = await pagina.evaluate(async () => {
    const { pago, paciente, sql } = window.prueba;
    const { db } = window.base;
    const [fila] = await db.select().from(pago);
    const intentar = async (accion: () => PromiseLike<unknown>) => {
      try {
        await accion();
        return "permitido";
      } catch (e) {
        return String((e as { cause?: Error }).cause?.message ?? (e as Error).message).replace(/^SQLITE_\w+: sqlite3 result code \d+: /, "");
      }
    };
    return [
      await intentar(() => db.update(pago).set({ centavos: 1 })),
      await intentar(() => db.delete(pago)),
      await intentar(() => db.run(sql`INSERT OR REPLACE INTO pago VALUES (${fila!.id}, ${fila!.pacienteId}, 1, '2026-12-23')`)),
      await intentar(() => db.delete(paciente)),
      await intentar(() => db.insert(pago).values({ ...fila!, id: "otro", pacienteId: "no-existe" })),
      await intentar(() => db.insert(pago).values({ ...fila!, id: "otro", centavos: 10.5 })),
    ];
  });
  expect(intentos).toEqual([
    expect.stringContaining("Los pagos no se editan"),
    expect.stringContaining("Los pagos no se borran"),
    expect.stringContaining("Los pagos no se borran"),
    expect.stringContaining("FOREIGN KEY"),
    expect.stringContaining("FOREIGN KEY"),
    expect.stringContaining("cannot store REAL"),
  ]);
  expect(await estado(pagina)).toEqual(antes);
});

test("la segunda pestaña recibe el aviso y los datos quedan bien", async ({ navegador }, info) => {
  const contexto = await navegador();
  const primera = await visitar(contexto);
  await agregarPaciente(primera, "Primera Ficticia");

  const segunda = await visitar(contexto);
  await expect(segunda.getByRole("alert")).toContainText("La app ya está abierta en otra pestaña");
  await expect(segunda.locator("#contenido")).toBeHidden();
  await segunda.screenshot({ path: `test-results/prueba/capturas/${info.project.name}-segunda-pestana.png`, fullPage: true });
  await segunda.getByRole("button", { name: "Reintentar" }).click();
  await expect(segunda.getByRole("alert")).toContainText("otra pestaña");
  await agregarPaciente(primera, "Sigue Ficticia");

  await primera.close();
  await segunda.getByRole("button", { name: "Reintentar" }).click();
  await expect(lista(segunda)).toContainText("Primera Ficticia");
  await expect(lista(segunda)).toContainText("Sigue Ficticia");
});

/** Sirve el worker sin poder tomar los archivos de la base, como ante un fallo pasajero. */
const sinArchivos = (c: BrowserContext) =>
  c.route(/trabajador.*\.js$/, async (ruta) => {
    const respuesta = await ruta.fetch();
    // Solo fallan los archivos de la base: la librería alcanza a iniciar y tiene que abortar a medias.
    const romper = `const abrirReal = FileSystemFileHandle.prototype.createSyncAccessHandle;
      FileSystemFileHandle.prototype.createSyncAccessHandle = function () {
        return this.name.startsWith(".opfs") ? abrirReal.call(this) : Promise.reject(new DOMException("roto", "InvalidStateError"));
      };`;
    await ruta.fulfill({ response: respuesta, body: romper + "\n" + (await respuesta.text()) });
  });

test("sin almacenamiento permanente avisa, no usa memoria y no borra lo que había", async ({ navegador }) => {
  const contexto = await navegador();
  await contexto.addInitScript(() => Object.defineProperty(navigator, "serviceWorker", { value: undefined }));
  const pagina = await visitar(contexto);
  await agregarPaciente(pagina, "Persona Ficticia");

  await sinArchivos(contexto);
  await pagina.reload();
  await expect(pagina.getByRole("alert")).toContainText("no puede guardar datos de forma permanente");
  await expect(pagina.locator("#contenido")).toBeHidden();

  await contexto.unrouteAll();
  await pagina.getByRole("button", { name: "Reintentar" }).click();
  await expect(lista(pagina)).toContainText("Persona Ficticia");
});

test("un fallo de disco a media sustitución deja la base anterior", async ({ navegador }) => {
  const contexto = await navegador();
  await contexto.addInitScript(() => Object.defineProperty(navigator, "serviceWorker", { value: undefined }));
  // Al avisarle, el worker escribe dos veces más en la base y luego el disco deja de responder.
  await contexto.route(/trabajador.*\.js$/, async (ruta) => {
    const respuesta = await ruta.fetch();
    const romper = `let quedan = Infinity;
      new BroadcastChannel("romper").onmessage = () => { quedan = 2; };
      const escribir = FileSystemSyncAccessHandle.prototype.write;
      FileSystemSyncAccessHandle.prototype.write = function (datos, opciones) {
        const ruta = new Uint8Array(14);
        this.read(ruta, { at: 0 });
        if (new TextDecoder().decode(ruta) === "/base.sqlite3\\0" && opciones.at >= 4096 && quedan-- <= 0) throw new DOMException("lleno", "QuotaExceededError");
        return escribir.call(this, datos, opciones);
      };`;
    await ruta.fulfill({ response: respuesta, body: `${romper}\n${await respuesta.text()}` });
  });
  let pagina = await conBase(contexto);
  await abrir(pagina);
  await sembrar(pagina, "E".repeat(30_000));
  await pagina.evaluate(async () => {
    Object.assign(window, { entrante: await window.base.exportar() });
    await window.base.db.update(window.prueba.paciente).set({ nombre: "A".repeat(30_000) });
  });
  const antes = await estado(pagina);
  const resultado = await pagina.evaluate(async () => {
    new BroadcastChannel("romper").postMessage(1);
    await new Promise((r) => setTimeout(r, 200));
    return window.base.reemplazar((window as unknown as { entrante: Uint8Array }).entrante).then(
      () => "reemplazó",
      () => "falló",
    );
  });
  expect(resultado).toBe("falló");
  await pagina.close();

  await contexto.unrouteAll();
  pagina = await conBase(contexto);
  expect(await abrir(pagina)).toBe("abierta");
  expect(await estado(pagina)).toEqual(antes);
});
