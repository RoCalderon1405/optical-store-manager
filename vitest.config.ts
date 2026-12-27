import { defineConfig } from "vitest/config";

// Without `include`, Vitest would also pick up the Playwright specs.
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
