/** Name, brand and phone of the store: what is valid to write and to read. No database, network or clock. */
import { z } from "zod";
import { isReadable, type Palette, READY_PALETTES } from "../../shared/palette";
import { cleanPhone, phone } from "../../shared/validation";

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

/** '' clears it. Not a union with '': that would hide the message behind "Invalid input". */
const optionalPhone = z.string()
  .refine((t) => !t.trim() || phone.safeParse(t).success, "El teléfono debe tener 10 dígitos")
  .transform((t) => phone.safeParse(t).data ?? "");

export type Logo = z.infer<typeof logo>;
export type Brand = z.infer<typeof brand>;
export type Store = { name: string | null; brand: Brand | null; phone: string | null };

export const EMPTY_STORE: Store = { name: null, brand: null, phone: null };
export const DEFAULT_PALETTE: Palette = READY_PALETTES[0]!;

export const storeChanges = z.object({ name: name.optional(), brand: brand.optional(), phone: optionalPhone.optional() });
export type StoreChanges = z.infer<typeof storeChanges>;

/** Stored values may be damaged or come from another version: whatever is not valid counts as absent. */
export function parseStore(storedName: string | undefined, storedBrand: string | undefined, storedPhone?: string): Store {
  let json: unknown;
  try { json = JSON.parse(storedBrand ?? "null"); } catch { json = null; }
  return { name: name.safeParse(storedName).data ?? null, brand: brand.safeParse(json).data ?? null, phone: phone.safeParse(storedPhone).data ?? null };
}

/** What was about to be written had changed in storage since the form was filled. */
export class StaleStoreError extends Error {
  readonly code = "stale-store";
  readonly stored: Store;
  readonly fields: (keyof Store)[];
  constructor(stored: Store, fields: (keyof Store)[]) {
    super("Estos datos cambiaron desde que abriste Configuración; no se guardó nada.");
    this.name = "StaleStoreError";
    this.stored = stored;
    this.fields = fields;
  }
}

export type StoreDraft = { name: string; brand: Brand; phone: string };

export const draftOf = (store: Store): StoreDraft => ({
  name: store.name ?? "",
  phone: store.phone ?? "",
  brand: store.brand ?? { primary: DEFAULT_PALETTE.primary, accent: DEFAULT_PALETTE.accent, logo: null },
});

/**
 * Only what the person changed: sending the rest would overwrite what arrived from another device.
 * A store without a name always sends it, so that it is asked for.
 */
export function changesOf(store: Store, draft: StoreDraft): StoreChanges {
  const before = draftOf(store);
  return {
    ...((draft.name.trim() !== before.name || store.name === null) && { name: draft.name }),
    ...(JSON.stringify(draft.brand) !== JSON.stringify(before.brand) && { brand: draft.brand }),
    ...(cleanPhone(draft.phone) !== before.phone && { phone: draft.phone }),
  };
}
