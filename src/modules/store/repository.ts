/** The only place in the store that queries the database. `setting` is merged and backed up as it is. */
import { sql } from "drizzle-orm";
import type { Database } from "../../core/database/connection";

export async function readSettings(database: Database) {
  const rows = (await database.db.values(sql`SELECT key, value FROM setting WHERE key IN ('store-name', 'brand', 'store-phone')`)) as [string, string][];
  return Object.fromEntries(rows) as { "store-name"?: string; brand?: string; "store-phone"?: string };
}

/** All of them or none. A value equal to the stored one is not a new write (the triggers compare). */
export async function writeSettings(database: Database, values: [key: string, value: string][]) {
  await database.db.transaction(async (tx) => {
    for (const [key, value] of values)
      await tx.run(sql`INSERT INTO setting VALUES (${key}, ${value}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
  });
}
