const format = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
/** From whole cents, for showing. */
export const pesos = (cents: number) => format.format(cents / 100);
