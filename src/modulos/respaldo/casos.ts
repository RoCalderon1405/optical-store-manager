/** Qué hace la app con los respaldos. Recibe la base, el Drive y las claves. */
import { type Database, DatabaseError } from "../../core/database/connection";
import { changePassword, decrypt, encrypt, EncryptionError, type Keys, type Secret } from "../../core/encryption/encryption";
import { type Comparacion, comparar, type Conflicto, type Elecciones, ErrorPagoDistinto, type Estado, mismoEstado, sobrantes, unirVectores } from "./dominio";
import { aplicar, CLAVE_CONTRASENA, guardarContrasena, leerArchivo, leerLocal, siguienteSubida } from "./repositorio";

/** Lo que se usa de Drive. Solo recibe bytes cifrados y nombres sin datos personales. */
export type Drive = {
  listar(): Promise<{ id: string; nombre: string }[]>;
  subir(nombre: string, bytes: Uint8Array): Promise<string>;
  descargar(id: string): Promise<Uint8Array>;
  borrar(id: string): Promise<void>;
};
export type Aviso = { archivo: string; codigo: string; mensaje: string };
type Contexto = { base: Database; drive: Drive; claves: Keys };

/** gestor_<dispositivo>_<subida>_<hora UTC>.gop */
const NOMBRE = /^gestor_([0-9a-f]{32})_(\d{8})_((\d{4}-\d\d-\d\d)T\d\d-\d\d-\d\dZ)\.gop$/;
const nombreDe = (dispositivo: string, subida: number, ahora: Date) =>
  `gestor_${dispositivo}_${String(subida).padStart(8, "0")}_${ahora.toISOString().slice(0, 19).replaceAll(":", "-")}Z.gop`;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const deHex = (s: string) => Uint8Array.from(s.match(/../g)!, (h) => parseInt(h, 16));

/** La contraseña vigente es la de la base, que se combina como cualquier dato. */
const vigentes = (claves: Keys, estado: Estado): Keys => {
  const fila = estado.campos[CLAVE_CONTRASENA];
  return fila ? { ...claves, password: deHex(fila.valor) } : claves;
};

export async function exportarArchivo(base: Database, claves: Keys) {
  return encrypt(vigentes(claves, (await leerLocal(base)).estado), await base.exportBytes());
}

const abrirArchivo = async (base: Database, claves: Keys, bytes: Uint8Array) => leerArchivo(base, await decrypt(claves, bytes));

/** Un archivo que no se puede usar se avisa; un fallo de red o de disco detiene todo. */
const descartable = (e: unknown): e is EncryptionError | DatabaseError =>
  e instanceof EncryptionError || (e instanceof DatabaseError && ["invalid-file", "newer-version", "migration"].includes(e.code));

/** El respaldo más nuevo que se pueda abrir de cada dispositivo. */
async function leerDrive({ base, drive, claves }: Contexto) {
  const archivos = (await drive.listar()).flatMap(({ id, nombre }) => {
    const m = NOMBRE.exec(nombre);
    return m ? [{ id, nombre, dispositivo: m[1]!, subida: Number(m[2]), hora: m[3]!, dia: m[4]! }] : [];
  });
  const remotos: { dispositivo: string; hora: string; ultimo: boolean; estado: Estado }[] = [];
  const avisos: Aviso[] = [];
  for (const dispositivo of new Set(archivos.map((a) => a.dispositivo))) {
    const serie = archivos.filter((a) => a.dispositivo === dispositivo).sort((a, b) => b.subida - a.subida);
    for (const [i, a] of serie.entries()) {
      try {
        const estado = await abrirArchivo(base, claves, await drive.descargar(a.id));
        remotos.push({ dispositivo, hora: a.hora, ultimo: i === 0, estado });
        break;
      } catch (e) {
        if (!descartable(e)) throw e;
        avisos.push({ archivo: a.nombre, codigo: e.code, mensaje: e.message });
      }
    }
  }
  return { archivos, remotos, avisos };
}

function situacionDe(local: Estado, remotos: { hora: string; estado: Estado }[]) {
  const situacion: Comparacion = comparar(local.vector, unirVectores(remotos.map((r) => r.estado.vector)));
  /** Solo para mostrarla: la hora del respaldo más reciente que trae algo que aquí falta. */
  const hora = remotos.filter((r) => ["drive", "ambos"].includes(comparar(local.vector, r.estado.vector))).map((r) => r.hora).sort().at(-1);
  return { situacion, hora };
}

/** Para preguntar "¿Actualizar?" sin cambiar nada. */
export async function revisar(contexto: Contexto) {
  const { remotos, avisos } = await leerDrive(contexto);
  return { ...situacionDe((await leerLocal(contexto.base)).estado, remotos), avisos };
}

/** Combina lo de Drive y sube lo propio. Con conflictos no aplica nada, pero sí respalda lo de aquí. */
export async function sincronizar(contexto: Contexto & { elecciones?: Elecciones; ahora?: Date }) {
  const { base, drive, claves, elecciones = {}, ahora = new Date() } = contexto;
  const { archivos, remotos, avisos } = await leerDrive(contexto);
  const situacion = situacionDe((await leerLocal(base)).estado, remotos);
  let cambio = false;
  let conflictos: Conflicto[] = [];
  try {
    ({ cambio, conflictos } = await aplicar(base, remotos.map((r) => r.estado), elecciones));
  } catch (e) {
    if (!(e instanceof ErrorPagoDistinto)) throw e;
    avisos.push({ archivo: "", codigo: e.code, mensaje: e.message });
  }

  const { estado, dispositivo } = await leerLocal(base);
  const mio = remotos.find((r) => r.dispositivo === dispositivo && r.ultimo);
  const hayDatos = Object.keys(estado.vector).length > 0;
  const subido = hayDatos && !(mio && mismoEstado(mio.estado, estado));
  if (subido) {
    const { subida } = await siguienteSubida(base);
    const nombre = nombreDe(dispositivo, subida, ahora);
    const bytes = await exportarArchivo(base, claves);
    const id = await drive.subir(nombre, bytes);
    const guardado = await drive.descargar(id);
    if (guardado.length !== bytes.length || guardado.some((b, i) => b !== bytes[i])) {
      // Si se queda, la retención podría preferirlo al último bueno de ese día.
      await drive.borrar(id).catch(() => {});
      throw new Error("El respaldo no quedó completo en Drive. Se reintentará; los respaldos anteriores siguen ahí.");
    }

    const propios = [...archivos.filter((a) => a.dispositivo === dispositivo), { id, nombre, dispositivo, subida, dia: ahora.toISOString().slice(0, 10) }];
    for (const viejo of sobrantes(propios)) {
      try {
        await drive.borrar(viejo.id);
      } catch (e) {
        avisos.push({ archivo: viejo.nombre, codigo: "no-borrado", mensaje: (e as Error).message });
      }
    }
  }
  return { ...situacion, cambio, conflictos, avisos, subido, claves: vigentes(claves, estado) };
}

/** El archivo pasado a mano: se combina igual que uno de Drive. */
export async function importar({ base, claves, archivo, elecciones = {} }: { base: Database; claves: Keys; archivo: Uint8Array; elecciones?: Elecciones }) {
  const r = await aplicar(base, [await abrirArchivo(base, claves, archivo)], elecciones);
  return { ...r, claves: vigentes(claves, (await leerLocal(base)).estado) };
}

export async function cambiarContrasenaRespaldo({ base, claves, actual, nueva }: { base: Database; claves: Keys; actual: Secret; nueva: string }) {
  const nuevas = await changePassword(vigentes(claves, (await leerLocal(base)).estado), actual, nueva);
  await guardarContrasena(base, hex(nuevas.password));
  return nuevas;
}
