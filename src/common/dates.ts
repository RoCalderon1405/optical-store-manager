import { todayIn } from "../shared/validation";

/** The store's time zone; undefined means the device's one. */
let zone: string | undefined;

/** Set by the app whenever its store changes. A zone this browser does not know leaves the device's. */
export function setStoreTimeZone(timeZone: string | null) {
  try {
    zone = timeZone ? new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone : undefined;
  } catch {
    zone = undefined;
  }
}

export const timeZone = () => zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Today in the store's time zone. Call it at use time. */
export const today = () => todayIn(timeZone());

/** In UTC on both sides: the stored day is the one shown, whatever the time zone. */
const long = new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "UTC" });
export const longDate = (date: string) => long.format(new Date(date));

const short = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" });
/** "28 dic", for a narrow column. */
export const shortDate = (date: string) => short.format(new Date(date));

const month = new Intl.DateTimeFormat("es-MX", { month: "long", timeZone: "UTC" });
export const monthWord = (date: string) => month.format(new Date(date));

const weekday = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "Miércoles, 23 de diciembre de 2026". */
export const dayName = (date: string) => {
  const name = weekday.format(new Date(date));
  return name[0]!.toUpperCase() + name.slice(1);
};

/** "Del 21 al 27 de diciembre de 2026", saying the month and the year once when both ends share them. */
export function rangeName(from: string, to: string) {
  const start = from.slice(0, 7) === to.slice(0, 7) ? String(Number(from.slice(8)))
    : from.slice(0, 4) === to.slice(0, 4) ? longDate(from).replace(/ de \d{4}$/, "") : longDate(from);
  return `Del ${start} al ${longDate(to)}`;
}

/** A moment, in the store's time zone. */
export const dateTime = (time: string) => new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeStyle: "short", timeZone: zone }).format(new Date(time));
