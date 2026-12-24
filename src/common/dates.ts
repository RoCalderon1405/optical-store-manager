import { todayIn } from "../shared/validation";

/** Today in the store's time zone: the device's one while the store has no setting. Call it at use time. */
export const today = () => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);

/** In UTC on both sides: the stored day is the one shown, whatever the time zone. */
const long = new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "UTC" });
export const longDate = (date: string) => long.format(new Date(date));

/** A moment, in the device's time zone. */
const moment = new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeStyle: "short" });
export const dateTime = (time: string) => moment.format(new Date(time));
