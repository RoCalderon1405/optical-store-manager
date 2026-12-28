/** The only place in the backup that queries the database. */
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Database, Transaction } from "../../core/database/connection";
import { quietWrite } from "../../core/database/errors";
import { type Choices, type Conflict, type DeviceState, merge, type Row, sameState, type State, type Vector } from "./domain";

/** Editable patient fields; each one also needs its trigger in a migration. */
export const FIELDS = ["name", "phone", "email", "birth_date", "guardian_name", "guardian_phone"] as const;
export const PASSWORD_KEY = "setting/password";

/** Each row is one value, `data`, merged whole. Key `<table>/<id>`, or `<table>/<parent>/<id>` if it belongs to something. */
type Whole = { table: string; parent?: string; failure: string };
/** Rows are only added. `columns` are all of them, starting with `id`. */
type AppendOnly = { table: string; columns: readonly string[]; failure: string };

/**
 * The tables merged row by row, in the order their rows are written so that foreign keys hold.
 * Names go into the SQL as they are: only ever constants from here.
 */
const TABLES: readonly (Whole | AppendOnly)[] = [
  { table: "exam", parent: "patient_id", failure: "No se pudieron unir los exámenes; no se cambió nada." },
  { table: "product", failure: "No se pudieron unir los productos; no se cambió nada." },
  {
    table: "stock_movement",
    columns: ["id", "product_id", "quantity", "kind", "date", "unit_cost", "reason"],
    failure: "No se pudieron unir los movimientos de inventario; no se cambió nada.",
  },
  { table: "sale", columns: ["id", "patient_id", "date", "data"], failure: "No se pudieron unir las ventas; no se cambió nada." },
  { table: "sale_progress", failure: "No se pudo unir el avance de las ventas; no se cambió nada." },
  { table: "sale_return", columns: ["id", "sale_id", "date", "credited", "products", "reason"], failure: "No se pudieron unir las devoluciones; no se cambió nada." },
  { table: "return_review", failure: "No se pudo unir la revisión de las devoluciones; no se cambió nada." },
  { table: "fixed_expense", failure: "No se pudieron unir los gastos fijos; no se cambió nada." },
  { table: "expense", failure: "No se pudieron unir los gastos; no se cambió nada." },
  { table: "cash_movement", columns: ["id", "date", "cents", "reason"], failure: "No se pudieron unir los movimientos de caja; no se cambió nada." },
  { table: "cash_count", columns: ["id", "date", "moment", "counted", "expected", "note"], failure: "No se pudieron unir los cortes de caja; no se cambió nada." },
  { table: "appointment", failure: "No se pudieron unir las citas; no se cambió nada." },
  { table: "payment", columns: ["id", "patient_id", "cents", "date", "sale_id", "method", "fee"], failure: "No se pudieron unir los pagos; no se cambió nada." },
];
const WHOLE = TABLES.filter((t): t is Whole => !("columns" in t));
const APPEND_ONLY = TABLES.filter((t): t is AppendOnly => "columns" in t);

/** The same queries work for the local database and for a file from another device. */
const QUERIES = [
  "SELECT device, number FROM version",
  `SELECT c.key, c.value, coalesce(m.device, ''), coalesce(m.number, 0) FROM (
     ${FIELDS.map((c) => `SELECT 'patient/' || id || '/${c}' AS key, ${c} AS value FROM patient`).join(" UNION ALL ")}
     UNION ALL SELECT 'setting/' || key, value FROM setting
     ${WHOLE.map((t) => `UNION ALL SELECT '${t.table}/' || ${t.parent ? `${t.parent} || '/' || ` : ""}id, data FROM ${t.table}`).join(" ")}
   ) c LEFT JOIN mark m ON m.key = c.key`,
  ...APPEND_ONLY.map((t) => `SELECT ${t.columns.join(", ")} FROM ${t.table}`),
];

function toState([version, fields, ...appended]: unknown[][][]): State {
  return {
    vector: Object.fromEntries(version as [string, number][]),
    fields: Object.fromEntries((fields as [string, string, string, number][]).map(([key, value, device, number]) => [key, { value, device, number }])),
    rows: Object.fromEntries(APPEND_ONLY.map(({ table, columns }, i) => [
      table,
      Object.fromEntries((appended[i] as Row[string][][]).map((values) => [values[0], Object.fromEntries(columns.map((c, j) => [c, values[j]!]))])),
    ])),
  };
}

async function readFrom(tx: Transaction) {
  const rows: unknown[][][] = [];
  for (const c of QUERIES) rows.push((await tx.values(sql.raw(c))) as unknown[][]);
  const [[device]] = (await tx.values(sql`SELECT device FROM local`)) as [[string]];
  return { state: toState(rows), device };
}

export const readLocal = (database: Database) => database.db.transaction(readFrom);
export const readFile = async (database: Database, content: Uint8Array) => toState(await database.read(content, QUERIES));

export const readVector = async (database: Database): Promise<Vector> =>
  Object.fromEntries((await database.db.values(sql.raw(QUERIES[0]!))) as [string, number][]);

/** In the browser's storage and not in the database: so it is never merged nor travels in a backup. */
const deviceKey = (store: string) => `backup-state/${store}`;
const deviceState = z.object({
  connected: z.boolean().optional(),
  last: z.object({ time: z.iso.datetime(), vector: z.record(z.string(), z.number()) }).optional(),
  since: z.iso.datetime().optional(),
});

/** Unreadable counts as never backed up, which only errs towards warning. */
export function readDeviceState(store: string): DeviceState {
  try {
    return deviceState.parse(JSON.parse(localStorage.getItem(deviceKey(store)) ?? "{}"));
  } catch {
    return {};
  }
}

/** False if it could not be kept: then it is remembered only while the app is open. */
export function writeDeviceState(store: string, state: DeviceState) {
  try {
    localStorage.setItem(deviceKey(store), JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export async function nextUpload(database: Database) {
  const [[device, upload]] = (await database.db.values(sql`UPDATE local SET uploaded = uploaded + 1 RETURNING device, uploaded`)) as [[string, number]];
  return { device, upload };
}

export async function readPassword(database: Database) {
  const [row] = (await database.db.values(sql`SELECT value FROM setting WHERE key = 'password'`)) as [string][];
  return row?.[0];
}

export async function savePassword(db: Database["db"] | Transaction, value: string) {
  await db.run(sql`INSERT INTO setting VALUES ('password', ${value}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
}

const MERGE_COPY = /^\/copy-before-merge-(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d\.\d{3}Z)\.sqlite3$/;

/** Newest first. Normally there is one; an interrupted merge can leave more. */
export const mergeCopies = async (database: Database) => (await database.copies()).filter((n) => MERGE_COPY.test(n)).reverse();

/** A local copy made before a merge, with what tells whether that merge is still here. */
export async function readMergeCopy(database: Database, name: string) {
  const [version, local, password] = await database.read(await database.exportCopy(name), [
    QUERIES[0]!, "SELECT device FROM local", "SELECT value FROM setting WHERE key = 'password'",
  ]);
  return {
    name,
    time: name.replace(MERGE_COPY, "$1:$2:$3"),
    vector: Object.fromEntries(version as [string, number][]) as Vector,
    device: local![0]![0] as string,
    password: password![0]?.[0] as string | undefined,
  };
}

const dataOnly = (s: State): State => ({
  vector: {},
  fields: Object.fromEntries(Object.entries(s.fields).map(([k, c]) => [k, { value: c.value, device: "", number: 0 }])),
  rows: s.rows,
});

/**
 * Merges the remotes with the database in a single transaction. The local data is read again inside it,
 * so a choice made on data that has already changed is returned as a conflict.
 */
export function apply(database: Database, remotes: State[], choices: Choices): Promise<{ changed: boolean; conflicts: Conflict[] }> {
  return database.withCopy(async (tx, copy) => {
    const { state: before, device } = await readFrom(tx);
    const r = merge([before, ...remotes], device, choices);
    if ("conflicts" in r) return { changed: false, conflicts: r.conflicts };
    const after = r.state;
    if (sameState(before, after)) return { changed: false, conflicts: [] };
    // Only if data changes: otherwise the copy from before the last real merge would be lost.
    const changed = !sameState(dataOnly(before), dataOnly(after));
    if (changed) await copy();

    await tx.run(sql`UPDATE local SET merging = 1`);
    const changedFields = Object.entries(after.fields).filter(([k, c]) => {
      const a = before.fields[k];
      return !a || a.value !== c.value || a.device !== c.device || a.number !== c.number;
    });
    const patients = new Set(changedFields.filter(([k]) => k.startsWith("patient/")).map(([k]) => k.split("/")[1]!));
    for (const id of patients) {
      const values = [id, ...FIELDS.map((c) => after.fields[`patient/${id}/${c}`]!.value)];
      await tx.run(sql`INSERT INTO patient (${sql.raw(["id", ...FIELDS].join(", "))}) VALUES (${sql.join(values.map((v) => sql`${v}`), sql`, `)})
        ON CONFLICT (id) DO UPDATE SET ${sql.raw(FIELDS.map((c) => `${c} = excluded.${c}`).join(", "))}`);
    }
    for (const [key, c] of changedFields) {
      if (key.startsWith("setting/"))
        await tx.run(sql`INSERT INTO setting VALUES (${key.slice(8)}, ${c.value}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
      await tx.run(sql`INSERT INTO mark VALUES (${key}, ${c.device}, ${c.number})
        ON CONFLICT (key) DO UPDATE SET device = excluded.device, number = excluded.number`);
    }
    // The patients are already written above. A failed write must not let the row out in its error.
    for (const t of TABLES) {
      if (!("columns" in t)) {
        // The whole value is replaced, never a part of it.
        for (const [key, c] of changedFields.filter(([k]) => k.startsWith(`${t.table}/`))) {
          const ids = key.split("/").slice(1);
          const columns = t.parent ? [t.parent, "id"] : ["id"];
          await quietWrite(
            tx.run(sql`INSERT INTO ${sql.raw(t.table)} (${sql.raw(columns.join(", "))}, data) VALUES (${sql.join([...ids, c.value].map((v) => sql`${v}`), sql`, `)})
              ON CONFLICT (id) DO UPDATE SET data = excluded.data`),
            t.failure,
          );
        }
      } else {
        for (const [id, row] of Object.entries(after.rows[t.table]!)) {
          if (before.rows[t.table]![id]) continue;
          await quietWrite(
            tx.run(sql`INSERT INTO ${sql.raw(t.table)} (${sql.raw(t.columns.join(", "))}) VALUES (${sql.join(t.columns.map((c) => sql`${row[c]}`), sql`, `)})`),
            t.failure,
          );
        }
      }
    }
    for (const [d, n] of Object.entries(after.vector))
      await tx.run(sql`INSERT INTO version VALUES (${d}, ${n}) ON CONFLICT (device) DO UPDATE SET number = excluded.number`);
    await tx.run(sql`UPDATE local SET merging = 0`);
    return { changed, conflicts: [] };
  });
}
