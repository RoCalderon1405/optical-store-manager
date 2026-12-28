/** The only place in the store that queries the database. `setting` is merged and backed up as it is. */
import { sql } from "drizzle-orm";
import type { Database, Transaction } from "../../core/database/connection";

export async function readSettings(db: Database["db"] | Transaction) {
  const rows = (await db.values(sql`SELECT key, value FROM setting WHERE key IN ('store-name', 'brand', 'store-phone', 'store-time-zone', 'store-address')`)) as [string, string][];
  return Object.fromEntries(rows) as { "store-name"?: string; brand?: string; "store-phone"?: string; "store-time-zone"?: string; "store-address"?: string };
}

/**
 * All of them or none; `decide` sees what is stored in the same transaction, and may throw. A value
 * equal to the stored one is not a new write (the triggers compare).
 */
export async function writeSettings(database: Database, decide: (stored: Awaited<ReturnType<typeof readSettings>>) => [key: string, value: string][]) {
  await database.db.transaction(async (tx) => {
    for (const [key, value] of decide(await readSettings(tx)))
      await tx.run(sql`INSERT INTO setting VALUES (${key}, ${value}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
  });
}
