import { todayIn } from "../../../shared/validation";

/** Today in the store's time zone: the device's one while the store has no setting. Call it at use time. */
export const today = () => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
