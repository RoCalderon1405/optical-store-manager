/** The only place in the access that queries the database. */
import type { Database, Transaction } from "../../core/database/connection";
import { access } from "../../core/database/schema";

export async function readAccess(database: Database) {
  const [row] = await database.db.select().from(access);
  return row;
}

/** The access that travels inside a backup, without touching the database. */
export async function readFileAccess(database: Database, content: Uint8Array) {
  const [rows] = await database.read(content, ["SELECT store, email FROM access"]);
  const [row] = rows as [store: string, email: string][];
  return row && { store: row[0], email: row[1] };
}

/** There is a single row: a second one is rejected by the key. */
export async function insertAccess(tx: Transaction, row: Omit<typeof access.$inferInsert, "id">) {
  await tx.insert(access).values({ id: 1, ...row });
}
