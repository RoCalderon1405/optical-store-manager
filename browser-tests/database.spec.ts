/** The local database against the real page in Edge, with a profile on disk. Fictional data only. */
import type { Server } from "node:http";
import path from "node:path";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { preview } from "vite";
import { openDb, closeDb, withDatabase, breakableDisk, readState, fingerprint, breakDisk, seed, test, visit } from "./helpers";

const list = (p: Page) => p.locator("#list");

async function addPatient(p: Page, name: string) {
  await p.getByLabel("Nombre").fill(name);
  await p.getByLabel("Teléfono").fill("449 000 0000");
  await p.getByRole("button", { name: "Agregar paciente" }).click();
  await expect(list(p)).toContainText(name);
}
async function addPayment(p: Page, name: string, amount: string) {
  await p.getByLabel("De quién").selectOption({ label: name });
  await p.getByLabel("Importe en pesos").fill(amount);
  await p.getByRole("button", { name: "Agregar pago" }).click();
}

test("the data is still there after closing the browser completely", async ({ launch }, info) => {
  let context = await launch();
  let page = await context.newPage();
  const response = await page.goto("/");
  expect(response!.headers()["content-security-policy"]).toContain("script-src 'self' 'wasm-unsafe-eval'");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await expect(page.locator("#status")).toContainText("Almacenamiento protegido:");
  await addPatient(page, "Persona Ficticia");
  await addPayment(page, "Persona Ficticia", "150.50");
  await expect(page.locator("#total")).toHaveText("$150.50");
  await info.attach("status", { body: (await page.locator("#status").textContent())!, contentType: "text/plain" });
  console.log(`[${info.project.name}] ${await page.locator("#status").textContent()}`);
  await page.screenshot({ path: `test-results/browser-tests/screenshots/${info.project.name}-list.png`, fullPage: true });
  await context.close();

  context = await launch();
  page = await visit(context);
  await expect(list(page)).toContainText("Persona Ficticia · 449 000 0000 · $150.50");
  await expect(page.locator("#total")).toHaveText("$150.50");
  expect(errors).toEqual([]);
});

test("opens, queries and saves without internet and without a server", async ({ launch }) => {
  // Own server that is shut down: that leaves no doubt that nothing comes from the network.
  const server = await preview({ configFile: path.join(import.meta.dirname, "vite.config.ts"), preview: { port: 0 }, logLevel: "warn" });
  const url = server.resolvedUrls!.local[0]!;
  let context = await launch("one", { offline: true });
  let page = await visit(context, url);
  await expect(page.locator("#offline")).toHaveText("Lista para abrir sin internet.");
  await addPatient(page, "Antes Ficticio");
  await context.close();
  (server.httpServer as Server).closeAllConnections();
  await server.close();

  context = await launch("one", { offline: true });
  await context.setOffline(true);
  page = await visit(context, url);
  await expect(list(page)).toContainText("Antes Ficticio");
  await addPatient(page, "Después Ficticio");
  await page.reload();
  await expect(list(page)).toContainText("Después Ficticio");
});

test("a failing transaction leaves nothing and two at once do not mix", async ({ launch }) => {
  const page = await withDatabase(await launch());
  expect(await openDb(page)).toBe("opened");
  const result = await page.evaluate(async () => {
    const { patient } = window.testApi;
    const { db } = window.database;
    const person = (name: string) => ({ id: crypto.randomUUID(), name, phone: "" });
    const pause = () => new Promise((r) => setTimeout(r, 100));
    let late: (() => Promise<unknown>) | undefined;

    const failing = db.transaction(async (tx) => {
      late = async () => await tx.insert(patient).values(person("Tardía"));
      await tx.insert(patient).values(person("Deshecha"));
      await pause();
      throw new Error("halfway");
    });
    const loose = db.insert(patient).values(person("Suelta")).then(() => "saved");
    const other = db.transaction(async (tx) => {
      await tx.insert(patient).values(person("Otra 1"));
      await pause();
      await tx.insert(patient).values(person("Otra 2"));
      return "saved";
    });
    const bad = db.transaction(async (tx) => {
      await tx.insert(patient).values(person("También deshecha"));
      await tx.insert(patient).values(person("  ")); // the database rejects it
    });
    const end = await Promise.allSettled([failing, loose, other, bad]);
    const after = await late!().then(() => "slipped in", () => "rejected");
    return {
      end: end.map((f) => f.status),
      after,
      names: (await db.select().from(patient).orderBy(patient.name)).map((p) => p.name),
    };
  });
  expect(result).toEqual({
    end: ["rejected", "fulfilled", "fulfilled", "rejected"],
    after: "rejected",
    names: ["Otra 1", "Otra 2", "Suelta"],
  });
});

test("closing the app in the middle of a transaction leaves nothing", async ({ launch }) => {
  let context = await launch();
  let page = await withDatabase(context);
  await openDb(page);
  await seed(page);
  await page.evaluate(async () => {
    const { patient } = window.testApi;
    await new Promise<void>((written) => {
      void window.database.db.transaction(async (tx) => {
        // Enough volume for SQLite to have already written to the file before the cut.
        for (let i = 0; i < 40; i++) await tx.insert(patient).values({ id: crypto.randomUUID(), name: "x".repeat(200_000), phone: "" });
        written();
        await new Promise(() => {});
      });
    });
  });
  await context.close();

  context = await launch();
  page = await withDatabase(context);
  expect(await openDb(page)).toBe("opened");
  expect((await readState(page)).patients).toEqual(["Persona Ficticia"]);
});

test("migrating keeps the data and saves a recoverable copy", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  await seed(page);
  await closeDb(page);

  expect(await openDb(page, ["ALTER TABLE patient ADD COLUMN nickname TEXT"])).toBe("opened");
  const migrated = await readState(page);
  const originals = await page.evaluate(() => window.testApi.MIGRATIONS.length);
  const latest = String(originals + 1);
  expect(migrated).toMatchObject({ version: latest, patients: ["Persona Ficticia"], payments: ["15050|2026-12-23"] });
  expect(migrated.columns).toContain("nickname");

  // The copy is the version 1 database and can be loaded again.
  const copies = await page.evaluate(async () => {
    const names = await window.database.copies();
    const bytes = await window.database.exportCopy(names[0]!);
    const version = new DataView(new Uint8Array(bytes).buffer).getUint32(60);
    await window.database.replace(bytes);
    return { total: names.length, version };
  });
  expect(copies).toEqual({ total: 1, version: originals });
  expect(await readState(page)).toMatchObject({ version: latest, patients: ["Persona Ficticia"] });
});

test("a failing migration leaves everything the same", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  await seed(page);
  const before = await readState(page);
  const bytes = await fingerprint(page);
  await closeDb(page);

  const broken = ["ALTER TABLE patient ADD COLUMN nickname TEXT", "UPDATE patient SET name = 'Cambiada'; INSERT INTO no_existe VALUES (1)"];
  expect(await openDb(page, broken)).toBe("migration");
  expect(await openDb(page, broken)).toBe("migration"); // repeating does no harm either
  expect(await openDb(page)).toBe("opened");
  expect(await readState(page)).toEqual(before);
  expect(await fingerprint(page)).toBe(bytes);
});

test("a database from a newer version is rejected without touching it", async ({ launch }) => {
  const page = await withDatabase(await launch());
  const newer = ["ALTER TABLE patient ADD COLUMN nickname TEXT"];
  await openDb(page, newer);
  await seed(page);
  const bytes = await fingerprint(page);
  await closeDb(page);

  expect(await openDb(page)).toBe("newer-version");
  expect(await openDb(page, newer)).toBe("opened");
  expect(await fingerprint(page)).toBe(bytes);
});

test("replacing with a bad file changes nothing; with a good one it works", async ({ launch }) => {
  const context = await launch();
  const page = await withDatabase(context);
  await openDb(page);
  await seed(page, "Respaldada");
  await page.evaluate(async () => {
    Object.assign(window, { good: await window.database.exportBytes() });
  });
  await seed(page, "Posterior");
  const bytes = await fingerprint(page);

  const rejections = await page.evaluate(async () => {
    const good = new Uint8Array((window as unknown as { good: Uint8Array }).good);
    const damaged = good.slice();
    damaged.fill(0x5a, 4096, 4096 * 3); // correct header, junk pages
    const foreign = good.slice();
    foreign.fill(0, 68, 72); // without the manager's mark
    const newer = good.slice();
    newer[63] = 99; // user_version
    const cases = [new TextEncoder().encode("esto no es una base"), good.slice(0, 1000), good.slice(0, good.length - 4096), damaged, foreign, newer];
    const codes: string[] = [];
    for (const item of cases) codes.push(await window.database.replace(item).then(() => "replaced", (e: { code: string }) => e.code));
    return codes;
  });
  expect(rejections).toEqual([...Array(5).fill("invalid-file"), "newer-version"]);
  expect(await fingerprint(page)).toBe(bytes);

  await page.evaluate(() => window.database.replace((window as unknown as { good: Uint8Array }).good));
  expect((await readState(page)).patients).toEqual(["Respaldada"]);
  // The previous copy allows undoing.
  const copies = await page.evaluate(() => window.database.copies());
  expect(copies).toHaveLength(1);
  await page.close();

  const other = await withDatabase(context);
  await openDb(other);
  expect((await readState(other)).patients).toEqual(["Respaldada"]);
  await other.evaluate(async (name) => window.database.replace(await window.database.exportCopy(name)), copies[0]!);
  expect((await readState(other)).patients).toEqual(["Posterior", "Respaldada"]);
});

test("payments are neither edited nor deleted and references are respected", async ({ launch }) => {
  const page = await withDatabase(await launch());
  await openDb(page);
  await seed(page);
  const before = await readState(page);
  const attempts = await page.evaluate(async () => {
    const { payment, patient, sql } = window.testApi;
    const { db } = window.database;
    const [row] = await db.select().from(payment);
    const attempt = async (action: () => PromiseLike<unknown>) => {
      try {
        await action();
        return "allowed";
      } catch (e) {
        return String((e as { cause?: Error }).cause?.message ?? (e as Error).message).replace(/^SQLITE_\w+: sqlite3 result code \d+: /, "");
      }
    };
    return [
      await attempt(() => db.update(payment).set({ cents: 1 })),
      await attempt(() => db.delete(payment)),
      await attempt(() => db.run(sql`INSERT OR REPLACE INTO payment (id, patient_id, cents, date) VALUES (${row!.id}, ${row!.patientId}, 1, '2026-12-23')`)),
      await attempt(() => db.delete(patient)),
      await attempt(() => db.insert(payment).values({ ...row!, id: "otro", patientId: "no-existe" })),
      await attempt(() => db.insert(payment).values({ ...row!, id: "otro", cents: 10.5 })),
    ];
  });
  expect(attempts).toEqual([
    expect.stringContaining("Los pagos no se editan"),
    expect.stringContaining("Los pagos no se borran"),
    expect.stringContaining("Los pagos no se borran"),
    expect.stringContaining("FOREIGN KEY"),
    expect.stringContaining("FOREIGN KEY"),
    expect.stringContaining("cannot store REAL"),
  ]);
  expect(await readState(page)).toEqual(before);
});

test("the second tab gets the notice and the data stays fine", async ({ launch }, info) => {
  const context = await launch();
  const first = await visit(context);
  await addPatient(first, "Primera Ficticia");

  const second = await visit(context);
  await expect(second.getByRole("alert")).toContainText("La app ya está abierta en otra pestaña");
  await expect(second.locator("#content")).toBeHidden();
  await second.screenshot({ path: `test-results/browser-tests/screenshots/${info.project.name}-second-tab.png`, fullPage: true });
  await second.getByRole("button", { name: "Reintentar" }).click();
  await expect(second.getByRole("alert")).toContainText("otra pestaña");
  await addPatient(first, "Sigue Ficticia");

  await first.close();
  await second.getByRole("button", { name: "Reintentar" }).click();
  await expect(list(second)).toContainText("Primera Ficticia");
  await expect(list(second)).toContainText("Sigue Ficticia");
});

/** Serves the worker without it being able to take the database files, as in a passing failure. */
const withoutFiles = (c: BrowserContext) =>
  c.route(/\/worker-[^/]*\.js$/, async (route) => {
    const response = await route.fetch();
    // Only the database files fail: the library manages to start and has to abort halfway.
    const sabotage = `const realOpen = FileSystemFileHandle.prototype.createSyncAccessHandle;
      FileSystemFileHandle.prototype.createSyncAccessHandle = function () {
        return this.name.startsWith(".opfs") ? realOpen.call(this) : Promise.reject(new DOMException("broken", "InvalidStateError"));
      };`;
    // WebKit would keep the broken one cached after the route is gone.
    await route.fulfill({ response, headers: { ...response.headers(), "cache-control": "no-store" }, body: sabotage + "\n" + (await response.text()) });
  });

test("without permanent storage it warns, does not use memory and does not delete what was there", async ({ launch }) => {
  const context = await launch();
  await context.addInitScript(() => Object.defineProperty(navigator, "serviceWorker", { value: undefined }));
  const page = await visit(context);
  await addPatient(page, "Persona Ficticia");

  await withoutFiles(context);
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("no puede guardar datos de forma permanente");
  await expect(page.locator("#content")).toBeHidden();

  await context.unrouteAll();
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(list(page)).toContainText("Persona Ficticia");
});

test("an error that is not ours is told apart: its message is technical", async ({ launch }) => {
  const page = await withDatabase(await launch());
  expect(await openDb(page)).toBe("opened");
  const code = await page.evaluate(() => window.database.exportCopy("/no-such-copy").then(() => "exported", (e: { code: string }) => e.code));
  expect(code).toBe("unexpected");
});

test("a disk failure in the middle of replacing leaves the previous database", async ({ launch }) => {
  const context = await launch();
  await breakableDisk(context);
  let page = await withDatabase(context);
  await openDb(page);
  await seed(page, "E".repeat(30_000));
  await page.evaluate(async () => {
    Object.assign(window, { incoming: await window.database.exportBytes() });
    await window.database.db.update(window.testApi.patient).set({ name: "A".repeat(30_000) });
  });
  const before = await readState(page);
  // It writes to the database twice more and then the disk stops responding.
  await breakDisk(page, "/database.sqlite3", 2);
  const result = await page.evaluate(async () => {
    return window.database.replace((window as unknown as { incoming: Uint8Array }).incoming).then(
      () => "replaced",
      () => "failed",
    );
  });
  expect(result).toBe("failed");
  await page.close();

  await context.unrouteAll();
  page = await withDatabase(context);
  expect(await openDb(page)).toBe("opened");
  expect(await readState(page)).toEqual(before);
});
