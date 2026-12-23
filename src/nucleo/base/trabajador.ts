/** Web Worker dueño del único archivo SQLite. Solo lo usa conexion.ts. */
import sqlite3InitModule, { type Database, type SAHPoolUtil, type Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { type CodigoError, ErrorBase } from "./errores";
import { ID_APLICACION } from "./migraciones";

const BASE = "/base.sqlite3";
const ENTRANTE = "/entrante.sqlite3";

export type Metodo = "run" | "all" | "values" | "get";
export type Operaciones = {
  abrir: (migraciones: readonly string[]) => void;
  consultar: (sql: string, params: unknown[], metodo: Metodo) => { rows: unknown[] };
  exportar: () => Uint8Array;
  reemplazar: (bytes: Uint8Array) => void;
  leer: (bytes: Uint8Array, consultas: readonly string[]) => unknown[][][];
  copiar: () => void;
  copias: () => string[];
  exportarCopia: (nombre: string) => Uint8Array;
  cerrar: () => void;
};
export type Pedido = { id: number; op: keyof Operaciones; args: unknown[] };
export type Respuesta = { id: number; valor?: unknown; error?: { codigo: CodigoError; mensaje: string } };

let sqlite3: Sqlite3Static;
let pool: SAHPoolUtil | undefined;
let db: Database | undefined;
let migraciones: readonly string[] = [];
let soltarCandado: (() => Promise<unknown>) | undefined;

/** opfs-sahpool admite una sola pestaña: se detecta antes de tocar los archivos. */
function tomarCandado() {
  return new Promise<boolean>((listo) => {
    let liberar = () => {};
    const pedido: Promise<unknown> = navigator.locks.request("gestor-base", { ifAvailable: true }, (candado) => {
      if (!candado) return listo(false);
      return new Promise<void>((r) => {
        liberar = r;
        soltarCandado = () => (liberar(), pedido);
        listo(true);
      });
    });
  });
}

async function instalar() {
  for (let intento = 1; ; intento++) {
    try {
      // preserveOnInitFailure: sin esto la librería BORRA la carpeta si falla al iniciar.
      // forceReinit... existe en la librería pero falta en sus tipos.
      const opciones = { name: "gestor", preserveOnInitFailure: true, forceReinitIfPreviouslyFailed: true };
      return await sqlite3.installOpfsSAHPoolVfs(opciones);
    } catch (e) {
      // Una pestaña recién cerrada tarda un instante en soltar los archivos.
      if (intento === 5) throw e;
      await new Promise((r) => setTimeout(r, 200 * intento));
    }
  }
}

async function abrir(lista: readonly string[]) {
  const sinAlmacen = () => new ErrorBase("sin-almacenamiento", "Este navegador no puede guardar datos de forma permanente. Actualízalo o usa Chrome, Edge o Safari, fuera del modo privado.");
  if (!navigator.locks) throw sinAlmacen(); // p. ej. servida por http: tampoco habrá OPFS
  if (!(await tomarCandado())) throw new ErrorBase("otra-pestana", "La app ya está abierta en otra pestaña. Ciérrala y vuelve a intentar.");
  migraciones = lista;
  sqlite3 = await sqlite3InitModule();
  try {
    pool = await instalar();
  } catch (e) {
    throw Object.assign(sinAlmacen(), { cause: e });
  }
  await pool.reserveMinimumCapacity(12);
  descartarEntrante();
  db = new pool.OpfsSAHPoolDb(BASE);
  migrar(db, true);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON");
}

/** Todas las pendientes van en una sola transacción: o queda en la última versión o como estaba. */
function migrar(base: Database, conCopia: boolean) {
  const version = Number(base.selectValue("PRAGMA user_version"));
  if (version > migraciones.length)
    throw new ErrorBase("version-nueva", "Los datos son de una versión más nueva de la app. Actualízala; no se cambió nada.");
  if (version === migraciones.length) return;
  if (conCopia && version > 0) guardarCopia("migrar");
  try {
    base.exec("PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE");
    for (let v = version; v < migraciones.length; v++) base.exec(`${migraciones[v]};\nPRAGMA user_version = ${v + 1}`);
    if (base.selectArrays("PRAGMA foreign_key_check").length) throw new Error("quedaron referencias rotas");
    base.exec("COMMIT");
  } catch (e) {
    deshacer(base);
    const error = new ErrorBase("migracion", `No se pudieron actualizar los datos; quedaron como estaban. ${(e as Error).message}`);
    throw Object.assign(error, { cause: e });
  }
}

function deshacer(base: Database) {
  if (!sqlite3.capi.sqlite3_get_autocommit(base)) base.exec("ROLLBACK");
}

/** Escribe la copia nueva antes de borrar la anterior: si se interrumpe, queda una buena. */
function guardarCopia(motivo: "migrar" | "reemplazar" | "combinar") {
  const prefijo = `/copia-antes-de-${motivo}-`;
  const anteriores = pool!.getFileNames().filter((n) => n.startsWith(prefijo));
  const nombre = `${prefijo}${new Date().toISOString().replaceAll(":", "-")}.sqlite3`;
  pool!.importDb(nombre, pool!.exportFile(BASE));
  for (const n of anteriores) if (n !== nombre) pool!.unlink(n);
}

function descartarEntrante() {
  pool!.unlink(ENTRANTE);
  pool!.unlink(`${ENTRANTE}-journal`);
}

const invalido = (detalle: string) => new ErrorBase("archivo-invalido", `El archivo no es una copia válida del gestor; no se cambió nada. ${detalle}`);

const sinEscribir = (cause: unknown) =>
  Object.assign(new ErrorBase("fallo", "No se pudo usar el almacenamiento de este dispositivo; no se cambió nada. Puede faltar espacio libre: revísalo y vuelve a intentar."), { cause });

/** Lleno, E/S o no se puede abrir: el problema es el almacenamiento, no el archivo. */
function deDisco(e: unknown) {
  const codigo = ((e as { resultCode?: number } | undefined)?.resultCode ?? 0) & 0xff;
  const { capi } = sqlite3;
  return [capi.SQLITE_FULL, capi.SQLITE_IOERR, capi.SQLITE_CANTOPEN].some((c) => c === codigo);
}

/**
 * Lo que se revisa antes de importar, para que importDb solo pueda fallar al escribir. La cabecera dice
 * cuántas páginas hay: si faltan, está recortado aunque lo que quede parezca sano.
 */
function esBaseCompleta(bytes: Uint8Array) {
  if (bytes.length < 512 || bytes.length % 512 !== 0) return false;
  if (new TextDecoder().decode(bytes.subarray(0, 16)) !== "SQLite format 3\0") return false;
  const cabecera = new DataView(bytes.buffer, bytes.byteOffset);
  const pagina = cabecera.getUint16(16);
  return bytes.length >= (pagina === 1 ? 65536 : pagina) * cabecera.getUint32(28);
}

/** El archivo se valida y migra aparte, sin tocar la base. */
function conEntrante<T>(bytes: Uint8Array, trabajo: (origen: Database, version: number) => T): T {
  let origen: Database | undefined;
  try {
    descartarEntrante();
    if (!esBaseCompleta(bytes)) throw invalido("No es una base o está incompleto.");
    pool!.importDb(ENTRANTE, bytes);
    try {
      origen = new pool!.OpfsSAHPoolDb(ENTRANTE);
      if (origen.selectValue("PRAGMA integrity_check") !== "ok") throw new Error("Está dañado.");
      if (origen.selectValue("PRAGMA application_id") !== ID_APLICACION) throw new Error("Es de otra aplicación.");
      if (origen.selectArrays("PRAGMA foreign_key_check").length) throw new Error("Tiene referencias rotas.");
    } catch (e) {
      throw deDisco(e) ? e : invalido((e as Error).message);
    }
    const version = Number(origen.selectValue("PRAGMA user_version"));
    migrar(origen, false);
    return trabajo(origen, version);
  } catch (e) {
    // Todo error propio pasa igual, salvo el que envuelve un fallo de disco al migrar.
    if (e instanceof ErrorBase && !deDisco(e.cause)) throw e;
    throw sinEscribir(e);
  } finally {
    origen?.close();
    descartarEntrante();
  }
}

/**
 * Vuelca el archivo sobre la base con la API de respaldo de SQLite, que es una sola transacción:
 * si algo falla o se interrumpe, queda la base anterior.
 */
function reemplazar(bytes: Uint8Array) {
  conEntrante(bytes, (origen) => {
    // Siempre identidad nueva: el archivo puede ser de otro dispositivo o anterior a escrituras que
    // ya vieron los demás; reutilizar esos números haría que ignoraran cambios.
    origen.exec("UPDATE local SET dispositivo = lower(hex(randomblob(16))), subida = 0, combinando = 0");
    guardarCopia("reemplazar");
    const { capi } = sqlite3;
    const respaldo = capi.sqlite3_backup_init(db!, "main", origen, "main");
    if (!respaldo) throw new ErrorBase("fallo", "No se pudo reemplazar la base; no se cambió nada.");
    const paso = capi.sqlite3_backup_step(respaldo, -1);
    const fin = capi.sqlite3_backup_finish(respaldo);
    if (paso !== capi.SQLITE_DONE || fin !== capi.SQLITE_OK) throw new ErrorBase("fallo", `No se pudo reemplazar la base; no se cambió nada (código ${paso}).`);
  });
}

/** Consulta un archivo sin tocar la base. */
function leer(bytes: Uint8Array, consultas: readonly string[]) {
  return conEntrante(bytes, (origen, version) => {
    // Al migrar aquí un archivo v1 se inventa una escritura que ningún dispositivo hizo.
    if (version < 2) origen.exec("DELETE FROM version");
    try {
      return consultas.map((c) => origen.selectArrays(c) as unknown[][]);
    } catch (e) {
      throw deDisco(e) ? e : invalido((e as Error).message);
    }
  });
}

function consultar(sql: string, params: unknown[], metodo: Metodo) {
  // Si SQLite ya deshizo solo la transacción, el rollback de Drizzle no debe tapar el error original.
  if (sql === "rollback") return deshacer(db!), { rows: [] };
  const rows = db!.exec({ sql, bind: params.length ? (params as string[]) : undefined, rowMode: "array", returnValue: "resultRows" });
  return { rows: (metodo === "get" ? rows[0] : rows) as unknown[] };
}

async function cerrar() {
  db?.close();
  db = undefined;
  pool?.pauseVfs();
  pool = undefined;
  await soltarCandado?.();
  soltarCandado = undefined;
}

const operaciones = {
  abrir,
  consultar,
  exportar: () => pool!.exportFile(BASE),
  reemplazar,
  leer,
  copiar: () => guardarCopia("combinar"),
  copias: () => pool!.getFileNames().filter((n) => n.startsWith("/copia-")).sort(),
  exportarCopia: (nombre: string) => pool!.exportFile(nombre),
  cerrar,
} satisfies { [K in keyof Operaciones]: (...args: Parameters<Operaciones[K]>) => unknown };

self.onmessage = async ({ data: { id, op, args } }: MessageEvent<Pedido>) => {
  try {
    const valor = await (operaciones[op] as (...a: unknown[]) => unknown)(...args);
    self.postMessage({ id, valor } satisfies Respuesta);
  } catch (e) {
    // Si no abrió, se suelta todo antes de avisar para que "Reintentar" funcione.
    if (op === "abrir") await cerrar().catch(() => {});
    const codigo = e instanceof ErrorBase ? e.codigo : "fallo";
    self.postMessage({ id, error: { codigo, mensaje: (e as Error).message } } satisfies Respuesta);
  }
};
