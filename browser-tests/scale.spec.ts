/**
 * A fictional store of 5,000 patients: how long each read takes, and a backup file to open it in the app
 * ("Ya uso la app en otro dispositivo"). Not part of the suite: `SCALE=1 npx playwright test -c browser-tests/playwright.config.ts scale`.
 */
import { writeFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { todayIn } from "../src/shared/validation";
import { openDb, test, withDatabase } from "./helpers";

/** `SEED=1` instead: a small store around today, with made-up names, to try the app by hand. */
const SEED = !!process.env.SEED;
const TODAY = SEED ? todayIn("America/Mexico_City") : "2026-12-23";
const SIZE = SEED
  ? { patients: 30, exams: 40, products: 25, sales: 40, expenses: 12, fixed: 2, appointments: 20 }
  : { patients: 5000, exams: 8000, products: 1500, sales: 8000, expenses: 3000, fixed: 8, appointments: 6000 };

test("a store of 5,000 patients", async ({ launch }, info) => {
  test.skip(!process.env.SCALE && !SEED, "only on request");
  test.setTimeout(600_000);
  const page = await withDatabase(await launch());
  expect(await openDb(page)).toBe("opened");

  const result = await page.evaluate(async ({ today, SIZE, SEED }) => {
    const api = window.testApi;
    const database = window.database;
    /** Random like the real ones: sequential ids would compress far better than a store's. */
    const ids = new Map<string, string>();
    const id = (kind: number, n: number) => ids.get(`${kind}/${n}`) ?? ids.set(`${kind}/${n}`, crypto.randomUUID()).get(`${kind}/${n}`)!;
    /** `n` days before today; a negative one is ahead. */
    const day = (n: number) => new Date(Date.parse(today) - n * 86_400_000).toISOString().slice(0, 10);
    const json = (value: unknown) => `'${JSON.stringify(value)}'`;
    const eye = { sphere: "-1.25", cylinder: "-0.50", axis: "90", addition: "", acuity: "20/20" };
    const times: Record<string, number> = {};
    const timed = async (name: string, work: () => Promise<unknown>) => {
      const from = performance.now();
      const value = await work();
      times[name] = Math.round(performance.now() - from);
      return value;
    };

    const first = ["Ana", "Luis", "María", "Carlos", "Sofía", "Jorge"];
    const last = ["Prueba", "Ejemplo", "Ficticio", "Muestra", "Demo"];
    const name = (n: number) => (SEED ? `${first[n % 6]} ${last[n % 5]}` : `Persona Ficticia ${n}`);
    /** One transaction, a few hundred rows per statement. The triggers run, as when the store typed them. */
    await timed("seed", () =>
      database.db.transaction(async (tx) => {
        const insert = async (table: string, count: number, row: (n: number) => string) => {
          for (let from = 0; from < count; from += 500) {
            const rows = Array.from({ length: Math.min(500, count - from) }, (_, i) => `(${row(from + i)})`);
            await tx.run(api.sql.raw(`INSERT INTO ${table} VALUES ${rows.join(",")}`));
          }
        };
        await insert("patient (id, name, phone, email)", SIZE.patients, (n) => `'${id(1, n)}','${name(n)}','449${String(n).padStart(7, "0")}',''`);
        await insert("exam", SIZE.exams, (n) =>
          `'${id(2, n)}','${id(1, n % SIZE.patients)}',${json({ date: day(n % 900), right: eye, left: eye, pupillaryDistance: "62", notes: "" })}`);
        await insert("product", SIZE.products, (n) =>
          `'${id(3, n)}',${json({ sku: `F-${n}`, category: "Armazón", description: `Armazón ficticio ${n}`, model: "", cost: 15000, price: 90000, minimum: 2, active: true })}`);
        await insert("stock_movement", SIZE.products, (n) => `'${id(4, n)}','${id(3, n)}',${SEED && n < 3 ? 1 : 20},'Inicial','${day(900)}',15000,''`);
        const lines = (n: number) => [{ productId: id(3, n % SIZE.products), description: "Armazón ficticio", quantity: 1, unitPrice: 90000, unitCost: 15000 }];
        await insert("sale", SIZE.sales, (n) =>
          `'${id(5, n)}','${id(1, n % SIZE.patients)}','${day(n % 900)}',${json({ lines: lines(n), discount: 0, note: "", warrantyOf: null })}`);
        await insert("sale_progress", SIZE.sales, (n) =>
          `'${id(5, n)}',${json({ status: n % 900 < 20 ? "En proceso" : "Entregado", laboratory: "", laboratoryCost: 20000, lens: "Mica ficticia", treatments: "", promisedDate: day((n % 900) - 7), dueDates: [], duePaid: 0, note: "", cancelled: null })}`);
        // Two payments per sale; one in ten still owes half.
        await insert("payment (id, patient_id, cents, date, sale_id, method, fee)", SIZE.sales * 19 / 10, (n) => {
          const sale = n < SIZE.sales ? n : (n - SIZE.sales) + Math.floor((n - SIZE.sales) / 9);
          return `'${id(6, n)}','${id(1, sale % SIZE.patients)}',45000,'${day(sale % 900)}','${id(5, sale)}','Efectivo',0`;
        });
        await insert("expense", SIZE.expenses, (n) =>
          `'${id(7, n)}',${json({ date: day(n % 900), category: "", description: "Gasto ficticio", supplier: "", amount: 12000, method: "Efectivo", paidDate: day(n % 900), affectsResult: true, fixedId: null, voided: false })}`);
        await insert("fixed_expense", SIZE.fixed, (n) => `'${id(8, n)}',${json({ category: "", description: "Renta ficticia", amount: 300000, firstDay: day(900), lastDay: "" })}`);
        await insert("appointment", SIZE.appointments, (n) =>
          `'${id(9, n)}',${json({ patientId: id(1, n % SIZE.patients), date: day(SEED ? (n % 7) - 3 : (n % 600) - 30), start: `${String(9 + (n % 8)).padStart(2, "0")}:00`, minutes: 30, reason: "", status: "Programada", invite: false })}`);
      }),
    );

    const { keys } = await api.encryption.createKeys("clave ficticia 1", crypto.randomUUID());
    await database.db.transaction(async (tx) => {
      const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
      await tx.run(api.sql`INSERT INTO access VALUES (1, 'persona@example.com', ${keys.store}, ${hex(keys.recoveryCode)})`);
      await api.backup.saveBackupPassword(tx, keys);
    });

    await timed("Inicio", () => api.dashboard.readDashboard(database, today));
    await timed("patients", () => api.patients.listPatients(database));
    await timed("products", () => api.inventory.listProducts(database));
    await timed("one product", () => api.inventory.readProduct(database, id(3, 1)));
    const listed = (await timed("sales", () => api.sales.listSales(database, today))) as { sales: unknown[]; unreadable: number };
    await timed("one sale", () => api.sales.readSale(database, id(5, 1), today));
    await timed("week of the agenda", () => api.appointments.listAppointments(database, today, day(-6)));
    await timed("new appointment", () => api.appointments.createAppointment(database, { id: crypto.randomUUID(), patientId: id(1, 1), date: day(-40), start: "09:00", minutes: 30 }));
    await timed("expenses", () => api.expenses.listExpenses(database));
    await timed("cash", () => api.closings.listCash(database, today));
    await timed("month closing", () => api.closings.readClosing(database, { from: "2026-12-01", to: "2026-12-31" }, today));
    let file = new Uint8Array();
    await timed("backup file", async () => (file = new Uint8Array(await api.backup.exportFile(database, keys))));
    const raw = await database.exportBytes();
    const deflated = await new Response(new Blob([raw.slice()]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer();
    await timed("merge the same file", () => api.backup.importFile({ database, keys, file }));

    let binary = "";
    for (let i = 0; i < file.length; i += 32_768) binary += String.fromCharCode(...file.subarray(i, i + 32_768));
    return { times, rawMB: +(raw.length / 1e6).toFixed(1), deflatedMB: +(deflated.byteLength / 1e6).toFixed(1), sales: listed.sales.length, unreadable: listed.unreadable, file: btoa(binary) };
  }, { today: TODAY, SIZE, SEED });

  expect([result.sales, result.unreadable]).toEqual([SIZE.sales, 0]);
  const file = Buffer.from(result.file, "base64");
  writeFileSync(SEED ? "tienda-ficticia.gop" : info.outputPath("tienda-ficticia.gop"), file);
  console.log(JSON.stringify({ ...result.times, "file MB": +(file.length / 1e6).toFixed(1), "raw MB": result.rawMB, "deflated MB": result.deflatedMB }));
});
