import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Writes /sw.js with the list of what the app needs without internet. */
function offline(): Plugin {
  let outDir = "";
  return {
    name: "offline",
    apply: "build",
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir); },
    closeBundle() {
      const skip = new Set(["_headers", "sw.js", "registro.html", "google.html"]);
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => path.relative(outDir, path.join(f.parentPath, f.name)).replaceAll("\\", "/"))
        .filter((f) => !skip.has(f))
        .sort()
        .map((f) => [f === "index.html" ? "/" : `/${f}`, createHash("sha256").update(readFileSync(path.join(outDir, f))).digest("base64")]);
      const sw = readFileSync(path.join(import.meta.dirname, "src/app/sw.js"), "utf8");
      const list = JSON.stringify(files);
      const version = createHash("sha256").update(list).update(sw).digest("hex").slice(0, 12);
      writeFileSync(path.join(outDir, "sw.js"), `const VERSION = "gestor-app-${version}";\nconst FILES = ${list};\n${sw}`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), offline()],
  // The database worker is an ES module.
  worker: { format: "es" },
  // Three pages: the app, the public registration one and the return from Google; neither of the last two loads the database.
  build: { rolldownOptions: { input: ["index.html", "registro.html", "google.html"] } },
});
