/** A typed count of pieces; NaN, which the rules refuse, if it is not only digits. */
export const units = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : NaN);
