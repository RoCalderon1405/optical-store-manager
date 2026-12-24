/** Creating, opening and recovering the access. Passwords, codes and keys are never stored or logged. */
import type { Database } from "../../core/database/connection";
import { createKeys, EncryptionError, type Keys, openBackup, openKeys, type Secret } from "../../core/encryption/encryption";
import { changeBackupPassword, readBackupPassword, saveBackupPassword } from "../backup/use-cases";
import { AccessError, confirmsCode, newAccess, openingByCode, openingByPassword, openingError, recovery } from "./domain";
import { insertAccess, readAccess, readFileAccess } from "./repository";

/** Everything needed to save the access, held in memory until the code is confirmed. */
export type Draft = { email: string; keys: Keys; recoveryCode: string };

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (s: string) => Uint8Array.from(s.match(/../g)!, (h) => parseInt(h, 16));

export async function findAccess(database: Database) {
  const row = await readAccess(database);
  return row && { email: row.email };
}

/** Saves nothing: a code that nobody saw could never be recovered. */
export async function prepareAccess(input: unknown): Promise<Draft> {
  const { email, password } = newAccess.parse(input);
  return { email, ...(await createKeys(password, crypto.randomUUID())) };
}

export async function saveAccess(database: Database, { email, keys, recoveryCode }: Draft, typed: string) {
  if (!confirmsCode(recoveryCode, typed)) throw new AccessError("confirmation", "No coincide con los últimos 4 caracteres del código");
  await database.db.transaction(async (tx) => {
    await insertAccess(tx, { email, store: keys.store, codeEnvelope: hex(keys.recoveryCode) });
    await saveBackupPassword(tx, keys);
  });
  return keys;
}

async function open(database: Database, secret: Secret) {
  const [row, password] = [await readAccess(database), await readBackupPassword(database)];
  if (!row || !password) throw new Error("No hay un acceso guardado en este dispositivo.");
  try {
    return await openKeys({ store: row.store, password, recoveryCode: fromHex(row.codeEnvelope) }, secret);
  } catch (e) {
    if (!(e instanceof EncryptionError && e.code === "secret")) throw e;
    throw "password" in secret
      ? new AccessError("password", "La contraseña no es correcta.")
      : new AccessError("code", "El código de recuperación no es correcto.");
  }
}

export const unlock = (database: Database, password: string) => open(database, { password });

/**
 * First run of another device of the same store, from a backup file and either secret. The access and
 * both envelopes travel inside it, so replacing the database is the only write.
 */
export async function openFromBackup(database: Database, input: { file?: Blob; password: string } | { file?: Blob; code: string }) {
  const byCode = "code" in input;
  const typed = byCode ? openingByCode.parse(input) : openingByPassword.parse(input);
  if (await readAccess(database)) throw new AccessError("form", "Este dispositivo ya tiene un acceso. Recarga la app para entrar.");
  try {
    const bytes = new Uint8Array(await typed.file.arrayBuffer());
    const { keys, content } = await openBackup(bytes, "code" in typed ? { recoveryCode: typed.code } : { password: typed.password });
    const row = await readFileAccess(database, content);
    if (row?.store !== keys.store) throw new AccessError("file", "Este archivo no trae el acceso de tu óptica; no se cambió nada.");
    await database.replace(content);
    return { email: row.email, keys };
  } catch (e) {
    throw openingError(e, byCode ? "code" : "password");
  }
}

/** Sets a new password with the recovery code, which stays valid. */
export async function recover(database: Database, input: unknown) {
  const { code, password } = recovery.parse(input);
  const current = { recoveryCode: code };
  return changeBackupPassword({ database, keys: await open(database, current), current, next: password });
}
