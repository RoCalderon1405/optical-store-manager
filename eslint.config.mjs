import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  ...tseslint.configs.recommended,
  { rules: { "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true, varsIgnorePattern: "^_" }] } },
  { files: ["src/app/**/*.tsx"], ...reactHooks.configs.flat.recommended },
  {
    // Routes only touch data through por-optica.ts, which filters by store.
    files: ["src/server/rutas/**/*.ts"],
    ignores: ["src/server/rutas/publico.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: ["drizzle-orm/d1", "**/db/conexion"] }] },
  },
  globalIgnores(["dist", "dist-browser-tests", ".wrangler", "worker-configuration.d.ts", "test-results", "playwright-report"]),
]);
