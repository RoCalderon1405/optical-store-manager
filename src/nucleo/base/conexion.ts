/** Única conexión a la base local. */
import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import { ErrorBase } from "./errores";
import { MIGRACIONES } from "./migraciones";
import type { Metodo, Operaciones, Pedido, Respuesta } from "./trabajador";

export { ErrorBase } from "./errores";

export type Transaccion = Parameters<Parameters<SqliteRemoteDatabase["transaction"]>[0]>[0];

export type Base = {
  /**
   * `db.transaction` es exclusiva. Dentro de ella se usa solo `tx`:
   * llamar ahí a `db`, `exportar` o `reemplazar` espera su turno para siempre.
   */
  db: SqliteRemoteDatabase;
  /** true si el navegador prometió no borrar los datos por falta de espacio. */
  persistente: boolean;
  exportar(): Promise<Uint8Array>;
  /** Sustituye toda la base y le da identidad de dispositivo nueva. */
  reemplazar(bytes: Uint8Array): Promise<void>;
  /** Consulta otro archivo (validado y migrado aparte) sin tocar la base. */
  leer(bytes: Uint8Array, consultas: readonly string[]): Promise<unknown[][][]>;
  /** `db.transaction` con copia local para deshacer: `copiar` se llama antes de la primera escritura. */
  conCopia<T>(trabajo: (tx: Transaccion, copiar: () => Promise<void>) => Promise<T>): Promise<T>;
  /** Copias locales hechas antes de migrar, reemplazar o combinar. */
  copias(): Promise<string[]>;
  exportarCopia(nombre: string): Promise<Uint8Array>;
  cerrar(): Promise<void>;
};

let abierta: Promise<Base> | undefined;

export function abrirBase(migraciones: readonly string[] = MIGRACIONES): Promise<Base> {
  return (abierta ??= crear(migraciones).catch((e) => {
    abierta = undefined;
    throw e;
  }));
}

async function crear(migraciones: readonly string[]): Promise<Base> {
  const trabajador = new Worker(new URL("./trabajador.ts", import.meta.url), { type: "module" });
  const pendientes = new Map<number, { si: (v: never) => void; no: (e: Error) => void }>();
  let siguiente = 0;
  let caido: Error | undefined;
  trabajador.onmessage = ({ data: { id, valor, error } }: MessageEvent<Respuesta>) => {
    const p = pendientes.get(id);
    pendientes.delete(id);
    if (error) p?.no(new ErrorBase(error.codigo, error.mensaje));
    else p?.si(valor as never);
  };
  trabajador.onerror = (e) => {
    caido = new ErrorBase("fallo", `La base de datos se detuvo. Recarga la app. ${e.message ?? ""}`);
    for (const p of pendientes.values()) p.no(caido);
    pendientes.clear();
  };
  function pedir<K extends keyof Operaciones>(op: K, ...args: Parameters<Operaciones[K]>) {
    return new Promise<ReturnType<Operaciones[K]>>((si, no) => {
      if (caido) return no(caido);
      const id = ++siguiente;
      pendientes.set(id, { si, no });
      trabajador.postMessage({ id, op, args } satisfies Pedido);
    });
  }

  // Todo pasa por una fila, para que nada se cuele dentro de una transacción ajena.
  let cola: Promise<unknown> = Promise.resolve();
  function turno<T>(trabajo: () => Promise<T>): Promise<T> {
    const resultado = cola.then(trabajo);
    cola = resultado.catch(() => {});
    return resultado;
  }
  const consultar = (sql: string, params: unknown[], metodo: Metodo) => pedir("consultar", sql, params, metodo);
  const db = drizzle((sql, params, metodo) => turno(() => consultar(sql, params, metodo)));
  db.transaction = (trabajo, config) =>
    turno(async () => {
      let viva = true;
      const propia = drizzle(async (sql, params, metodo) => {
        if (!viva) throw new ErrorBase("fallo", "La transacción ya terminó.");
        return consultar(sql, params, metodo);
      });
      try {
        return await propia.transaction(trabajo, config);
      } finally {
        viva = false;
      }
    });

  try {
    await pedir("abrir", migraciones);
  } catch (e) {
    trabajador.terminate();
    throw e;
  }
  return {
    db,
    persistente: await (navigator.storage.persist?.().catch(() => false) ?? false),
    exportar: () => turno(() => pedir("exportar")),
    reemplazar: (bytes) => turno(() => pedir("reemplazar", bytes)),
    leer: (bytes, consultas) => turno(() => pedir("leer", bytes, consultas)),
    // Sin turno: la transacción ya tiene el suyo.
    conCopia: (trabajo) => db.transaction((tx) => trabajo(tx, () => pedir("copiar"))),
    copias: () => turno(() => pedir("copias")),
    exportarCopia: (nombre) => turno(() => pedir("exportarCopia", nombre)),
    cerrar: () =>
      turno(async () => {
        await pedir("cerrar");
        caido = new ErrorBase("fallo", "La base está cerrada.");
        trabajador.terminate();
        abierta = undefined;
      }),
  };
}
