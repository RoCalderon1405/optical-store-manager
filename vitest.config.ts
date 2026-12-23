import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: "./src/server/index.ts",
      miniflare: {
        compatibilityDate: "2026-08-22",
        compatibilityFlags: ["nodejs_compat"],
        d1Databases: ["DB"],
        bindings: {
          ENTORNO: "local",
          URL_GESTOR: "http://gestor.test",
          URL_REGISTRO: "http://registro.test",
          CORREO_REMITENTE: "avisos@example.com",
          BETTER_AUTH_SECRET: "secreto-solo-para-pruebas-0123456789abcdef",
          MIGRACIONES: await readD1Migrations(path.join(import.meta.dirname, "migrations")),
        },
      },
    })),
  ],
  test: { include: ["test/**/*.test.ts"], setupFiles: ["./test/preparar.ts"] },
});
