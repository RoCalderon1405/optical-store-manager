/** What the app does with backups. Receives the database, the Drive and the keys. */
import { type Database, DatabaseError, type Transaction } from "../../core/database/connection";
import { changePassword, decrypt, encrypt, EncryptionError, type Keys, type Secret } from "../../core/encryption/encryption";
import { GoogleError } from "../../core/google/auth";
import {
  type Choices, compare, type Comparison, type Conflict, type DeviceState, mergeRemains, mergeVectors, observe, overdue, PaymentMismatchError, recordBackup,
  sameState, type State, surplus, type Vector,
} from "./domain";
import { apply, mergeCopies, nextUpload, PASSWORD_KEY, readDeviceState, readFile, readLocal, readMergeCopy, readPassword, readVector, savePassword, writeDeviceState } from "./repository";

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
    // In the name the time has no colons.
    return m ? [{ id, name, device: m[1]!, upload: Number(m[2]), time: m[3]!.replace(/-(\d\d)-(\d\dZ)$/, ":$1:$2"), day: m[4]! }] : [];
  });
  const remotes: { id: string; device: string; time: string; latest: boolean; state: State }[] = [];
  const notices: Notice[] = [];
  const unreadable = new Set<string>();
  for (const device of new Set(files.map((a) => a.device))) {
    const series = files.filter((a) => a.device === device).sort((a, b) => b.upload - a.upload);
    for (const [i, a] of series.entries()) {
      try {
        const state = await openFile(database, keys, await drive.download(a.id));
        remotes.push({ id: a.id, device, time: a.time, latest: i === 0, state });
        break;
      } catch (e) {
        if (!discardable(e)) throw e;
        unreadable.add(a.id);
        notices.push({ file: a.name, code: e.code, message: e.message });
      }
    }
  }
  return { files, remotes, notices, unreadable };
}

function comparisonOf(local: State, remotes: { time: string; state: State }[]) {
  const comparison: Comparison = compare(local.vector, mergeVectors(remotes.map((r) => r.state.vector)));
  /** Only for showing it: the time of the most recent backup that brings something missing here. */
  const time = remotes.filter((r) => ["drive", "both"].includes(compare(local.vector, r.state.vector))).map((r) => r.time).sort().at(-1);
  return { comparison, time };
}

type Found = Awaited<ReturnType<typeof readDrive>>;

/**
 * Deletes the surplus backups of this device. One that cannot be opened does not count as kept and is
 * left in Drive: it may come from a newer version. Before deleting one of a day, what stays of that day
 * has to open: a cut upload can be left there without anyone having tried it since.
 */
async function retain({ database, drive, keys }: Context, own: { id: string; name: string; upload: number; day: string }[], opened: Set<string>, { unreadable, notices }: Found) {
  for (;;) {
    const usable = own.filter((a) => !unreadable.has(a.id));
    const doomed = surplus(usable);
    const unchecked = usable.find((a) => !opened.has(a.id) && !doomed.includes(a) && doomed.some((d) => d.day === a.day));
    if (!unchecked) {
      for (const old of doomed) {
        try {
          await drive.delete(old.id);
        } catch (e) {
          notices.push({ file: old.name, code: "not-deleted", message: (e as Error).message });
        }
      }
      return;
    }
    try {
      await openFile(database, keys, await drive.download(unchecked.id));
      opened.add(unchecked.id);
    } catch (e) {
      // Without knowing whether it opens, nothing is deleted this time.
      if (!discardable(e)) return;
      unreadable.add(unchecked.id);
      notices.push({ file: unchecked.name, code: e.code, message: e.message });
    }
  }
}

/** Uploads what is here, unless the newest backup of this device already has it. It never merges. */
async function uploadOwn(context: Context, found: Found, now: Date) {
  const { database, drive, keys } = context;
  const { files, remotes } = found;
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
      throw new GoogleError("failure", "El respaldo no quedó completo en Drive. Se reintentará; los respaldos anteriores siguen ahí.");
    }

    const own = [...files.filter((a) => a.device === device), { id, name, device, upload, day: now.toISOString().slice(0, 10) }];
    await retain(context, own, new Set([id, ...remotes.map((r) => r.id)]), found);
  }
  // What was read before exporting: the file has at least this.
  return { state, uploaded, covered: hasData ? state.vector : undefined };
}

/** Drive has something that this device lacks. */
export type Newer = { time: string; both: boolean };
const newerIn = ({ comparison, time }: ReturnType<typeof comparisonOf>): Newer | undefined =>
  time === undefined ? undefined : { time, both: comparison === "both" };

/**
 * Looks and uploads without touching the data here: with something newer in Drive it only says so.
 * If both sides changed, it also backs up this device's own changes.
 */
export async function backUp(context: Context & { now?: Date }) {
  const found = await readDrive(context);
  const compared = comparisonOf((await readLocal(context.database)).state, found.remotes);
  const newer = newerIn(compared);
  // With only Drive ahead there is nothing of its own to upload.
  const own = compared.comparison === "drive" ? undefined : await uploadOwn(context, found, context.now ?? new Date());
  return { ...compared, newer, uploaded: own?.uploaded ?? false, covered: own?.covered, notices: found.notices };
}

/** Merges what is in Drive and uploads its own. With conflicts it applies nothing, but it does back up what is here. */
export async function sync(context: Context & { choices?: Choices; now?: Date }) {
  const { database, keys, choices = {}, now = new Date() } = context;
  const found = await readDrive(context);
  const { remotes, notices } = found;
  const compared = comparisonOf((await readLocal(database)).state, remotes);
  let changed = false;
  let conflicts: Conflict[] = [];
  let mismatch = false;
  try {
    ({ changed, conflicts } = await apply(database, remotes.map((r) => r.state), choices));
  } catch (e) {
    if (!(e instanceof PaymentMismatchError)) throw e;
    mismatch = true;
    notices.push({ file: "", code: e.code, message: e.message });
  }

  let own: Partial<Awaited<ReturnType<typeof uploadOwn>>> = {};
  let failure: unknown;
  try {
    own = await uploadOwn(context, found, now);
  } catch (e) {
    // What was already merged has to reach the screens and the keys, uploaded or not.
    const merged = changed || (!!context.choices && !conflicts.length && !mismatch);
    if (!merged) throw e;
    failure = e;
  }
  const { state = (await readLocal(database)).state, uploaded = false, covered } = own;
  const newer = conflicts.length || mismatch ? newerIn(compared) : undefined;
  return { ...compared, newer, changed, conflicts, notices, uploaded, covered, failure, keys: currentKeys(keys, state) };
}

/** The file handed over manually: it is merged the same as one from Drive. */
export async function importFile({ database, keys, file, choices = {} }: { database: Database; keys: Keys; file: Uint8Array; choices?: Choices }) {
  const r = await apply(database, [await openFile(database, keys, file)], choices);
  return { ...r, keys: currentKeys(keys, (await readLocal(database)).state) };
}

/** The last merge, while it can be undone. */
export async function lastMerge(database: Database) {
  const { state, device } = await readLocal(database);
  for (const name of await mergeCopies(database)) {
    const copy = await readMergeCopy(database, name);
    if (mergeRemains(copy, { device, vector: state.vector }))
      return { name, time: copy.time, password: copy.password, otherPassword: copy.password !== state.fields[PASSWORD_KEY]?.value };
  }
}
export type LastMerge = NonNullable<Awaited<ReturnType<typeof lastMerge>>>;

/**
 * Goes back to the copy made before the last merge; what was here stays in the "before replacing" copy.
 * With `first`, it is uploaded before, and without that nothing is undone. If only Drive has something
 * newer, nothing goes up because everything here is already there.
 */
export async function undoMerge({ name, first, ...context }: Context & { name: string; first: boolean; now?: Date }) {
  const { database, keys } = context;
  const backup = first ? await backUp(context) : undefined;
  const merge = await lastMerge(database);
  if (merge?.name !== name) throw new DatabaseError("failure", "Esa unión ya no se puede deshacer; no se cambió nada.");
  // The last step: after it nothing can fail and hide that it was undone.
  await database.replace(await database.exportCopy(name));
  // `newer` is left out: Drive has what was just undone, and offering it at once would invite to redo it.
  return { covered: backup?.covered, notices: backup?.notices ?? [], keys: merge.password ? { ...keys, password: fromHex(merge.password) } : keys };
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

export const backupVector = readVector;

export type BackupStatus = DeviceState & {
  pending: boolean;
  overdue: boolean;
  /** This browser cannot remember since when there are changes without a backup. */
  unstored: boolean;
  busy: boolean;
  /** Why the last Drive operation failed. */
  error?: unknown;
  newer?: Newer;
  notices: Notice[];
};
/** `failure`: the work was done but the upload after it failed; it never comes with `covered`. */
type Outcome = { covered?: Vector; newer?: Newer; notices: Notice[]; keys?: Keys; failure?: unknown };

/**
 * The backup while the app is unlocked: after a change and a pause it uploads by itself, keeps one Drive
 * operation at a time and what this device knows about its backups. It never merges on its own.
 */
export function createBackupSession({ database, drive, keys, onKeys = () => {}, permitted, forget, now = () => new Date(), pause = 4000 }: Context & {
  onKeys?: (keys: Keys) => void;
  permitted: () => boolean;
  /** Drops the permission of Google. */
  forget: () => void;
  now?: () => Date;
  pause?: number;
}) {
  let device = readDeviceState(keys.store);
  let vector: Vector | undefined;
  let current = keys;
  /** It changes on locking: what started before stops. */
  let epoch = 0;
  let queue: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let operation: { busy: boolean; error?: unknown; newer?: Newer; notices: Notice[] } = { busy: false, notices: [] };
  let status: BackupStatus = { ...device, ...operation, pending: !!device.since, overdue: overdue(device.since, now()), unstored: false };
  const listeners = new Set<() => void>();

  function publish() {
    if (vector) device = observe(device, vector, now());
    const unstored = !writeDeviceState(keys.store, device);
    // Without memory the count would start again on every load and never warn: it warns at once.
    status = { ...device, ...operation, pending: !!device.since, overdue: overdue(device.since, now()) || (unstored && !!device.since), unstored };
    listeners.forEach((l) => l());
  }
  const reread = async () => {
    vector = await readVector(database);
  };
  // If it cannot be read, what was known stays.
  const refresh = () => reread().then(publish, () => {});

  /** One Drive operation at a time, in the order they were asked for. */
  function run<T extends Outcome | undefined>(work: (context: Context & { now: Date }) => Promise<T>): Promise<T> {
    const mine = epoch;
    const alive = () => {
      if (mine !== epoch) throw new GoogleError("cancelled");
    };
    /** Nothing goes on after locking, not even with what was already on the way. */
    const guard = async <R>(request: () => Promise<R>) => {
      alive();
      const reply = await request();
      alive();
      return reply;
    };
    const guarded: Drive = {
      list: () => guard(() => drive.list()),
      upload: (name, bytes) => guard(() => drive.upload(name, bytes)),
      download: (id) => guard(() => drive.download(id)),
      delete: (id) => guard(() => drive.delete(id)),
    };
    const result = queue.then(async () => {
      alive();
      operation = { ...operation, busy: true };
      publish();
      try {
        const time = now();
        const r = await work({ database, drive: guarded, keys: current, now: time });
        alive();
        operation = { ...operation, error: r?.failure, ...(r && { newer: r.newer, notices: r.notices }) };
        if (r?.keys) adopt(r.keys);
        if (r?.covered) {
          await reread();
          device = recordBackup(device, r.covered, time, vector!, now());
        }
        return r;
      } catch (e) {
        if (mine === epoch) operation = { ...operation, error: e };
        throw e;
      } finally {
        operation = { ...operation, busy: false };
        await refresh();
      }
    });
    queue = result.catch(() => {});
    return result;
  }

  const automatic = () => {
    if (!permitted()) return;
    // A failure stays in the status; the next change or the button tries again.
    run(async (context) => {
      await reread();
      return observe(device, vector!, now()).since || operation.newer ? backUp(context) : undefined;
    }).catch(() => {});
  };

  function adopt(next: Keys) {
    current = next;
    onKeys(next);
  }

  return {
    run,
    adopt,
    keys: () => current,
    status: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Returns how to stop, which is what locking does. */
    start() {
      const mine = epoch;
      let seen: string;
      // A change is a new version: the upload counter, for one, does not count, or a failure would retry itself.
      const unsubscribe = database.onChange(() => void reread().then(() => {
        if (mine !== epoch || seen === (seen = JSON.stringify(vector))) return;
        publish();
        clearTimeout(timer);
        timer = setTimeout(automatic, pause);
      }, () => {}));
      // Three days can pass with the app open.
      const clock = setInterval(publish, 60_000);
      void reread().then(() => {
        seen = JSON.stringify(vector);
        publish();
      }, () => {});
      return () => {
        unsubscribe();
        clearTimeout(timer);
        clearInterval(clock);
        epoch++;
        forget();
      };
    },
    connected() {
      device = { ...device, connected: true };
      publish();
    },
    /** The person confirmed that a file holding `covered` is saved. */
    async saved(covered: Vector, time: Date) {
      await reread();
      device = recordBackup(device, covered, time, vector!, now());
      publish();
    },
  };
}
export type BackupSession = ReturnType<typeof createBackupSession>;
