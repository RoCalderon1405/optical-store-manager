/** Web Worker that owns the only SQLite file. Only connection.ts uses it. */
import sqlite3InitModule, { type Database, type SAHPoolUtil, type Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { DatabaseError, type ErrorCode } from "./errors";
import { APPLICATION_ID } from "./migrations";

const DATABASE_FILE = "/database.sqlite3";
const INCOMING_FILE = "/incoming.sqlite3";

export type Method = "run" | "all" | "values" | "get";
/** Before what a copy is made whose previous one is kept until the work is in. */
export type CopyReason = "merge" | "import";
export type Operations = {
  open: (migrations: readonly string[]) => void;
  query: (sql: string, params: unknown[], method: Method) => { rows: unknown[] };
  exportBytes: () => Uint8Array;
  replace: (bytes: Uint8Array) => void;
  read: (bytes: Uint8Array, queries: readonly string[]) => unknown[][][];
  copy: (reason: CopyReason) => string;
  /** After a merge or an import: of its kind, keeps only this copy if it got in; otherwise removes only this one. */
  settleCopy: (name: string, done: boolean) => void;
  copies: () => string[];
  exportCopy: (name: string) => Uint8Array;
  close: () => void;
};
export type WorkerRequest = { id: number; op: keyof Operations; args: unknown[] };
/** `id` 0 answers nothing: it says that something was written. */
export type WorkerResponse = { id: number; value?: unknown; error?: { code: ErrorCode; message: string } };

let sqlite3: Sqlite3Static;
let pool: SAHPoolUtil | undefined;
let db: Database | undefined;
let migrations: readonly string[] = [];
/** Rows written by this connection the last time it was reported. */
let written = 0;
let releaseLock: (() => Promise<unknown>) | undefined;

/** opfs-sahpool allows a single tab: it is detected before touching the files. */
function acquireLock() {
  return new Promise<boolean>((done) => {
    let release = () => {};
    const request: Promise<unknown> = navigator.locks.request("manager-database", { ifAvailable: true }, (lock) => {
      if (!lock) return done(false);
      return new Promise<void>((r) => {
        release = r;
        releaseLock = () => (release(), request);
        done(true);
      });
    });
  });
}

async function install() {
  for (let attempt = 1; ; attempt++) {
    try {
      // preserveOnInitFailure: without it the library DELETES the folder if it fails to start.
      // forceReinit... exists in the library but is missing from its types.
      const options = { name: "manager", preserveOnInitFailure: true, forceReinitIfPreviouslyFailed: true };
      return await sqlite3.installOpfsSAHPoolVfs(options);
    } catch (e) {
      // A recently closed tab takes a moment to release the files.
      if (attempt === 5) throw e;
      await new Promise((r) => setTimeout(r, 200 * attempt));
    }
  }
}

async function open(list: readonly string[]) {
  const noStorage = () => new DatabaseError("no-storage", "Este navegador no puede guardar datos de forma permanente. Actualízalo o usa Chrome, Edge o Safari, fuera del modo privado.");
  if (!navigator.locks) throw noStorage(); // e.g. served over http: there will be no OPFS either
  if (!(await acquireLock())) throw new DatabaseError("other-tab", "La app ya está abierta en otra pestaña. Ciérrala y vuelve a intentar.");
  migrations = list;
  sqlite3 = await sqlite3InitModule();
  try {
    pool = await install();
  } catch (e) {
    throw Object.assign(noStorage(), { cause: e });
  }
  // Room for what is written beside what is already there, leftovers of interrupted merges included.
  await pool.reserveMinimumCapacity(Math.max(12, pool.getFileCount() + 8));
  discardIncoming();
  db = new pool.OpfsSAHPoolDb(DATABASE_FILE);
  migrate(db, true);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON");
}

/** All the pending ones go in a single transaction: it ends up either at the latest version or as it was. */
function migrate(target: Database, withCopy: boolean) {
  const version = Number(target.selectValue("PRAGMA user_version"));
  if (version > migrations.length)
    throw new DatabaseError("newer-version", "Los datos son de una versión más nueva de la app. Actualízala; no se cambió nada.");
  if (version === migrations.length) return;
  if (withCopy && version > 0) saveCopy("migrate");
  try {
    target.exec("PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE");
    for (let v = version; v < migrations.length; v++) target.exec(`${migrations[v]};\nPRAGMA user_version = ${v + 1}`);
    if (target.selectArrays("PRAGMA foreign_key_check").length) throw new Error("quedaron referencias rotas");
    target.exec("COMMIT");
  } catch (e) {
    rollback(target);
    const error = new DatabaseError("migration", `No se pudieron actualizar los datos; quedaron como estaban. ${(e as Error).message}`);
    throw Object.assign(error, { cause: e });
  }
}

function rollback(target: Database) {
  if (!sqlite3.capi.sqlite3_get_autocommit(target)) target.exec("ROLLBACK");
}

const copiesFor = (reason: string) => pool!.getFileNames().filter((n) => n.startsWith(`/copy-before-${reason}-`));

/**
 * Writes the new copy before deleting the previous one: if interrupted, a good one remains.
 * The previous merge or import copy stays until `settleCopy`: the work may still fail.
 */
function saveCopy(reason: "migrate" | "replace" | CopyReason) {
  const previous = copiesFor(reason);
  const name = `/copy-before-${reason}-${new Date().toISOString().replaceAll(":", "-")}.sqlite3`;
  pool!.importDb(name, pool!.exportFile(DATABASE_FILE));
  if (reason === "migrate" || reason === "replace") for (const n of previous) if (n !== name) pool!.unlink(n);
  return name;
}

function settleCopy(name: string, done: boolean) {
  const reason = name.startsWith("/copy-before-merge-") ? "merge" : "import";
  for (const n of done ? copiesFor(reason).filter((n) => n !== name) : [name]) pool!.unlink(n);
}

function discardIncoming() {
  pool!.unlink(INCOMING_FILE);
  pool!.unlink(`${INCOMING_FILE}-journal`);
}

const invalid = (detail: string) => new DatabaseError("invalid-file", `El archivo no es una copia válida del gestor; no se cambió nada. ${detail}`);

const writeFailed = (cause: unknown) =>
  Object.assign(new DatabaseError("failure", "No se pudo usar el almacenamiento de este dispositivo; no se cambió nada. Puede faltar espacio libre: revísalo y vuelve a intentar."), { cause });

/** Full, I/O or cannot open: the problem is the storage, not the file. */
function isDiskError(e: unknown) {
  const code = ((e as { resultCode?: number } | undefined)?.resultCode ?? 0) & 0xff;
  const { capi } = sqlite3;
  return [capi.SQLITE_FULL, capi.SQLITE_IOERR, capi.SQLITE_CANTOPEN].some((c) => c === code);
}

/**
 * What is checked before importing, so that importDb can only fail when writing. The header says
 * how many pages there are: if some are missing, it is truncated even if what remains looks healthy.
 */
function isCompleteDatabase(bytes: Uint8Array) {
  if (bytes.length < 512 || bytes.length % 512 !== 0) return false;
  if (new TextDecoder().decode(bytes.subarray(0, 16)) !== "SQLite format 3\0") return false;
  const header = new DataView(bytes.buffer, bytes.byteOffset);
  const page = header.getUint16(16);
  return bytes.length >= (page === 1 ? 65536 : page) * header.getUint32(28);
}

/** The file is validated and migrated apart, without touching the database. */
function withIncoming<T>(bytes: Uint8Array, work: (source: Database, version: number) => T): T {
  let source: Database | undefined;
  try {
    discardIncoming();
    if (!isCompleteDatabase(bytes)) throw invalid("No es una base o está incompleto.");
    pool!.importDb(INCOMING_FILE, bytes);
    try {
      source = new pool!.OpfsSAHPoolDb(INCOMING_FILE);
      if (source.selectValue("PRAGMA integrity_check") !== "ok") throw new Error("Está dañado.");
      if (source.selectValue("PRAGMA application_id") !== APPLICATION_ID) throw new Error("Es de otra aplicación.");
      if (source.selectArrays("PRAGMA foreign_key_check").length) throw new Error("Tiene referencias rotas.");
    } catch (e) {
      throw isDiskError(e) ? e : invalid((e as Error).message);
    }
    const version = Number(source.selectValue("PRAGMA user_version"));
    migrate(source, false);
    return work(source, version);
  } catch (e) {
    // Every error of our own passes as is, except one that wraps a disk failure while migrating.
    if (e instanceof DatabaseError && !isDiskError(e.cause)) throw e;
    throw writeFailed(e);
  } finally {
    source?.close();
    discardIncoming();
  }
}

/**
 * Dumps the file over the database with SQLite's backup API, which is a single transaction:
 * if something fails or is interrupted, the previous database remains.
 */
function replace(bytes: Uint8Array) {
  withIncoming(bytes, (source) => {
    // Always a new identity: the file may be from another device or older than writes that
    // the others already saw; reusing those numbers would make them ignore changes.
    source.exec("UPDATE local SET device = lower(hex(randomblob(16))), uploaded = 0, merging = 0");
    // What Google has may be newer than this file: unknown until it is asked. The rows stay, or a pending cancellation would be lost.
    // The file is already migrated; only tests of older versions open a schema without the table.
    if (source.selectValue("SELECT 1 FROM sqlite_master WHERE name = 'invitation'")) source.exec("UPDATE invitation SET sent = 'unknown', trying = '', different = ''");
    saveCopy("replace");
    const { capi } = sqlite3;
    const backup = capi.sqlite3_backup_init(db!, "main", source, "main");
    if (!backup) throw new DatabaseError("failure", "No se pudo reemplazar la base; no se cambió nada.");
    const step = capi.sqlite3_backup_step(backup, -1);
    const finish = capi.sqlite3_backup_finish(backup);
    if (step !== capi.SQLITE_DONE || finish !== capi.SQLITE_OK) throw new DatabaseError("failure", `No se pudo reemplazar la base; no se cambió nada (código ${step}).`);
  });
}

/** Queries a file without touching the database. */
function read(bytes: Uint8Array, queries: readonly string[]) {
  return withIncoming(bytes, (source, version) => {
    // Migrating a v1 file here invents a write that no device made.
    if (version < 2) source.exec("DELETE FROM version");
    try {
      return queries.map((q) => source.selectArrays(q) as unknown[][]);
    } catch (e) {
      throw isDiskError(e) ? e : invalid((e as Error).message);
    }
  });
}

function query(sql: string, params: unknown[], method: Method) {
  // If SQLite already undid the transaction by itself, Drizzle's rollback must not hide the original error.
  if (sql === "rollback") return rollback(db!), { rows: [] };
  const rows = db!.exec({ sql, bind: params.length ? (params as string[]) : undefined, rowMode: "array", returnValue: "resultRows" });
  // Reported once nothing is left open: a commit, or a write on its own. Every module goes through here.
  if (sqlite3.capi.sqlite3_get_autocommit(db!) && written !== (written = db!.changes(true))) self.postMessage({ id: 0 } satisfies WorkerResponse);
  return { rows: (method === "get" ? rows[0] : rows) as unknown[] };
}

async function close() {
  db?.close();
  db = undefined;
  pool?.pauseVfs();
  pool = undefined;
  await releaseLock?.();
  releaseLock = undefined;
}

const operations = {
  open,
  query,
  exportBytes: () => pool!.exportFile(DATABASE_FILE),
  replace,
  read,
  copy: saveCopy,
  settleCopy,
  copies: () => pool!.getFileNames().filter((n) => n.startsWith("/copy-")).sort(),
  exportCopy: (name: string) => pool!.exportFile(name),
  close,
} satisfies { [K in keyof Operations]: (...args: Parameters<Operations[K]>) => unknown };

self.onmessage = async ({ data: { id, op, args } }: MessageEvent<WorkerRequest>) => {
  try {
    const value = await (operations[op] as (...a: unknown[]) => unknown)(...args);
    self.postMessage({ id, value } satisfies WorkerResponse);
  } catch (e) {
    // If it did not open, everything is released before reporting so that "Reintentar" works.
    if (op === "open") await close().catch(() => {});
    const code = e instanceof DatabaseError ? e.code : "unexpected";
    self.postMessage({ id, error: { code, message: (e as Error).message } } satisfies WorkerResponse);
  }
};
