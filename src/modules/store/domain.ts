/** Name and brand of the store: what is valid to write and to read. No database, network or clock. */
import { z } from "zod";
import { isReadable, type Palette, READY_PALETTES } from "../../shared/palette";

export const MAX_NAME = 60;
/** Room for a 480x200 PNG that compresses badly, as base64. */
export const MAX_LOGO = 600_000;

const name = z.string().trim().min(1, "Escribe el nombre de tu óptica").max(MAX_NAME, `Usa ${MAX_NAME} caracteres como máximo`);
const color = z.string().refine(isReadable, "Ese color no se lee bien");
const logo = z.object({
  // The fixed start is the PNG signature.
  png: z.string().max(MAX_LOGO, "La imagen pesa demasiado; usa una más sencilla").regex(/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/, "Imagen no válida"),
  /** Which background it needs: a "dark" logo needs a light one, and a "light" one a dark one. */
  tone: z.enum(["dark", "light", "any"]),
});
/** Colours and logo are one value, so that merging two devices never mixes them. */
const brand = z.object({ primary: color, accent: color, logo: logo.nullable() });

export type Logo = z.infer<typeof logo>;
export type Brand = z.infer<typeof brand>;
export type Store = { name: string | null; brand: Brand | null };

export const EMPTY_STORE: Store = { name: null, brand: null };
export const DEFAULT_PALETTE: Palette = READY_PALETTES[0]!;

export const storeChanges = z.object({ name: name.optional(), brand: brand.optional() });
export type StoreChanges = z.infer<typeof storeChanges>;

/** Stored values may be damaged or come from another version: whatever is not valid counts as absent. */
export function parseStore(storedName: string | undefined, storedBrand: string | undefined): Store {
  let json: unknown;
  try { json = JSON.parse(storedBrand ?? "null"); } catch { json = null; }
  return { name: name.safeParse(storedName).data ?? null, brand: brand.safeParse(json).data ?? null };
}

export const draftOf = (store: Store): { name: string; brand: Brand } => ({
  name: store.name ?? "",
  brand: store.brand ?? { primary: DEFAULT_PALETTE.primary, accent: DEFAULT_PALETTE.accent, logo: null },
});

/**
 * Only what the person changed: sending the rest would overwrite what arrived from another device.
 * A store without a name always sends it, so that it is asked for.
 */
export function changesOf(store: Store, draft: { name: string; brand: Brand }): StoreChanges {
  const before = draftOf(store);
  return {
    ...((draft.name.trim() !== before.name || store.name === null) && { name: draft.name }),
    ...(JSON.stringify(draft.brand) !== JSON.stringify(before.brand) && { brand: draft.brand }),
  };
}
