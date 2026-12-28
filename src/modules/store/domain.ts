/** Name, brand, phone, time zone and address of the store: what is valid to write and to read. No database, network or clock. */
import { z } from "zod";
import { isReadable, type Palette, READY_PALETTES } from "../../shared/palette";
import { cleanPhone, collapse, phone } from "../../shared/validation";

export const MAX_NAME = 60;
export const MAX_ADDRESS = 200;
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

/** One line; '' clears it. */
const address = z.string().transform(collapse).pipe(z.string().max(MAX_ADDRESS, `Usa ${MAX_ADDRESS} caracteres como máximo`));

/** The zones of Mexico. A store without one uses the device's. */
export const TIME_ZONES = [
  { value: "America/Mexico_City", label: "Centro" },
  { value: "America/Cancun", label: "Quintana Roo" },
  { value: "America/Mazatlan", label: "Pacífico: Sinaloa, Nayarit, Baja California Sur" },
  { value: "America/Hermosillo", label: "Sonora" },
  { value: "America/Tijuana", label: "Baja California" },
  { value: "America/Ciudad_Juarez", label: "Ciudad Juárez" },
  { value: "America/Matamoros", label: "Frontera noreste: Reynosa, Matamoros, Nuevo Laredo" },
  { value: "America/Chihuahua", label: "Chihuahua" },
  { value: "America/Ojinaga", label: "Ojinaga" },
] as const;
const timeZone = z.enum(TIME_ZONES.map((z) => z.value));
/** '' clears it. */
const optionalTimeZone = z.enum(["", ...timeZone.options]);

export type Logo = z.infer<typeof logo>;
export type Brand = z.infer<typeof brand>;
export type Store = { name: string | null; brand: Brand | null; phone: string | null; timeZone: string | null; address: string | null };

export const EMPTY_STORE: Store = { name: null, brand: null, phone: null, timeZone: null, address: null };
export const DEFAULT_PALETTE: Palette = READY_PALETTES[0]!;

export const storeChanges = z.object({ name: name.optional(), brand: brand.optional(), phone: optionalPhone.optional(), timeZone: optionalTimeZone.optional(), address: address.optional() });
export type StoreChanges = z.infer<typeof storeChanges>;

/** Stored values may be damaged or come from another version: whatever is not valid counts as absent. */
export function parseStore(storedName: string | undefined, storedBrand: string | undefined, storedPhone?: string, storedTimeZone?: string, storedAddress?: string): Store {
  let json: unknown;
  try { json = JSON.parse(storedBrand ?? "null"); } catch { json = null; }
  return { name: name.safeParse(storedName).data ?? null, brand: brand.safeParse(json).data ?? null, phone: phone.safeParse(storedPhone).data ?? null, timeZone: timeZone.safeParse(storedTimeZone).data ?? null, address: address.safeParse(storedAddress).data || null };
}

export type StoreDraft = { name: string; brand: Brand; phone: string; timeZone: string; address: string };

export const draftOf = (store: Store): StoreDraft => ({
  name: store.name ?? "",
  phone: store.phone ?? "",
  timeZone: store.timeZone ?? "",
  address: store.address ?? "",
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
    ...(draft.timeZone !== before.timeZone && { timeZone: draft.timeZone as StoreChanges["timeZone"] }),
    ...(collapse(draft.address) !== before.address && { address: draft.address }),
  };
}
