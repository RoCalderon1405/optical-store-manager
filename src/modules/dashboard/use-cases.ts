/** Everything Inicio shows, read at one moment. Each figure comes from the function of its list or closing. */
import type { Database } from "../../core/database/connection";
import { collectedOf, monthOf, weekOf } from "../closings/domain";
import { closingFrom, readClosingRows } from "../closings/use-cases";
import { searchProducts } from "../inventory/domain";
import { readStock } from "../inventory/use-cases";
import { findPatient } from "../patients/use-cases";
import { jobsToDeliver, owedTotals } from "./domain";

/** Rows of each list; the rest are in their section. */
export const SHOWN = 6;

export const readDashboard = (database: Database, today: string) =>
  database.db.transaction(async (tx) => {
    const rows = await readClosingRows(tx, today);
    const sales = rows.sales.map((d) => d.sale);
    const stock = await readStock(tx);
    const pending = jobsToDeliver(sales);
    const jobs = [];
    // Only the patients on screen: there may be thousands.
    for (const sale of pending.slice(0, SHOWN)) {
      const name = sale.patientId === null ? "Sin paciente" : (await findPatient(tx, sale.patientId))?.name ?? "Paciente";
      jobs.push({ id: sale.id, name, status: sale.status, promisedDate: sale.progress.promisedDate });
    }
    const day = closingFrom(rows, { from: today, to: today }, today);
    const week = closingFrom(rows, weekOf(today), today);
    const month = closingFrom(rows, monthOf(today), today);
    const low = searchProducts("", stock.products.filter((p) => p.active && p.low));
    return {
      jobs,
      pending: pending.length,
      today: collectedOf(day.cash),
      week: collectedOf(week.cash),
      ...owedTotals(sales),
      month: { from: month.from, total: month.result.total },
      low: low.slice(0, SHOWN),
      lowCount: low.length,
      noSales: !sales.length,
      noProducts: !stock.products.length,
      noMoney: !sales.length && !rows.payments.length && !rows.expenses.length && !rows.fixed.length,
      incomplete: stock.unreadable + stock.unreadableSales + Object.values(month.unreadable).reduce((sum, n) => sum + n, 0) > 0,
    };
  });
