/** Servidor de pruebas con su propia base vacía y dos ópticas ficticias. No toca la base local de desarrollo. */
import { execFileSync, spawn } from "node:child_process";
import { createWriteStream, rmSync } from "node:fs";

const CARPETA = ".wrangler/e2e";
const URL = "http://localhost:5199";
const wrangler = "node_modules/wrangler/bin/wrangler.js";
rmSync(CARPETA, { recursive: true, force: true });
const correr = (...args: string[]) => execFileSync(process.execPath, args, { stdio: "inherit", env: { ...process.env, D1_CARPETA: CARPETA, CI: "1" } });

correr("node_modules/vite/bin/vite.js", "build", "--logLevel", "warn");
correr(wrangler, "d1", "migrations", "apply", "DB", "--local", "--persist-to", CARPETA);
for (const p of ["escritorio", "celular"])
  correr("node_modules/tsx/dist/cli.mjs", "scripts/crear-optica.ts", p, `Óptica ${p}`, `${p}@example.com`, "Admin De Prueba");

// Los códigos de acceso y enlaces se leen de este registro.
const registro = createWriteStream(`${CARPETA}/servidor.log`);
const p = spawn(process.execPath, [wrangler, "dev", "--port", "5199", "--persist-to", CARPETA, "--var", `URL_GESTOR:${URL}`, "--var", `URL_REGISTRO:${URL}`, "--var", "ENTORNO:local"]);
p.stdout.pipe(registro);
p.stderr.pipe(process.stderr);
p.on("exit", (c) => process.exit(c ?? 0));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => p.kill());
