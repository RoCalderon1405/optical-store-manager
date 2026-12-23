/**
 * Respaldo cifrado. Una clave de datos por óptica, envuelta por separado con la contraseña y con el
 * código de recuperación; cada archivo lleva las dos envolturas, así se abre con cualquiera.
 *
 * Archivo (enteros big-endian):
 *   0  marca (8) | 8  versión (2) | 10  UUID de la óptica (16)
 *   26 envoltura de la contraseña (80) | 106 envoltura del código (80)
 *   186 IV del contenido (12) | 198 contenido cifrado + etiqueta GCM
 * Envoltura: iteraciones (4) | sal (16) | IV (12) | clave cifrada (48).
 * Los bytes 0-197 son datos adicionales del contenido: cambiar cualquiera impide abrirlo.
 */
const MARCA = new TextEncoder().encode("GOPTRESP");
const VERSION = 1;
const ITERACIONES = 600_000;
/** Tope al leer: un archivo malicioso no puede colgar la app pidiendo miles de millones. */
const MAX_ITERACIONES = 3_000_000;
const LARGO_ENVOLTURA = 80;
const INICIO_ENVOLTURAS = 26;
const INICIO_IV = INICIO_ENVOLTURAS + 2 * LARGO_ENVOLTURA;
const INICIO_CONTENIDO = INICIO_IV + 12;
/** Sin 0, O, 1 ni I. Son 32, así cada byte aleatorio da un carácter sin sesgo. */
const ALFABETO = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const LARGO_CODIGO = 28; // 140 bits

type Bytes = Uint8Array<ArrayBuffer>;
/** Nada de esto es secreto: viaja en claro en cada respaldo. */
export type Envoltura = Bytes;
export type Claves = {
  optica: string;
  /** No extraíble: sirve para cifrar y descifrar, no se puede leer. */
  datos: CryptoKey;
  contrasena: Envoltura;
  codigo: Envoltura;
};
export type Secreto = { contrasena: string } | { codigo: string };

export type CodigoErrorCifrado = "secreto" | "archivo-invalido" | "version-nueva" | "otra-optica";
export class ErrorCifrado extends Error {
  readonly codigo: CodigoErrorCifrado;
  constructor(codigo: CodigoErrorCifrado, mensaje: string) {
    super(mensaje);
    this.name = "ErrorCifrado";
    this.codigo = codigo;
  }
}
const invalido = (detalle: string) => new ErrorCifrado("archivo-invalido", `No se pudo abrir el respaldo; no se cambió nada. ${detalle}`);
const otraOptica = () => new ErrorCifrado("otra-optica", "El respaldo es de otra óptica; no se cambió nada.");

const azar = (n: number) => crypto.getRandomValues(new Uint8Array(n));

function unir(...partes: Uint8Array[]): Bytes {
  const todo = new Uint8Array(partes.reduce((t, p) => t + p.length, 0));
  let pos = 0;
  for (const p of partes) {
    todo.set(p, pos);
    pos += p.length;
  }
  return todo;
}

function bytesDeUuid(uuid: string): Bytes {
  if (!/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(uuid)) throw new Error("El identificador de la óptica no es un UUID.");
  return Uint8Array.from(uuid.replaceAll("-", "").match(/../g)!, (h) => parseInt(h, 16));
}
const uuidDeBytes = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .replace(/(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");

/** NFC: cada teclado puede escribir los acentos distinto. El código admite minúsculas, espacios y guiones. */
const texto = (s: Secreto) =>
  "contrasena" in s ? s.contrasena.normalize("NFC") : s.codigo.replace(/[\s\p{Pd}]/gu, "").toUpperCase();

async function derivar(secreto: string, sal: Bytes, iteraciones: number) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteraciones },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

/** Ata cada envoltura a su óptica. Sin la versión: así sobrevive a un cambio de formato. */
const atadura = (optica: string) => unir(MARCA, bytesDeUuid(optica));

async function envolver(clave: CryptoKey, secreto: string, optica: string) {
  const sal = azar(16);
  const iv = azar(12);
  const llave = await derivar(secreto, sal, ITERACIONES);
  const cifrada = await crypto.subtle.wrapKey("raw", clave, llave, { name: "AES-GCM", iv, additionalData: atadura(optica) });
  const cabeza = new Uint8Array(4);
  new DataView(cabeza.buffer).setUint32(0, ITERACIONES);
  return { llave, envoltura: unir(cabeza, sal, iv, new Uint8Array(cifrada)) };
}

const iteracionesDe = (e: Envoltura) => new DataView(e.buffer, e.byteOffset).getUint32(0);

function abrirEnvoltura(envoltura: Envoltura, llave: CryptoKey, optica: string, extraible: boolean) {
  return crypto.subtle.unwrapKey(
    "raw",
    envoltura.slice(32),
    llave,
    { name: "AES-GCM", iv: envoltura.slice(20, 32), additionalData: atadura(optica) },
    "AES-GCM",
    extraible,
    ["encrypt", "decrypt"],
  );
}

/** Solo un fallo de autenticación se traduce; cualquier otro (memoria, soporte) sube tal cual. */
async function autenticado<T>(trabajo: Promise<T>, error: () => ErrorCifrado): Promise<T> {
  try {
    return await trabajo;
  } catch (e) {
    if ((e as Error).name === "OperationError") throw error();
    throw e;
  }
}

async function desenvolver(envolturas: Pick<Claves, "optica" | "contrasena" | "codigo">, secreto: Secreto, extraible: boolean) {
  const esContrasena = "contrasena" in secreto;
  const envoltura = esContrasena ? envolturas.contrasena : envolturas.codigo;
  const llave = await derivar(texto(secreto), envoltura.slice(4, 20), iteracionesDe(envoltura));
  return autenticado(
    abrirEnvoltura(envoltura, llave, envolturas.optica, extraible),
    // Con GCM no se distingue un secreto equivocado de una cabecera alterada.
    () => new ErrorCifrado("secreto", `${esContrasena ? "La contraseña" : "El código de recuperación"} no es correcto, o el archivo está dañado. No se cambió nada.`),
  );
}

function leer(archivo: Uint8Array) {
  const a = archivo as Bytes;
  if (a.length < 10 || MARCA.some((b, i) => a[i] !== b)) throw invalido("El archivo no es un respaldo del gestor.");
  const version = new DataView(a.buffer, a.byteOffset).getUint16(8);
  if (version > VERSION) throw new ErrorCifrado("version-nueva", "El respaldo es de una versión más nueva de la app. Actualízala; no se cambió nada.");
  if (version !== VERSION || a.length < INICIO_CONTENIDO + 16) throw invalido("Está dañado o incompleto.");
  const envoltura = (n: number) => {
    const e = a.slice(INICIO_ENVOLTURAS + n * LARGO_ENVOLTURA, INICIO_ENVOLTURAS + (n + 1) * LARGO_ENVOLTURA);
    const iteraciones = iteracionesDe(e);
    if (iteraciones < ITERACIONES || iteraciones > MAX_ITERACIONES) throw invalido("Está dañado.");
    return e;
  };
  return {
    optica: uuidDeBytes(a.subarray(10, INICIO_ENVOLTURAS)),
    contrasena: envoltura(0),
    codigo: envoltura(1),
    cabecera: a.slice(0, INICIO_CONTENIDO),
    contenido: a.subarray(INICIO_CONTENIDO),
  };
}

async function descifrarLeido(datos: CryptoKey, { cabecera, contenido }: ReturnType<typeof leer>) {
  const claro = await autenticado(
    crypto.subtle.decrypt({ name: "AES-GCM", iv: cabecera.slice(INICIO_IV), additionalData: cabecera }, datos, contenido),
    () => invalido("Está dañado o se cifró con otras claves."),
  );
  return new Uint8Array(claro);
}

/** El código de recuperación solo se devuelve aquí; no se guarda en ningún lado. */
export async function crearClaves(contrasena: string, optica: string): Promise<{ claves: Claves; codigoRecuperacion: string }> {
  optica = optica.toLowerCase();
  const codigoRecuperacion = Array.from(azar(LARGO_CODIGO), (b) => ALFABETO[b % ALFABETO.length])
    .join("")
    .match(/.{4}/g)!
    .join("-");
  const extraible = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const [a, b] = await Promise.all([
    envolver(extraible, texto({ contrasena }), optica),
    envolver(extraible, texto({ codigo: codigoRecuperacion }), optica),
  ]);
  const datos = await abrirEnvoltura(a.envoltura, a.llave, optica, false);
  return { claves: { optica, datos, contrasena: a.envoltura, codigo: b.envoltura }, codigoRecuperacion };
}

/** Para un dispositivo sin claves. Devuelve las claves solo si el archivo completo es auténtico. */
export async function abrirRespaldo(archivo: Uint8Array, secreto: Secreto, opticaEsperada?: string): Promise<{ claves: Claves; contenido: Uint8Array }> {
  const leido = leer(archivo);
  if (opticaEsperada && leido.optica !== opticaEsperada.toLowerCase()) throw otraOptica();
  const datos = await desenvolver(leido, secreto, false);
  const contenido = await descifrarLeido(datos, leido);
  const { optica, contrasena, codigo } = leido;
  return { claves: { optica, datos, contrasena, codigo }, contenido };
}

export async function cifrar(claves: Claves, contenido: Uint8Array): Promise<Uint8Array> {
  const version = new Uint8Array([0, VERSION]);
  const iv = azar(12);
  const cabecera = unir(MARCA, version, bytesDeUuid(claves.optica), claves.contrasena, claves.codigo, iv);
  const cifrado = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: cabecera }, claves.datos, contenido as Bytes);
  return unir(cabecera, new Uint8Array(cifrado));
}

/** Con las claves ya abiertas, sin volver a derivar. */
export async function descifrar(claves: Claves, archivo: Uint8Array): Promise<Uint8Array> {
  const leido = leer(archivo);
  if (leido.optica !== claves.optica) throw otraOptica();
  return descifrarLeido(claves.datos, leido);
}

/**
 * Envuelve la misma clave con la contraseña nueva; pide la actual o el código.
 * Los respaldos ya hechos siguen abriendo con la contraseña de entonces.
 */
export async function cambiarContrasena(claves: Claves, actual: Secreto, nueva: string): Promise<Claves> {
  const extraible = await desenvolver(claves, actual, true);
  const { envoltura } = await envolver(extraible, texto({ contrasena: nueva }), claves.optica);
  return { ...claves, contrasena: envoltura };
}
