import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll } from "vitest";

beforeAll(async () => {
  const e = env as unknown as { DB: D1Database; MIGRACIONES: D1Migration[] };
  await applyD1Migrations(e.DB, e.MIGRACIONES);
});
