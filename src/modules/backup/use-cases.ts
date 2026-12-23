/** What the app does with backups. Receives the database, the Drive and the keys. */
import { type Database, DatabaseError, type Transaction } from "../../core/database/connection";
import { changePassword, decrypt, encrypt, EncryptionError, type Keys, type Secret } from "../../core/encryption/encryption";
import { type Choices, compare, type Comparison, type Conflict, mergeVectors, PaymentMismatchError, sameState, type State, surplus } from "./domain";
import { apply, nextUpload, PASSWORD_KEY, readFile, readLocal, readPassword, savePassword } from "./repository";

/** What is used of Drive. It only receives encrypted bytes and names without personal data. */
export type Drive = {
  list(): Promise<{ id: string; name: string }[]>;
  upload(name: string, bytes: Uint8Array): Promise<string>;
  download(id: string): Promise<Uint8Array>;
  delete(id: string): Promise<void>;
};
export type Notice = { file: string; code: string; message: string };
type Context = { database: Database; drive: Drive; keys: Keys };

/** gestor_<device>_<upload>_<UTC time>.gop */
const NAME = /^gestor_([0-9a-f]{32})_(\d{8})_((\d{4}-\d\d-\d\d)T\d\d-\d\d-\d\dZ)\.gop$/;
const fileName = (device: string, upload: number, now: Date) =>
  `gestor_${device}_${String(upload).padStart(8, "0")}_${now.toISOString().slice(0, 19).replaceAll(":", "-")}Z.gop`;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (s: string) => Uint8Array.from(s.match(/../g)!, (h) => parseInt(h, 16));

/** The password in force is the database's, which is merged like any other data. */
const currentKeys = (keys: Keys, state: State): Keys => {
  const row = state.fields[PASSWORD_KEY];
  return row ? { ...keys, password: fromHex(row.value) } : keys;
};

export async function exportFile(database: Database, keys: Keys) {
  return encrypt(currentKeys(keys, (await readLocal(database)).state), await database.exportBytes());
}

const openFile = async (database: Database, keys: Keys, bytes: Uint8Array) => readFile(database, await decrypt(keys, bytes));

/** A file that cannot be used is reported; a network or disk failure stops everything. */
const discardable = (e: unknown): e is EncryptionError | DatabaseError =>
  e instanceof EncryptionError || (e instanceof DatabaseError && ["invalid-file", "newer-version", "migration"].includes(e.code));

/** The newest backup of each device that can be opened. */
async function readDrive({ database, drive, keys }: Context) {
  const files = (await drive.list()).flatMap(({ id, name }) => {
    const m = NAME.exec(name);
    return m ? [{ id, name, device: m[1]!, upload: Number(m[2]), time: m[3]!, day: m[4]! }] : [];
  });
  const remotes: { device: string; time: string; latest: boolean; state: State }[] = [];
  const notices: Notice[] = [];
  for (const device of new Set(files.map((a) => a.device))) {
    const series = files.filter((a) => a.device === device).sort((a, b) => b.upload - a.upload);
    for (const [i, a] of series.entries()) {
      try {
        const state = await openFile(database, keys, await drive.download(a.id));
        remotes.push({ device, time: a.time, latest: i === 0, state });
        break;
      } catch (e) {
        if (!discardable(e)) throw e;
        notices.push({ file: a.name, code: e.code, message: e.message });
      }
    }
  }
  return { files, remotes, notices };
}

function comparisonOf(local: State, remotes: { time: string; state: State }[]) {
  const comparison: Comparison = compare(local.vector, mergeVectors(remotes.map((r) => r.state.vector)));
  /** Only for showing it: the time of the most recent backup that brings something missing here. */
  const time = remotes.filter((r) => ["drive", "both"].includes(compare(local.vector, r.state.vector))).map((r) => r.time).sort().at(-1);
  return { comparison, time };
}

/** For asking "¿Actualizar?" without changing anything. */
export async function check(context: Context) {
  const { remotes, notices } = await readDrive(context);
  return { ...comparisonOf((await readLocal(context.database)).state, remotes), notices };
}

/** Merges what is in Drive and uploads its own. With conflicts it applies nothing, but it does back up what is here. */
export async function sync(context: Context & { choices?: Choices; now?: Date }) {
  const { database, drive, keys, choices = {}, now = new Date() } = context;
  const { files, remotes, notices } = await readDrive(context);
  const comparison = comparisonOf((await readLocal(database)).state, remotes);
  let changed = false;
  let conflicts: Conflict[] = [];
  try {
    ({ changed, conflicts } = await apply(database, remotes.map((r) => r.state), choices));
  } catch (e) {
    if (!(e instanceof PaymentMismatchError)) throw e;
    notices.push({ file: "", code: e.code, message: e.message });
  }

  const { state, device } = await readLocal(database);
  const mine = remotes.find((r) => r.device === device && r.latest);
  const hasData = Object.keys(state.vector).length > 0;
  const uploaded = hasData && !(mine && sameState(mine.state, state));
  if (uploaded) {
    const { upload } = await nextUpload(database);
    const name = fileName(device, upload, now);
    const bytes = await exportFile(database, keys);
    const id = await drive.upload(name, bytes);
    const saved = await drive.download(id);
    if (saved.length !== bytes.length || saved.some((b, i) => b !== bytes[i])) {
      // If it stays, retention could prefer it over the last good one of that day.
      await drive.delete(id).catch(() => {});
      throw new Error("El respaldo no quedó completo en Drive. Se reintentará; los respaldos anteriores siguen ahí.");
    }

    const own = [...files.filter((a) => a.device === device), { id, name, device, upload, day: now.toISOString().slice(0, 10) }];
    for (const old of surplus(own)) {
      try {
        await drive.delete(old.id);
      } catch (e) {
        notices.push({ file: old.name, code: "not-deleted", message: (e as Error).message });
      }
    }
  }
  return { ...comparison, changed, conflicts, notices, uploaded, keys: currentKeys(keys, state) };
}

/** The file handed over manually: it is merged the same as one from Drive. */
export async function importFile({ database, keys, file, choices = {} }: { database: Database; keys: Keys; file: Uint8Array; choices?: Choices }) {
  const r = await apply(database, [await openFile(database, keys, file)], choices);
  return { ...r, keys: currentKeys(keys, (await readLocal(database)).state) };
}

/** The password envelope in force, for whoever has to open the keys. */
export async function readBackupPassword(database: Database) {
  const value = await readPassword(database);
  return value === undefined ? undefined : fromHex(value);
}

/** Inside the caller's transaction, so the first envelope is saved together with the access, or not at all. */
export const saveBackupPassword = (tx: Transaction, keys: Keys) => savePassword(tx, hex(keys.password));

export async function changeBackupPassword({ database, keys, current, next }: { database: Database; keys: Keys; current: Secret; next: string }) {
  const changed = await changePassword(currentKeys(keys, (await readLocal(database)).state), current, next);
  await savePassword(database.db, hex(changed.password));
  return changed;
}
