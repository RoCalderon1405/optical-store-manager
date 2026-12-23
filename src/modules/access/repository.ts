/** The only place in the access that queries the database. */
import type { Database, Transaction } from "../../core/database/connection";
import { access } from "../../core/database/schema";

export async function readAccess(database: Database) {
  const [row] = await database.db.select().from(access);
  return row;
}

/** There is a single row: a second one is rejected by the key. */
export async function insertAccess(tx: Transaction, row: Omit<typeof access.$inferInsert, "id">) {
  await tx.insert(access).values({ id: 1, ...row });
}
