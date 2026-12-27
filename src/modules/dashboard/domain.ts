/** What Inicio shows of the sales: the jobs to deliver and what is owed. No database, network or clock. */
import { inFilter } from "../sales/domain";

type Job = Parameters<typeof inFilter>[0] & { id: string; date: string; progress: { promisedDate: string } };

/** The "Por entregar" list of Ventas, by promised date: the late ones first, those without a date last. */
export function jobsToDeliver<T extends Job>(sales: readonly T[]): T[] {
  const key = (s: Job) => `${s.progress.promisedDate || "9999"} ${s.date} ${s.id}`;
  return sales.filter((s) => inFilter(s, "pending")).sort((a, b) => key(a).localeCompare(key(b)));
}

export const dueWhen = (promisedDate: string, today: string) =>
  !promisedDate ? "none" : promisedDate < today ? "late" : promisedDate === today ? "today" : "later";

export const owedTotals = (sales: readonly { owed: number; overdue: number }[]) => ({
  owed: sales.reduce((sum, s) => sum + s.owed, 0),
  overdue: sales.reduce((sum, s) => sum + s.overdue, 0),
});
