/** La base local contra la página real en Edge, con perfil en disco. Solo datos ficticios. */
import type { Server } from "node:http";
import path from "node:path";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { preview } from "vite";
import { abrir, cerrar, conBase, discoRompible, estado, huella, romperDisco, sembrar, test, visitar } from "./ayuda";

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
    const { patient } = window.prueba;
    const { db } = window.base;
    const persona = (name: string) => ({ id: crypto.randomUUID(), name, phone: "" });
    const pausa = () => new Promise((r) => setTimeout(r, 100));
    let tardia: (() => Promise<unknown>) | undefined;

    const falla = db.transaction(async (tx) => {
      tardia = async () => await tx.insert(patient).values(persona("Tardía"));
      await tx.insert(patient).values(persona("Deshecha"));
      await pausa();
      throw new Error("a la mitad");
    });
    const suelta = db.insert(patient).values(persona("Suelta")).then(() => "guardada");
    const otra = db.transaction(async (tx) => {
      await tx.insert(patient).values(persona("Otra 1"));
      await pausa();
      await tx.insert(patient).values(persona("Otra 2"));
      return "guardada";
    });
    const mala = db.transaction(async (tx) => {
      await tx.insert(patient).values(persona("También deshecha"));
      await tx.insert(patient).values(persona("  ")); // lo rechaza la base
    });
    const fin = await Promise.allSettled([falla, suelta, otra, mala]);
    const despues = await tardia!().then(() => "se coló", () => "rechazada");
    return {
      fin: fin.map((f) => f.status),
      despues,
      nombres: (await db.select().from(patient).orderBy(patient.name)).map((p) => p.name),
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
    const { patient } = window.prueba;
    await new Promise<void>((escrita) => {
      void window.base.db.transaction(async (tx) => {
        // Suficiente volumen para que SQLite ya haya escrito en el archivo antes del corte.
        for (let i = 0; i < 40; i++) await tx.insert(patient).values({ id: crypto.randomUUID(), name: "x".repeat(200_000), phone: "" });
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

  expect(await abrir(pagina, ["ALTER TABLE patient ADD COLUMN correo TEXT"])).toBe("abierta");
  const migrada = await estado(pagina);
  const originales = await pagina.evaluate(() => window.prueba.MIGRATIONS.length);
  const ultima = String(originales + 1);
  expect(migrada).toMatchObject({ version: ultima, pacientes: ["Persona Ficticia"], pagos: ["15050|2026-12-23"] });
  expect(migrada.columnas).toContain("correo");

  // La copia es la base de la versión 1 y se puede volver a cargar.
  const copias = await pagina.evaluate(async () => {
    const nombres = await window.base.copies();
    const bytes = await window.base.exportCopy(nombres[0]!);
    const version = new DataView(new Uint8Array(bytes).buffer).getUint32(60);
    await window.base.replace(bytes);
    return { total: nombres.length, version };
  });
  expect(copias).toEqual({ total: 1, version: originales });
  expect(await estado(pagina)).toMatchObject({ version: ultima, pacientes: ["Persona Ficticia"] });
});

test("una migración que falla deja todo igual", async ({ navegador }) => {
  const pagina = await conBase(await navegador());
  await abrir(pagina);
  await sembrar(pagina);
  const antes = await estado(pagina);
  const bytes = await huella(pagina);
  await cerrar(pagina);

  const rota = ["ALTER TABLE patient ADD COLUMN correo TEXT", "UPDATE patient SET name = 'Cambiada'; INSERT INTO no_existe VALUES (1)"];
  expect(await abrir(pagina, rota)).toBe("migration");
  expect(await abrir(pagina, rota)).toBe("migration"); // repetir tampoco daña
  expect(await abrir(pagina)).toBe("abierta");
  expect(await estado(pagina)).toEqual(antes);
  expect(await huella(pagina)).toBe(bytes);
});

test("una base de una versión más nueva se rechaza sin tocarla", async ({ navegador }) => {
  const pagina = await conBase(await navegador());
  const nueva = ["ALTER TABLE patient ADD COLUMN correo TEXT"];
  await abrir(pagina, nueva);
  await sembrar(pagina);
  const bytes = await huella(pagina);
  await cerrar(pagina);

  expect(await abrir(pagina)).toBe("newer-version");
  expect(await abrir(pagina, nueva)).toBe("abierta");
  expect(await huella(pagina)).toBe(bytes);
});

test("reemplazar con un archivo malo no cambia nada; con uno bueno funciona", async ({ navegador }) => {
  const contexto = await navegador();
  const pagina = await conBase(contexto);
  await abrir(pagina);
  await sembrar(pagina, "Respaldada");
  await pagina.evaluate(async () => {
    Object.assign(window, { bueno: await window.base.exportBytes() });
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
    for (const caso of casos) codigos.push(await window.base.replace(caso).then(() => "reemplazó", (e: { code: string }) => e.code));
    return codigos;
  });
  expect(rechazos).toEqual([...Array(5).fill("invalid-file"), "newer-version"]);
  expect(await huella(pagina)).toBe(bytes);

  await pagina.evaluate(() => window.base.replace((window as unknown as { bueno: Uint8Array }).bueno));
  expect((await estado(pagina)).pacientes).toEqual(["Respaldada"]);
  // La copia previa permite deshacer.
  const copias = await pagina.evaluate(() => window.base.copies());
  expect(copias).toHaveLength(1);
  await pagina.close();

  const otra = await conBase(contexto);
  await abrir(otra);
  expect((await estado(otra)).pacientes).toEqual(["Respaldada"]);
  await otra.evaluate(async (nombre) => window.base.replace(await window.base.exportCopy(nombre)), copias[0]!);
  expect((await estado(otra)).pacientes).toEqual(["Posterior", "Respaldada"]);
});

test("los pagos no se editan ni se borran y las referencias se respetan", async ({ navegador }) => {
  const pagina = await conBase(await navegador());
  await abrir(pagina);
  await sembrar(pagina);
  const antes = await estado(pagina);
  const intentos = await pagina.evaluate(async () => {
    const { payment, patient, sql } = window.prueba;
    const { db } = window.base;
    const [fila] = await db.select().from(payment);
    const intentar = async (accion: () => PromiseLike<unknown>) => {
      try {
        await accion();
        return "permitido";
      } catch (e) {
        return String((e as { cause?: Error }).cause?.message ?? (e as Error).message).replace(/^SQLITE_\w+: sqlite3 result code \d+: /, "");
      }
    };
    return [
      await intentar(() => db.update(payment).set({ cents: 1 })),
      await intentar(() => db.delete(payment)),
      await intentar(() => db.run(sql`INSERT OR REPLACE INTO payment VALUES (${fila!.id}, ${fila!.patientId}, 1, '2026-12-23')`)),
      await intentar(() => db.delete(patient)),
      await intentar(() => db.insert(payment).values({ ...fila!, id: "otro", patientId: "no-existe" })),
      await intentar(() => db.insert(payment).values({ ...fila!, id: "otro", cents: 10.5 })),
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
  c.route(/\/worker-[^/]*\.js$/, async (ruta) => {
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
  await discoRompible(contexto);
  let pagina = await conBase(contexto);
  await abrir(pagina);
  await sembrar(pagina, "E".repeat(30_000));
  await pagina.evaluate(async () => {
    Object.assign(window, { entrante: await window.base.exportBytes() });
    await window.base.db.update(window.prueba.patient).set({ name: "A".repeat(30_000) });
  });
  const antes = await estado(pagina);
  // Escribe dos veces más en la base y luego el disco deja de responder.
  await romperDisco(pagina, "/database.sqlite3", 2);
  const resultado = await pagina.evaluate(async () => {
    return window.base.replace((window as unknown as { entrante: Uint8Array }).entrante).then(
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
