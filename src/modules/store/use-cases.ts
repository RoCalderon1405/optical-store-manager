/** Reading and saving the name, brand, phone, time zone and address of the store. */
import type { Database, Transaction } from "../../core/database/connection";
import { StaleError } from "../../shared/stale";
import { parseStore, type Store, storeChanges } from "./domain";
import { readSettings, writeSettings } from "./repository";

const toStore = (s: Awaited<ReturnType<typeof readSettings>>) => parseStore(s["store-name"], s.brand, s["store-phone"], s["store-time-zone"], s["store-address"]);

/** For whoever has its own transaction. */
export const readStore = async (tx: Transaction) => toStore(await readSettings(tx));

export const loadStore = async (database: Database): Promise<Store> => toStore(await readSettings(database.db));

/**
 * Saves only what comes in `changes`, and returns the store as it ends up. `opened` is the store the form
 * was filled with: if something about to be written is no longer that, nothing is saved.
 */
export async function saveStore(database: Database, changes: unknown, opened: Store): Promise<Store> {
  const { name, brand, phone, timeZone, address } = storeChanges.parse(changes);
  await writeSettings(database, (settings) => {
    const stored = toStore(settings);
    // An empty phone, time zone or address is stored as '' and read as absent.
    const next = { name, brand, phone: phone === "" ? null : phone, timeZone: timeZone === "" ? null : timeZone, address: address === "" ? null : address };
    const text = (v: unknown) => JSON.stringify(v);
    const stale = (["name", "brand", "phone", "timeZone", "address"] as const).filter((k) =>
      next[k] !== undefined && text(stored[k]) !== text(opened[k]) && text(stored[k]) !== text(next[k]));
    if (stale.length) throw new StaleError("Estos datos cambiaron desde que abriste Configuración; no se guardó nada.", stored, stale);
    const values: [string, string][] = [];
    if (name !== undefined) values.push(["store-name", name]);
    if (brand) values.push(["brand", JSON.stringify(brand)]);
    if (phone !== undefined) values.push(["store-phone", phone]);
    if (timeZone !== undefined) values.push(["store-time-zone", timeZone]);
    if (address !== undefined) values.push(["store-address", address]);
    return values;
  });
  return loadStore(database);
}
