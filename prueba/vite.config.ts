/** Compila y sirve solo la página de prueba; la compilación de producción no la incluye. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const aqui = import.meta.dirname;
const salida = path.join(aqui, "..", "dist-prueba");

/** Las cabeceras de producción más el permiso que SQLite WASM necesita. */
function cabeceras() {
  const lineas = readFileSync(path.join(aqui, "..", "public", "_headers"), "utf8").split(/\r?\n/).filter((l) => /^\s+\S+:/.test(l));
  const todas = Object.fromEntries(lineas.map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
  todas["Content-Security-Policy"] += "; script-src 'self' 'wasm-unsafe-eval'";
  return todas;
}

/** Guarda desde la primera visita todos los archivos compilados. */
const sinInternet: Plugin = {
  name: "sin-internet",
  closeBundle() {
    const archivos = (readdirSync(salida, { recursive: true, withFileTypes: true }))
      .filter((a) => a.isFile() && a.name !== "sw.js")
      .map((a) => "/" + path.relative(salida, path.join(a.parentPath, a.name)).replaceAll("\\", "/"))
      .sort();
    const lista = JSON.stringify(archivos.map((a) => (a === "/index.html" ? "/" : a)));
    const hash = createHash("sha256");
    for (const a of archivos) hash.update(a).update(readFileSync(path.join(salida, a)));
    const sw = readFileSync(path.join(aqui, "sw.js"), "utf8");
    writeFileSync(path.join(salida, "sw.js"), `const VERSION = "prueba-${hash.digest("hex").slice(0, 12)}";\nconst ARCHIVOS = ${lista};\n${sw}`);
  },
};

export default defineConfig({
  root: aqui,
  plugins: [sinInternet],
  worker: { format: "es" },
  build: { outDir: salida, emptyOutDir: true },
  preview: { port: 5198, strictPort: true, headers: cabeceras() },
});
