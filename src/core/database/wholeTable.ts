/**
 * What every "whole" table shares: `(id, data)` with JSON in `data`, never deleted, edited whole.
 * A table may have more columns, such as its parent; they are passed along as they are.
 */
import { eq } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { StaleError } from "../../shared/stale";
import type { Transaction } from "./connection";
import { quietWrite } from "./errors";

type Whole = SQLiteTable & { id: SQLiteColumn; data: SQLiteColumn };

export function wholeTable<Table extends Whole, Value>(
  table: Table,
  options: {
    /** undefined if the stored text is not a value. */
    parse: (data: string) => Value | undefined;
    serialize: (value: Value) => string;
    notFound: string;
    stale: string;
    notSaved: string;
  },
) {
  const { parse, serialize, notFound, stale, notSaved } = options;
  type Row = Table["$inferSelect"] & { id: string; data: string };
  return {
    /** A row that cannot be parsed is left out and counted; it stays stored. */
    readable(rows: Row[]) {
      const values = rows.flatMap(({ data, ...columns }) => {
        const value = parse(data);
        return value ? [{ ...value, ...columns }] : [];
      });
      return { values, unreadable: rows.length - values.length };
    },

    async insert(tx: Transaction, row: Table["$inferInsert"]) {
      await quietWrite(tx.insert(table).values(row), notSaved);
    },

    /**
     * `opened` is the value as the person saw it. It is replaced whole, so if the stored one is
     * no longer that one (it arrived from another device meanwhile) nothing is overwritten.
     */
    async open(tx: Transaction, id: string, opened: Value) {
      const [row] = (await tx.select().from(table).where(eq(table.id, id))) as Row[];
      if (!row) throw new Error(notFound);
      const found = parse(row.data);
      if (!found || serialize(found) !== serialize(opened)) throw new StaleError(stale);
      return {
        row,
        found,
        /** Writing what is already there would advance the backup version, so it writes nothing. */
        async replace(value: Value) {
          const data = serialize(value);
          if (data !== serialize(found)) await quietWrite(tx.update(table).set({ data } as Table["$inferInsert"]).where(eq(table.id, id)), notSaved);
        },
      };
    },
  };
}
