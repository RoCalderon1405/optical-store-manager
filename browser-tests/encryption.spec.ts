/** The encrypted backup in real Edge: WebCrypto and the real database. Fictional data only. */
import { expect, type Page } from "@playwright/test";
import type { Keys, Secret } from "../src/core/encryption/encryption";
import { openDb, withDatabase, readState, fingerprint, seed, test } from "./helpers";

const STORE = "11111111-2222-4333-8444-555555555555";
const OTHER_STORE = "99999999-2222-4333-8444-555555555555";
const PASSWORD = "contraseña ficticia árbol";
const NAME = "Persona Ficticia Cifrada";

declare global {
  interface Window {
    keys: Keys;
  }
}

async function device(context: Parameters<typeof withDatabase>[0], patientName?: string) {
  const page = await withDatabase(context);
  expect(await openDb(page)).toBe("opened");
  if (patientName) await seed(page, patientName);
  return page;
}

/** Creates the keys in the page and returns the recovery code. */
const create = (p: Page, password = PASSWORD, store = STORE) =>
  p.evaluate(
    async ([password, store]) => {
      const r = await window.testApi.encryption.createKeys(password!, store!);
      window.keys = r.keys;
      return r.recoveryCode;
    },
    [password, store],
  );

/** Files travel between pages as arrays of numbers. */
const backUp = (p: Page) =>
  p.evaluate(async () => Array.from(await window.testApi.encryption.encrypt(window.keys, await window.database.exportBytes())));

/** What the app will do: open the file and only then replace. Returns "restored" or the error code. */
const restore = (p: Page, file: number[], secret: Secret, store?: string) =>
  p.evaluate(
    async ({ file, secret, store }) => {
      try {
        const r = await window.testApi.encryption.openBackup(new Uint8Array(file), secret, store);
        await window.database.replace(r.content);
        window.keys = r.keys;
        return "restored";
      } catch (e) {
        return (e as { code?: string }).code ?? String(e);
      }
    },
    { file, secret, store },
  );

const altered = (file: number[], position: number) => file.map((b, i) => (i === position ? b ^ 1 : b));

test("one device's backup is restored on another with the password and with the code", async ({ launch }) => {
  const source = await device(await launch("phone"), NAME);
  const code = await create(source);
  expect(code).toMatch(/^([2-9A-HJ-NP-Z]{4}-){6}[2-9A-HJ-NP-Z]{4}$/);
  const file = await backUp(source);
  const expected = await readState(source);
  expect(expected.payments).toEqual(["15050|2026-12-23"]);

  const secrets: [string, Secret][] = [
    ["with-password", { password: PASSWORD }],
    ["with-code", { recoveryCode: code }],
  ];
  for (const [name, secret] of secrets) {
    const target = await device(await launch(name));
    expect((await readState(target)).patients).toEqual([]);
    expect(await restore(target, file, secret, STORE)).toBe("restored");
    expect(await readState(target)).toEqual(expected);
    // The new device ends up with keys that back up and keep both accesses, without being readable.
    const fresh = await backUp(target);
    expect(await restore(target, fresh, { password: PASSWORD })).toBe("restored");
    expect(await restore(target, fresh, { recoveryCode: code })).toBe("restored");
    expect(await target.evaluate(() => window.keys.data.extractable)).toBe(false);
  }
  expect(await source.evaluate(() => window.keys.data.extractable)).toBe(false);
});

test("a wrong secret or a damaged, foreign, newer or other-store file changes nothing", async ({ launch }) => {
  // Dozens of key derivations, slow on purpose (600,000 iterations): more than test.slow() allows on a CI runner.
  test.setTimeout(180_000);
  const source = await device(await launch("source"), NAME);
  const code = await create(source);
  const file = await backUp(source);
  await create(source, PASSWORD, OTHER_STORE);
  const fromOther = await backUp(source);

  const target = await device(await launch("target"), "Se Queda Ficticia");
  const before = await fingerprint(target);
  const good: Secret = { password: PASSWORD };
  const withCode: Secret = { recoveryCode: code };
  const probe = (a: number[], s: Secret = good, store?: string) => restore(target, a, s, store);

  expect(await probe(file, { password: "otra contraseña" })).toBe("secret");
  expect(await probe(file, { recoveryCode: "2222-2222-2222-2222-2222-2222-2222" })).toBe("secret");
  expect(await probe(fromOther, good, STORE)).toBe("other-store");

  // [zone, position, with password, with code]
  const zones: [string, number, string, string][] = [
    ["magic", 0, "invalid-file", "invalid-file"],
    ["version, high byte", 8, "newer-version", "newer-version"],
    ["version, low byte", 9, "newer-version", "newer-version"],
    ["store", 10, "secret", "secret"],
    ["password: huge iterations", 26, "invalid-file", "invalid-file"],
    ["password: iterations +1", 29, "secret", "invalid-file"],
    ["password: salt", 30, "secret", "invalid-file"],
    ["password: IV", 46, "secret", "invalid-file"],
    ["password: encrypted key", 58, "secret", "invalid-file"],
    ["code: huge iterations", 106, "invalid-file", "invalid-file"],
    ["code: iterations +1", 109, "invalid-file", "secret"],
    ["code: salt", 110, "invalid-file", "secret"],
    ["code: IV", 126, "invalid-file", "secret"],
    ["code: encrypted key", 138, "invalid-file", "secret"],
    ["content IV", 186, "invalid-file", "invalid-file"],
    ["content", 198, "invalid-file", "invalid-file"],
    ["tag", file.length - 1, "invalid-file", "invalid-file"],
  ];
  const obtained: typeof zones = [];
  for (const [zone, position] of zones) {
    const bad = altered(file, position);
    obtained.push([zone, position, await probe(bad), await probe(bad, withCode)]);
  }
  expect(obtained).toEqual(zones);
  expect(await probe(altered(file, 10), good, STORE)).toBe("other-store");
  // Version 1, without compression, was never released.
  expect(await probe(file.map((b, i) => (i === 9 ? 1 : b)))).toBe("invalid-file");

  for (const length of [0, 1, 8, 9, 10, 26, 100, 197, 213, 214, file.length - 1])
    expect([length, await probe(file.slice(0, length))]).toEqual([length, "invalid-file"]);
  const foreign = Array.from(new TextEncoder().encode("SQLite format 3 ".repeat(40)));
  expect(await probe(foreign)).toBe("invalid-file");

  expect(await fingerprint(target)).toBe(before);
  // Control: the same file, unaltered, is restored.
  expect(await probe(file, good, STORE)).toBe("restored");
});

test("authentic content that cannot be decompressed changes nothing", async ({ launch }) => {
  const page = await device(await launch(), "Se Queda Ficticia");
  await create(page);
  const file = await backUp(page);
  // Encrypted with the right keys, so only decompression can refuse it.
  const forged = await page.evaluate(async (file) => {
    const content = await window.database.exportBytes();
    const deflated = new Uint8Array(await new Response(new Blob([content.slice()]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    const build = async (plain: Uint8Array<ArrayBuffer>) => {
      const header = new Uint8Array(file.slice(0, 198));
      header.set(crypto.getRandomValues(new Uint8Array(12)), 186);
      const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: header.slice(186), additionalData: header }, window.keys.data, plain);
      return [...header, ...new Uint8Array(encrypted)];
    };
    return { garbage: await build(new Uint8Array(100).fill(0xff)), cut: await build(deflated.slice(0, deflated.length >> 1)), whole: await build(deflated) };
  }, file);
  const before = await fingerprint(page);
  expect(await restore(page, forged.garbage, { password: PASSWORD })).toBe("invalid-file");
  expect(await restore(page, forged.cut, { password: PASSWORD })).toBe("invalid-file");
  expect(await fingerprint(page)).toBe(before);
  // Control: built the same way, whole, it opens.
  expect(await restore(page, forged.whole, { password: PASSWORD })).toBe("restored");
});

test("the backup is smaller than the database and gives it back byte by byte", async ({ launch }) => {
  const page = await device(await launch(), NAME);
  await create(page);
  const result = await page.evaluate(async () => {
    const { encrypt, decrypt } = window.testApi.encryption;
    const content = await window.database.exportBytes();
    const file = await encrypt(window.keys, content);
    return { database: content.length, file: file.length, same: (await decrypt(window.keys, file)).join() === content.join() };
  });
  expect(result.same).toBe(true);
  expect(result.file).toBeLessThan(result.database / 2);
});

test("with the keys open, decrypting rejects another store, other keys and the messages do not repeat secrets", async ({ launch }) => {
  const page = await device(await launch());
  const result = await page.evaluate(
    async ([password, store, other]) => {
      const { createKeys, encrypt, decrypt, openBackup } = window.testApi.encryption;
      const content = new TextEncoder().encode("contenido ficticio");
      const [a, b, c] = await Promise.all([createKeys(password!, store!), createKeys(password!, other!), createKeys(password!, store!)]);
      const file = await encrypt(a.keys, content);
      const error = (p: Promise<unknown>) => p.then(() => "opened", (e: { code: string; message: string }) => `${e.code}: ${e.message}`);
      return {
        own: new TextDecoder().decode(await decrypt(a.keys, file)),
        errors: [
          await error(decrypt(b.keys, file)),
          await error(decrypt(c.keys, file)),
          await error(openBackup(file, { password: "secreto-equivocado" })),
          await error(openBackup(file, { recoveryCode: "codigo-equivocado" })),
        ],
        distinctCodes: new Set([a, b, c].map((x) => x.recoveryCode)).size,
      };
    },
    [PASSWORD, STORE, OTHER_STORE],
  );
  expect(result.own).toBe("contenido ficticio");
  expect(result.errors.map((e) => e.split(":")[0])).toEqual(["other-store", "invalid-file", "secret", "secret"]);
  expect(result.errors.join()).not.toMatch(/equivocado|EQUIVOCADO/);
  expect(result.distinctCodes).toBe(3);
});

test("the file carries no data in the clear and each encryption is different", async ({ launch }) => {
  const page = await device(await launch(), NAME);
  await page.evaluate(async () => {
    await window.database.db.update(window.testApi.patient).set({ phone: "449 123 9876" });
  });
  const code = await create(page);
  const clear = Buffer.from(await page.evaluate(async () => Array.from(await window.database.exportBytes())));
  const one = Buffer.from(await backUp(page));
  const two = Buffer.from(await backUp(page));

  for (const datum of [NAME, "449 123 9876", "SQLite format 3"]) {
    expect(clear.includes(datum), `the unencrypted database contains ${datum}`).toBe(true);
    expect(one.includes(datum), `the backup does not contain ${datum}`).toBe(false);
  }
  for (const secret of [PASSWORD, code, code.replaceAll("-", "")]) expect(one.includes(secret)).toBe(false);

  // 600 000 iterations and its own salt in each envelope.
  expect([one.readUInt32BE(26), one.readUInt32BE(106)]).toEqual([600_000, 600_000]);
  expect(one.subarray(30, 46)).not.toEqual(one.subarray(110, 126));

  expect(one.subarray(186, 198)).not.toEqual(two.subarray(186, 198));
  expect(one.subarray(198)).not.toEqual(two.subarray(198));
});

test("accents in NFC or NFD and the code in lowercase and without hyphens open the same", async ({ launch }) => {
  const page = await device(await launch(), NAME);
  expect(PASSWORD.normalize("NFD")).not.toBe(PASSWORD.normalize("NFC"));
  for (const [onCreate, onOpen] of [["NFD", "NFC"], ["NFC", "NFD"]] as const) {
    const code = await create(page, PASSWORD.normalize(onCreate));
    const file = await backUp(page);
    expect(await restore(page, file, { password: PASSWORD.normalize(onOpen) })).toBe("restored");
    expect(await restore(page, file, { recoveryCode: code.toLowerCase().replaceAll("-", "") })).toBe("restored");
    expect(await restore(page, file, { recoveryCode: ` ${code.toLowerCase().replaceAll("-", " ")} ` })).toBe("restored");
  }
});

test("changing the password rewraps the same key and earlier backups still open", async ({ launch }) => {
  const page = await device(await launch(), NAME);
  const code = await create(page);
  const old = await backUp(page);
  const NEW_PASSWORD = "nueva contraseña ficticia";

  const change = await page.evaluate(
    async ([password, next, code]) => {
      const { changePassword } = window.testApi.encryption;
      const before = window.keys;
      const error = await changePassword(before, { password: "no es" }, next!).then(() => "changed", (e: { code: string }) => e.code);
      // With the current one, and with the code for whoever forgot it.
      const withCode = await changePassword(before, { recoveryCode: code! }, next!);
      window.keys = await changePassword(before, { password: password! }, next!);
      return { error, extractables: [window.keys.data.extractable, withCode.data.extractable] };
    },
    [PASSWORD, NEW_PASSWORD, code],
  );
  expect(change).toEqual({ error: "secret", extractables: [false, false] });
  const fresh = await backUp(page);

  expect(await restore(page, fresh, { password: PASSWORD })).toBe("secret");
  expect(await restore(page, fresh, { password: NEW_PASSWORD })).toBe("restored");
  expect(await restore(page, fresh, { recoveryCode: code })).toBe("restored");
  expect(await restore(page, old, { password: NEW_PASSWORD })).toBe("secret");
  expect(await restore(page, old, { password: PASSWORD })).toBe("restored");
  expect(await restore(page, old, { recoveryCode: code })).toBe("restored");
  // The data key did not change: the new keys open the earlier backup.
  const length = await page.evaluate(async (old) => (await window.testApi.encryption.decrypt(window.keys, new Uint8Array(old))).length, old);
  expect(length).toBeGreaterThan(0);
});

test("times with a database of about 20 MB (informative)", async ({ launch }, info) => {
  test.slow();
  const page = await device(await launch());
  const t = await page.evaluate(
    async ([password, store]) => {
      const { patient } = window.testApi;
      const { createKeys, encrypt, decrypt, openBackup } = window.testApi.encryption;
      await window.database.db.transaction(async (tx) => {
        for (let i = 0; i < 100; i++) await tx.insert(patient).values({ id: crypto.randomUUID(), name: "x".repeat(200_000), phone: "" });
      });
      const measure = async <T>(work: () => Promise<T>) => {
        const start = performance.now();
        const value = await work();
        return { value, ms: Math.round(performance.now() - start) };
      };
      const created = await measure(() => createKeys(password!, store!));
      const exported = await measure(() => window.database.exportBytes());
      const encrypted = await measure(() => encrypt(created.value.keys, exported.value));
      const decrypted = await measure(() => decrypt(created.value.keys, encrypted.value));
      // A password failure costs exactly one derivation.
      const derived = await measure(() => openBackup(encrypted.value, { password: "no es" }).catch(() => null));
      return {
        MiB: +(exported.value.length / 1024 / 1024).toFixed(1),
        deriveMs: derived.ms,
        createKeysMs: created.ms,
        exportMs: exported.ms,
        encryptMs: encrypted.ms,
        decryptMs: decrypted.ms,
        equal: decrypted.value.length === exported.value.length,
      };
    },
    [PASSWORD, STORE],
  );
  expect(t.equal).toBe(true);
  expect(t.MiB).toBeGreaterThan(19);
  console.log(`[${info.project.name}] ${JSON.stringify(t)}`);
  await info.attach("timings", { body: JSON.stringify(t), contentType: "application/json" });
});
