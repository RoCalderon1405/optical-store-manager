import { expect, test } from "vitest";
import { dueWhen, jobsToDeliver, owedTotals } from "../src/modules/dashboard/domain";

const job = (id: string, promisedDate: string, status: "Solicitado" | "Listo" | "Entregado" | "Cancelado" = "Solicitado", date = "2026-12-01") =>
  ({ id, date, status, folio: id, patientId: null, owed: 0, overdue: 0, progress: { promisedDate } });

test("jobs to deliver: the late ones first, then by promised date, those without one last; never delivered or cancelled", () => {
  const jobs = [
    job("none-new", "", "Solicitado", "2026-12-20"), job("later", "2026-12-30"), job("delivered", "2026-12-01", "Entregado"), job("today", "2026-12-23", "Listo"),
    job("none-old", ""), job("cancelled", "2026-12-02", "Cancelado"), job("late", "2026-12-22"), job("latest", "2025-11-05"),
  ];
  expect(jobsToDeliver(jobs).map((j) => j.id)).toEqual(["latest", "late", "today", "later", "none-old", "none-new"]);
});

test("late, today, later or without date", () => {
  expect(["2026-12-22", "2026-12-23", "2026-12-24", ""].map((d) => dueWhen(d, "2026-12-23"))).toEqual(["late", "today", "later", "none"]);
});

test("owed and overdue add up what each sale says", () => {
  expect(owedTotals([{ owed: 500, overdue: 100 }, { owed: 0, overdue: 0 }, { owed: 250, overdue: 250 }])).toEqual({ owed: 750, overdue: 350 });
  expect(owedTotals([])).toEqual({ owed: 0, overdue: 0 });
});
