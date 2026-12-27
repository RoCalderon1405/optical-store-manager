/** Inicio against the real database: each figure equals its list or closing. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import { collectedOf, monthOf, weekOf } from "../src/modules/closings/domain";
import { inFilter } from "../src/modules/sales/domain";
import { fingerprint, openDb, test, withDatabase } from "./helpers";

/** A Wednesday: the week is December 21 to 27. */
const TODAY = "2026-12-23";
const uuid = () => crypto.randomUUID();
const PRODUCT = { sku: "", category: "", model: "", cost: null, price: null, minimum: 0, active: true };

type Module = "appointments" | "closings" | "dashboard" | "expenses" | "inventory" | "sales";
/* eslint-disable @typescript-eslint/no-explicit-any */
const run = (p: Page, module: Module, action: string, ...args: unknown[]): Promise<any> =>
  p.evaluate(
    ({ module, action, args }) => (window.testApi[module] as unknown as Record<string, (...a: unknown[]) => Promise<any>>)[action]!(window.database, ...args),
    { module, action, args },
  );
const sqlRun = (p: Page, q: string) => p.evaluate(async (q) => void (await window.database.db.run(window.testApi.sql.raw(q))), q);

test("every figure equals the one of its list or closing, and reading writes nothing", async ({ launch }) => {
  const page = await withDatabase(await launch());
  expect(await openDb(page)).toBe("opened");

  const frame = await run(page, "inventory", "createProduct", { ...PRODUCT, description: "Armazón Ficticio", price: 50000, cost: 10000, minimum: 3 }, TODAY, 5);
  await run(page, "inventory", "createProduct", { ...PRODUCT, description: "Estuche Ficticio", price: 1000, minimum: 2 }, TODAY, 9);
  await run(page, "inventory", "createProduct", { ...PRODUCT, description: "Paño Ficticio", minimum: 2, active: false }, TODAY, 0);

  const sell = async (date: string, price: number, extra: Record<string, unknown> = {}) => {
    const id = uuid();
    await run(page, "sales", "createSale", { id, date, lines: [{ description: "Mica ficticia", quantity: 1, unitPrice: price }], ...extra }, TODAY);
    return id;
  };
  const pay = (cents: number) => ({ payment: { cents, method: "Efectivo" } });
  const progressOf = async (id: string) => (await run(page, "sales", "readSale", id, TODAY)).sale.progress;

  // Overdue since the 15th, late since the 20th.
  const late = await sell("2026-12-10", 80000, { progress: { promisedDate: "2026-12-20", dueDates: [{ date: "2026-12-15", cents: 30000 }] } });
  await run(page, "sales", "addPayment", { id: uuid(), saleId: late, cents: 5000, method: "Efectivo", date: "2026-12-21" }, TODAY);
  // Today: two frames, one comes back.
  const returned = await sell(TODAY, 0, { lines: [{ productId: frame.id, quantity: 3 }], ...pay(60000), progress: { promisedDate: TODAY } });
  await run(page, "sales", "addReturn", { id: uuid(), saleId: returned, credited: 100000, products: [{ productId: frame.id, quantity: 1 }], reason: "Ficticia" }, TODAY);
  await run(page, "sales", "refund", { id: uuid(), saleId: returned, cents: 10000, method: "Efectivo" }, TODAY);
  const cancelled = await sell("2026-12-22", 40000, pay(1000));
  await run(page, "sales", "cancelSale", cancelled, await progressOf(cancelled), { restock: [] }, TODAY);
  // Delivered and paid the week before.
  await sell("2026-12-01", 20000, { ...pay(20000), progress: { status: "Entregado" } });
  // Enough pending ones for the list to be cut, one without a date.
  await sell("2026-12-11", 1000);
  for (const day of ["24", "25", "26", "28", "29"]) await sell("2026-12-11", 1000, { progress: { promisedDate: `2026-12-${day}` } });

  const expense = { category: "", supplier: "", method: "Efectivo", affectsResult: true, fixedId: null, voided: false, date: TODAY, paidDate: TODAY };
  await run(page, "expenses", "createExpense", { ...expense, id: uuid(), description: "Luz ficticia", amount: 200000 }, TODAY);
  await run(page, "expenses", "createExpense", { ...expense, id: uuid(), description: "Anulado ficticio", amount: 9999, voided: true }, TODAY);
  await run(page, "expenses", "createFixedExpense", { id: uuid(), category: "", description: "Renta ficticia", amount: 31000, firstDay: "2026-12-01", lastDay: "" });

  // Today's still to come, in order, sharing some time; the attended one, a cancelled one and tomorrow's stay out.
  await sqlRun(page, "INSERT INTO patient (id, name, phone) VALUES ('p1', 'Persona Ficticia', '4495550101')");
  const book = async (start: string, date = TODAY) => {
    const id = uuid();
    await run(page, "appointments", "createAppointment", { id, patientId: "p1", date, start, minutes: 30 });
    return id;
  };
  const second = await book("11:00");
  const first = await book("09:00");
  const dropped = await book("10:00");
  await book("09:00", "2026-12-24");
  const stored = (id: string) => run(page, "appointments", "findAppointment", id);
  await run(page, "appointments", "updateAppointment", dropped, await stored(dropped), { status: "Cancelada" });
  await run(page, "appointments", "updateAppointment", first, await stored(first), { status: "Atendida" });
  const third = uuid();
  await sqlRun(page, `INSERT INTO appointment VALUES ('${third}', '{"patientId":"p1","date":"${TODAY}","start":"11:15","minutes":30,"reason":"","status":"Programada","invite":false}')`);
  expect(await run(page, "appointments", "findAppointment", uuid())).toBeUndefined();
  expect((await stored(first)).patientName).toBe("Persona Ficticia");

  const bytes = await fingerprint(page);
  const home = await run(page, "dashboard", "readDashboard", TODAY);
  expect(await fingerprint(page)).toBe(bytes);

  const { values: agenda } = await run(page, "appointments", "listAppointments", TODAY, TODAY);
  expect(home.appointments.map((a: any) => a.id)).toEqual(agenda.filter((a: any) => a.status === "Programada").map((a: any) => a.id));
  expect(home.appointments).toEqual([
    { id: second, start: "11:00", name: "Persona Ficticia", overlaps: true },
    { id: third, start: "11:15", name: "Persona Ficticia", overlaps: true },
  ]);
  expect(home.appointmentCount).toBe(2);
  expect(home.noAppointments).toBe(false);

  const { sales } = await run(page, "sales", "listSales", TODAY);
  const pending = sales.filter((s: any) => inFilter(s, "pending"));
  expect(home.pending).toBe(pending.length);
  expect(home.pending).toBe(8);
  expect(home.jobs.map((j: any) => j.promisedDate)).toEqual(["2026-12-20", TODAY, "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-28"]);
  expect(home.jobs.map((j: any) => j.id).every((id: string) => pending.some((s: any) => s.id === id))).toBe(true);
  const sum = (key: "owed" | "overdue") => sales.reduce((total: number, s: any) => total + s[key], 0);
  expect(home.owed).toBe(sum("owed"));
  expect(home.overdue).toBe(sum("overdue"));
  expect(home.overdue).toBe(25000);

  const closing = (period: { from: string; to: string }) => run(page, "closings", "readClosing", period, TODAY);
  expect(home.today).toBe(collectedOf((await closing({ from: TODAY, to: TODAY })).cash));
  expect(home.today).toBe(50000);
  expect(home.week).toBe(collectedOf((await closing(weekOf(TODAY))).cash));
  expect(home.week).toBe(56000);
  const month = await closing(monthOf(TODAY));
  expect(home.month).toEqual({ from: "2026-12-01", total: month.result.total });
  expect(home.month.total).toBeLessThan(0);

  const low = (await run(page, "inventory", "listProducts")).products.filter((p: any) => p.active && p.low);
  expect(home.low).toEqual(low);
  expect([home.lowCount, home.low[0].stock]).toEqual([1, 3]);
  expect(home).toMatchObject({ noSales: false, noMoney: false, noProducts: false, incomplete: false });

  await sqlRun(page, "INSERT INTO expense VALUES ('damaged', '{}')");
  expect(await run(page, "dashboard", "readDashboard", TODAY)).toEqual({ ...home, incomplete: true });

  // An attended one is not listed, but whoever it overlaps is still warned. With none left, not "none today".
  await run(page, "appointments", "updateAppointment", third, await stored(third), { status: "Atendida" });
  expect((await run(page, "dashboard", "readDashboard", TODAY)).appointments).toEqual([{ id: second, start: "11:00", name: "Persona Ficticia", overlaps: true }]);
  await run(page, "appointments", "updateAppointment", second, await stored(second), { status: "Atendida" });
  expect(await run(page, "dashboard", "readDashboard", TODAY)).toMatchObject({ appointments: [], appointmentCount: 0, noAppointments: false });
  expect(await run(page, "dashboard", "readDashboard", "2026-12-25")).toMatchObject({ appointments: [], noAppointments: true });

  // A damaged appointment is told too, and does not stop the rest.
  await sqlRun(page, "INSERT INTO appointment VALUES ('damaged', '{}')");
  expect((await run(page, "appointments", "findAppointment", "damaged"))).toBeUndefined();
});
