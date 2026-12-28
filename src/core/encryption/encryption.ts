/**
 * Encrypted backup. One data key per store, wrapped separately with the password and with the
 * recovery code; each file carries both envelopes, so it opens with either one.
 *
 * File (big-endian integers):
 *   0  magic (8) | 8  version (2) | 10  store UUID (16)
 *   26 password envelope (80) | 106 code envelope (80)
 *   186 content IV (12) | 198 encrypted content (deflate-raw) + GCM tag
 * Envelope: iterations (4) | salt (16) | IV (12) | encrypted key (48).
 * Bytes 0-197 are additional data of the content: changing any of them prevents opening it.
 */
const MAGIC = new TextEncoder().encode("GOPTRESP");
/** 2: the content is compressed before encrypting. */
const VERSION = 2;
const ITERATIONS = 600_000;
/** Limit when reading: a malicious file cannot hang the app by asking for billions. */
const MAX_ITERATIONS = 3_000_000;
const ENVELOPE_LENGTH = 80;
const ENVELOPES_START = 26;
const IV_START = ENVELOPES_START + 2 * ENVELOPE_LENGTH;
const CONTENT_START = IV_START + 12;
/** Without 0, O, 1 or I. There are 32, so each random byte gives a character without bias. */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_LENGTH = 28; // 140 bits

type Bytes = Uint8Array<ArrayBuffer>;
/** None of this is secret: it travels in the clear in every backup. */
export type Envelope = Bytes;
export type Keys = {
  store: string;
  /** Non-extractable: it serves to encrypt and decrypt, it cannot be read. */
  data: CryptoKey;
  password: Envelope;
  recoveryCode: Envelope;
};
export type Secret = { password: string } | { recoveryCode: string };

export type EncryptionErrorCode = "secret" | "invalid-file" | "newer-version" | "other-store";
export class EncryptionError extends Error {
  readonly code: EncryptionErrorCode;
  constructor(code: EncryptionErrorCode, message: string) {
    super(message);
    this.name = "EncryptionError";
    this.code = code;
  }
}
const invalid = (detail: string) => new EncryptionError("invalid-file", `No se pudo abrir el respaldo; no se cambió nada. ${detail}`);
const otherStore = () => new EncryptionError("other-store", "El respaldo es de otra óptica; no se cambió nada.");

const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

function concat(...parts: Uint8Array[]): Bytes {
  const all = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    all.set(p, pos);
    pos += p.length;
  }
  return all;
}

function uuidToBytes(uuid: string): Bytes {
  if (!/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(uuid)) throw new Error("El identificador de la óptica no es un UUID.");
  return Uint8Array.from(uuid.replaceAll("-", "").match(/../g)!, (h) => parseInt(h, 16));
}
const bytesToUuid = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .replace(/(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");

/** NFC: each keyboard may type accents differently. The code accepts lowercase, spaces and hyphens. */
const secretText = (s: Secret) =>
  "password" in s ? s.password.normalize("NFC") : s.recoveryCode.replace(/[\s\p{Pd}]/gu, "").toUpperCase();

async function derive(secret: string, salt: Bytes, iterations: number) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

/** Ties each envelope to its store. Without the version: that way it survives a format change. */
const binding = (store: string) => concat(MAGIC, uuidToBytes(store));

async function wrap(key: CryptoKey, secret: string, store: string) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const wrappingKey = await derive(secret, salt, ITERATIONS);
  const encrypted = await crypto.subtle.wrapKey("raw", key, wrappingKey, { name: "AES-GCM", iv, additionalData: binding(store) });
  const head = new Uint8Array(4);
  new DataView(head.buffer).setUint32(0, ITERATIONS);
  return { wrappingKey, envelope: concat(head, salt, iv, new Uint8Array(encrypted)) };
}

const iterationsOf = (e: Envelope) => new DataView(e.buffer, e.byteOffset).getUint32(0);

function openEnvelope(envelope: Envelope, wrappingKey: CryptoKey, store: string, extractable: boolean) {
  return crypto.subtle.unwrapKey(
    "raw",
    envelope.slice(32),
    wrappingKey,
    { name: "AES-GCM", iv: envelope.slice(20, 32), additionalData: binding(store) },
    "AES-GCM",
    extractable,
    ["encrypt", "decrypt"],
  );
}

/** Only an authentication failure is translated; any other one (memory, support) goes up as is. */
async function authenticated<T>(work: Promise<T>, error: () => EncryptionError): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if ((e as Error).name === "OperationError") throw error();
    throw e;
  }
}

async function unwrap(envelopes: Pick<Keys, "store" | "password" | "recoveryCode">, secret: Secret, extractable: boolean) {
  const isPassword = "password" in secret;
  const envelope = isPassword ? envelopes.password : envelopes.recoveryCode;
  const wrappingKey = await derive(secretText(secret), envelope.slice(4, 20), iterationsOf(envelope));
  return authenticated(
    openEnvelope(envelope, wrappingKey, envelopes.store, extractable),
    // With GCM a wrong secret cannot be told apart from an altered header.
    () => new EncryptionError("secret", `${isPassword ? "La contraseña" : "El código de recuperación"} no es correcto, o el archivo está dañado. No se cambió nada.`),
  );
}

function read(file: Uint8Array) {
  const a = file as Bytes;
  if (a.length < 10 || MAGIC.some((b, i) => a[i] !== b)) throw invalid("El archivo no es un respaldo del gestor.");
  const version = new DataView(a.buffer, a.byteOffset).getUint16(8);
  if (version > VERSION) throw new EncryptionError("newer-version", "El respaldo es de una versión más nueva de la app. Actualízala; no se cambió nada.");
  if (version !== VERSION || a.length < CONTENT_START + 16) throw invalid("Está dañado o incompleto.");
  const envelope = (n: number) => {
    const e = a.slice(ENVELOPES_START + n * ENVELOPE_LENGTH, ENVELOPES_START + (n + 1) * ENVELOPE_LENGTH);
    const iterations = iterationsOf(e);
    if (iterations < ITERATIONS || iterations > MAX_ITERATIONS) throw invalid("Está dañado.");
    return e;
  };
  return {
    store: bytesToUuid(a.subarray(10, ENVELOPES_START)),
    password: envelope(0),
    recoveryCode: envelope(1),
    header: a.slice(0, CONTENT_START),
    content: a.subarray(CONTENT_START),
  };
}

const through = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as Bytes]).stream().pipeThrough(stream)).arrayBuffer());

async function decryptRead(data: CryptoKey, { header, content }: ReturnType<typeof read>) {
  const plain = await authenticated(
    crypto.subtle.decrypt({ name: "AES-GCM", iv: header.slice(IV_START), additionalData: header }, data, content),
    () => invalid("Está dañado o se cifró con otras claves."),
  );
  // No size limit: only what a holder of the keys encrypted gets this far.
  try {
    return await through(new Uint8Array(plain), new DecompressionStream("deflate-raw"));
  } catch (e) {
    if ((e as Error).name === "TypeError") throw invalid("Está dañado.");
    throw e;
  }
}

/** The recovery code is only returned here; it is not stored anywhere. */
export async function createKeys(password: string, store: string): Promise<{ keys: Keys; recoveryCode: string }> {
  store = store.toLowerCase();
  const recoveryCode = Array.from(randomBytes(CODE_LENGTH), (b) => ALPHABET[b % ALPHABET.length])
    .join("")
    .match(/.{4}/g)!
    .join("-");
  const extractable = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const [a, b] = await Promise.all([
    wrap(extractable, secretText({ password }), store),
    wrap(extractable, secretText({ recoveryCode }), store),
  ]);
  const data = await openEnvelope(a.envelope, a.wrappingKey, store, false);
  return { keys: { store, data, password: a.envelope, recoveryCode: b.envelope }, recoveryCode };
}

/** Opens the keys kept on this device; without a file there is nothing else to check. */
export async function openKeys(envelopes: Pick<Keys, "store" | "password" | "recoveryCode">, secret: Secret): Promise<Keys> {
  return { ...envelopes, data: await unwrap(envelopes, secret, false) };
}

/** For a device without keys. Returns the keys only if the whole file is authentic. */
export async function openBackup(file: Uint8Array, secret: Secret, expectedStore?: string): Promise<{ keys: Keys; content: Uint8Array }> {
  const parsed = read(file);
  if (expectedStore && parsed.store !== expectedStore.toLowerCase()) throw otherStore();
  const data = await unwrap(parsed, secret, false);
  const content = await decryptRead(data, parsed);
  const { store, password, recoveryCode } = parsed;
  return { keys: { store, data, password, recoveryCode }, content };
}

export async function encrypt(keys: Keys, content: Uint8Array): Promise<Uint8Array> {
  const version = new Uint8Array([0, VERSION]);
  const iv = randomBytes(12);
  const header = concat(MAGIC, version, uuidToBytes(keys.store), keys.password, keys.recoveryCode, iv);
  const compressed = await through(content, new CompressionStream("deflate-raw"));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: header }, keys.data, compressed);
  return concat(header, new Uint8Array(encrypted));
}

/** With the keys already open, without deriving again. */
export async function decrypt(keys: Keys, file: Uint8Array): Promise<Uint8Array> {
  const parsed = read(file);
  if (parsed.store !== keys.store) throw otherStore();
  return decryptRead(keys.data, parsed);
}

/**
 * Wraps the same key with the new password; asks for the current one or the code.
 * Backups already made keep opening with the password of that time.
 */
export async function changePassword(keys: Keys, current: Secret, newPassword: string): Promise<Keys> {
  const extractable = await unwrap(keys, current, true);
  const { envelope } = await wrap(extractable, secretText({ password: newPassword }), keys.store);
  return { ...keys, password: envelope };
}
