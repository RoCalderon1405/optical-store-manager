/** Builds and serves only the test page; the production build does not include it. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const here = import.meta.dirname;
const outDir = path.join(here, "..", "dist-browser-tests");

/** The production headers plus the permission SQLite WASM needs. */
function headers() {
  const lines = readFileSync(path.join(here, "..", "public", "_headers"), "utf8").split(/\r?\n/).filter((l) => /^\s+\S+:/.test(l));
  const all = Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
  all["Content-Security-Policy"] += "; script-src 'self' 'wasm-unsafe-eval'";
  return all;
}

/** Saves all the built files from the first visit on. */
const offline: Plugin = {
  name: "offline",
  closeBundle() {
    const files = (readdirSync(outDir, { recursive: true, withFileTypes: true }))
      .filter((a) => a.isFile() && a.name !== "sw.js")
      .map((a) => "/" + path.relative(outDir, path.join(a.parentPath, a.name)).replaceAll("\\", "/"))
      .sort();
    const list = JSON.stringify(files.map((a) => (a === "/index.html" ? "/" : a)));
    const hash = createHash("sha256");
    for (const a of files) hash.update(a).update(readFileSync(path.join(outDir, a)));
    const sw = readFileSync(path.join(here, "sw.js"), "utf8");
    writeFileSync(path.join(outDir, "sw.js"), `const VERSION = "browser-tests-${hash.digest("hex").slice(0, 12)}";\nconst FILES = ${list};\n${sw}`);
  },
};

export default defineConfig({
  root: here,
  plugins: [offline],
  worker: { format: "es" },
  build: { outDir, emptyOutDir: true },
  preview: { port: 5198, strictPort: true, headers: headers() },
});
