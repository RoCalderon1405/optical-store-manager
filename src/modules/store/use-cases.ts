/** Reading and saving the name, brand and phone of the store. */
import type { Database } from "../../core/database/connection";
import { parseStore, type Store, storeChanges } from "./domain";
import { readSettings, writeSettings } from "./repository";

export async function loadStore(database: Database): Promise<Store> {
  const settings = await readSettings(database);
  return parseStore(settings["store-name"], settings.brand, settings["store-phone"]);
}

/** Saves only what comes in `changes`, and returns the store as it ends up. */
export async function saveStore(database: Database, changes: unknown): Promise<Store> {
  const { name, brand, phone } = storeChanges.parse(changes);
  const values: [string, string][] = [];
  if (name !== undefined) values.push(["store-name", name]);
  if (brand) values.push(["brand", JSON.stringify(brand)]);
  if (phone !== undefined) values.push(["store-phone", phone]);
  await writeSettings(database, values);
  return loadStore(database);
}
