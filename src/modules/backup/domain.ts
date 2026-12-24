/** Pure rules for comparing and merging backups. No database, network or clock. */

/** Device → last write number known from it. */
export type Vector = Record<string, number>;
/** Who last wrote a piece of data, and with which number. */
export type Field = { value: string; device: string; number: number };
export type Payment = { id: string; patientId: string; cents: number; date: string };
export type State = {
  vector: Vector;
  /** `patient/<id>/<field>`, `setting/<key>` and `exam/<patientId>/<examId>` (a whole exam). */
  fields: Record<string, Field>;
  payments: Record<string, Payment>;
};
export type Comparison = "same" | "drive" | "here" | "both";
export type Conflict = {
  /** Includes the options seen: if something changed afterwards, the choice no longer applies to it. */
  id: string;
  key: string;
  options: { value: string; here: boolean }[];
};
/** conflict id → chosen value. */
export type Choices = Record<string, string>;

export class PaymentMismatchError extends Error {
  readonly code = "payment-mismatch";
  constructor() {
    super("Un mismo pago aparece con datos distintos; no se cambió nada.");
    this.name = "PaymentMismatchError";
  }
}

const knows = (vector: Vector, f: Field) => (vector[f.device] ?? 0) >= f.number;
const covers = (a: Vector, b: Vector) => Object.entries(b).every(([d, n]) => (a[d] ?? 0) >= n);

export function compare(here: Vector, drive: Vector): Comparison {
  const [h, d] = [covers(here, drive), covers(drive, here)];
  return h && d ? "same" : d ? "drive" : h ? "here" : "both";
}

export function mergeVectors(vectors: Vector[]): Vector {
  const all: Vector = {};
  for (const v of vectors) for (const [d, n] of Object.entries(v)) all[d] = Math.max(all[d] ?? 0, n);
  return all;
}

/**
 * Whether the merge that `copy` was made for is still in `here`. Replacing the database, as undoing does,
 * changes the device; a merge that failed after its copy brought nothing from the others.
 */
export const mergeRemains = (copy: { device: string; vector: Vector }, here: { device: string; vector: Vector }) =>
  copy.device === here.device && Object.entries(here.vector).some(([d, n]) => d !== here.device && n > (copy.vector[d] ?? 0));

const sorted = <T>(o: Record<string, T>) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1));
export const sameState = (a: State, b: State) => {
  const text = (s: State) => JSON.stringify([sorted(s.vector), sorted(s.fields), sorted(s.payments)]);
  return text(a) === text(b);
};

function mergePayments(states: State[]) {
  const payments: Record<string, Payment> = {};
  for (const s of states)
    for (const p of Object.values(s.payments)) {
      const other = payments[p.id];
      if (other && (other.patientId !== p.patientId || other.cents !== p.cents || other.date !== p.date)) throw new PaymentMismatchError();
      payments[p.id] = p;
    }
  return payments;
}

/**
 * Merges any number of states; the first one is this device's and the order of the rest
 * does not matter. In each field, the values that another one already knew when writing its own are
 * discarded; if different values remain, it is a conflict and there is no result until all are chosen.
 */
export function merge(states: State[], own: string, choices: Choices = {}): { state: State } | { conflicts: Conflict[] } {
  const vector = mergeVectors(states.map((s) => s.vector));
  const payments = mergePayments(states);
  const fields: Record<string, Field> = {};
  const conflicts: Conflict[] = [];
  const chosen: [string, string][] = [];
  let missing = false;

  for (const key of new Set(states.flatMap((s) => Object.keys(s.fields)))) {
    const seen = states.flatMap((s) => (s.fields[key] ? [{ ...s.fields[key], from: s.vector }] : []));
    let alive = seen.filter((a) => !seen.some((b) => knows(b.from, a) && !knows(a.from, b)));
    if (!alive.length) alive = seen;
    // One representative per value, the same whatever the order of arrival.
    alive.sort((a, b) => b.number - a.number || (a.device < b.device ? 1 : a.device > b.device ? -1 : 0));
    const options = alive.filter((a, i) => alive.findIndex((b) => b.value === a.value) === i);
    const { value, device, number } = options[0]!;
    if (options.length === 1) {
      fields[key] = { value, device, number };
      continue;
    }
    const byValue = options.map((o) => [o.value, o.device, o.number] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const id = JSON.stringify([key, byValue]);
    const choice = choices[id];
    const here = states[0]!.fields[key]?.value;
    conflicts.push({ id, key, options: byValue.map(([v]) => ({ value: v, here: v === here })) });
    if (choice !== undefined && options.some((o) => o.value === choice)) chosen.push([key, choice]);
    else missing = true;
  }
  // While one is missing all are returned, so they are chosen at once.
  if (missing) return { conflicts };
  if (chosen.length) {
    // The choice is a new write that already knows both.
    const number = (vector[own] ?? 0) + 1;
    vector[own] = number;
    for (const [key, value] of chosen) fields[key] = { value, device: own, number };
  }
  return { state: { vector, fields, payments } };
}

/**
 * Which of the own backups are surplus. They are sorted by upload number, never by time: the last two
 * uploads are kept, and the last one of each of the 7 most recent days that had a backup.
 */
export function surplus<T extends { upload: number; day: string }>(own: T[]): T[] {
  const days = new Set<string>();
  return [...own]
    .sort((a, b) => b.upload - a.upload)
    .filter((a, i) => {
      const lastOfDay = !days.has(a.day) && days.size < 7;
      if (lastOfDay) days.add(a.day);
      return i >= 2 && !lastOfDay;
    });
}

/**
 * What this device remembers about its own backups. It is not data of the store: it is not merged and
 * it does not travel inside a backup.
 */
export type DeviceState = {
  /** Google Drive was connected here at some time. */
  connected?: boolean;
  /** The last backup that is known to be saved, and what it covered. */
  last?: { time: string; vector: Vector };
  /** Since when there are changes without a backup. */
  since?: string;
};

/** Starts or stops counting according to what is in the database now. */
export function observe(state: DeviceState, vector: Vector, now: Date): DeviceState {
  if (covers(state.last?.vector ?? {}, vector)) return { ...state, since: undefined };
  // A clock moved backwards starts the count again instead of postponing it until that date.
  const counting = state.since && Date.parse(state.since) <= now.getTime();
  return { ...state, since: counting ? state.since : now.toISOString() };
}

/** `covered` was saved at `time`; `vector` is what there is now, which may already be more. */
export function recordBackup(state: DeviceState, covered: Vector, time: Date, vector: Vector, now: Date): DeviceState {
  const last = { time: time.toISOString(), vector: mergeVectors([state.last?.vector ?? {}, covered]) };
  return observe({ ...state, last, since: last.time }, vector, now);
}

export const WARNING_AFTER = 3 * 24 * 60 * 60 * 1000;
export const overdue = (since: string | undefined, now: Date) => !!since && now.getTime() - Date.parse(since) >= WARNING_AFTER;
