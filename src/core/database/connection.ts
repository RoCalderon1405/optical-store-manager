/** The only connection to the local database. */
import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import { DatabaseError } from "./errors";
import { MIGRATIONS } from "./migrations";
import type { CopyReason, Method, Operations, WorkerRequest, WorkerResponse } from "./worker";

export { DatabaseError } from "./errors";

export type Transaction = Parameters<Parameters<SqliteRemoteDatabase["transaction"]>[0]>[0];

export type Database = {
  /**
   * `db.transaction` is exclusive. Inside it only `tx` is used:
   * calling `db`, `exportBytes` or `replace` there waits for its turn forever.
   */
  db: SqliteRemoteDatabase;
  /** Calls `listener` after something was written; returns how to stop. */
  onChange(listener: () => void): () => void;
  /** true if the browser promised not to delete the data for lack of space. */
  persistent: boolean;
  exportBytes(): Promise<Uint8Array>;
  /** Replaces the whole database and gives it a new device identity. */
  replace(bytes: Uint8Array): Promise<void>;
  /** Queries another file (validated and migrated apart) without touching the database. */
  read(bytes: Uint8Array, queries: readonly string[]): Promise<unknown[][][]>;
  /**
   * `db.transaction` with a local copy for undoing: `copy` is called before the first write.
   * The previous copy is deleted only once the transaction is in.
   */
  withCopy<T>(work: (tx: Transaction, copy: () => Promise<void>) => Promise<T>, reason?: CopyReason): Promise<T>;
  /** Local copies made before migrating, replacing, merging or importing. */
  copies(): Promise<string[]>;
  exportCopy(name: string): Promise<Uint8Array>;
  close(): Promise<void>;
};

let opened: Promise<Database> | undefined;

export function openDatabase(migrations: readonly string[] = MIGRATIONS): Promise<Database> {
  return (opened ??= create(migrations).catch((e) => {
    opened = undefined;
    throw e;
  }));
}

async function create(migrations: readonly string[]): Promise<Database> {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();
  let next = 0;
  let dead: Error | undefined;
  const listeners = new Set<() => void>();
  worker.onmessage = ({ data: { id, value, error } }: MessageEvent<WorkerResponse>) => {
    if (id === 0) return listeners.forEach((l) => l());
    const p = pending.get(id);
    pending.delete(id);
    if (error) p?.reject(new DatabaseError(error.code, error.message));
    else p?.resolve(value as never);
  };
  worker.onerror = (e) => {
    dead = new DatabaseError("unexpected", `La base de datos se detuvo. Recarga la app. ${e.message ?? ""}`);
    for (const p of pending.values()) p.reject(dead);
    pending.clear();
  };
  function request<K extends keyof Operations>(op: K, ...args: Parameters<Operations[K]>) {
    return new Promise<ReturnType<Operations[K]>>((resolve, reject) => {
      if (dead) return reject(dead);
      const id = ++next;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, op, args } satisfies WorkerRequest);
    });
  }

  // Everything goes through one queue, so nothing slips into someone else's transaction.
  let queue: Promise<unknown> = Promise.resolve();
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  }
  const query = (sql: string, params: unknown[], method: Method) => request("query", sql, params, method);
  const db = drizzle((sql, params, method) => enqueue(() => query(sql, params, method)));
  /** Only for whoever already has its turn in the queue. */
  const transact: SqliteRemoteDatabase["transaction"] = async (work, config) => {
    let alive = true;
    const own = drizzle(async (sql, params, method) => {
      if (!alive) throw new DatabaseError("failure", "La transacción ya terminó.");
      return query(sql, params, method);
    });
    try {
      return await own.transaction(work, config);
    } finally {
      alive = false;
    }
  };
  db.transaction = (work, config) => enqueue(() => transact(work, config));

  try {
    await request("open", migrations);
  } catch (e) {
    worker.terminate();
    throw e;
  }
  return {
    db,
    onChange: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    persistent: await (navigator.storage.persist?.().catch(() => false) ?? false),
    exportBytes: () => enqueue(() => request("exportBytes")),
    replace: (bytes) => enqueue(() => request("replace", bytes)),
    read: (bytes, queries) => enqueue(() => request("read", bytes, queries)),
    // One turn for both, so another merge's copy cannot appear before this one is settled.
    withCopy: (work, reason = "merge") =>
      enqueue(async () => {
        let copy: string | undefined;
        let done = false;
        try {
          const result = await transact((tx) => work(tx, async () => void (copy = await request("copy", reason))));
          done = true;
          return result;
        } finally {
          // A failed cleanup leaves an extra copy, never a failed operation.
          if (copy) await request("settleCopy", copy, done).catch(() => {});
        }
      }),
    copies: () => enqueue(() => request("copies")),
    exportCopy: (name) => enqueue(() => request("exportCopy", name)),
    close: () =>
      enqueue(async () => {
        await request("close");
        dead = new DatabaseError("failure", "La base está cerrada.");
        worker.terminate();
        opened = undefined;
      }),
  };
}
