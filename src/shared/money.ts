/** How money is paid or received. */
export const METHODS = ["Efectivo", "Tarjeta de débito", "Tarjeta de crédito", "Transferencia"] as const;
export type Method = (typeof METHODS)[number];

const format = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
/** From whole cents, for showing. */
export const pesos = (cents: number) => format.format(cents / 100);

/**
 * What was typed in pesos, as whole cents: "1,250.50" is 125050. Undefined if it is not clearly an amount.
 * The digits are joined as text, so there is no decimal arithmetic.
 */
export function parsePesos(text: string): number | undefined {
  const match = /^(\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return undefined;
  const cents = Number(match[1]!.replaceAll(",", "") + (match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : undefined;
}

/** Whole cents as they would be typed, for a field: 125050 is "1250.50". */
export function typedPesos(cents: number) {
  const digits = String(cents).padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`.replace(/\.00$/, "");
}
