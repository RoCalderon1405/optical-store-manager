/**
 * Da de alta una óptica y a su primer administrador.
 *   npm run optica:crear -- <slug> "<nombre>" <correo> "<nombre del admin>" [--remoto]
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const remoto = args.includes("--remoto");
const [slug, nombre, correo, admin] = args.filter((a) => !a.startsWith("--"));
if (!slug || !/^[a-z0-9-]{2,40}$/.test(slug) || !nombre || !correo?.includes("@") || !admin) {
  console.error('Uso: npm run optica:crear -- <slug> "<nombre>" <correo> "<nombre del admin>" [--remoto]');
  process.exit(1);
}

const t = (v: string) => `'${v.trim().replaceAll("'", "''")}'`;
const id = crypto.randomUUID(), ahora = Date.now();
const sql = `INSERT INTO optica (id, slug, nombre, creado_en) VALUES (${t(id)}, ${t(slug)}, ${t(nombre)}, ${ahora});
INSERT INTO user (id, name, email, created_at, updated_at, optica_id, rol) VALUES (${t(crypto.randomUUID())}, ${t(admin)}, ${t(correo.toLowerCase())}, ${ahora}, ${ahora}, ${t(id)}, 'admin');
`;
const carpeta = mkdtempSync(path.join(tmpdir(), "optica-"));
try {
  const archivo = path.join(carpeta, "alta.sql");
  writeFileSync(archivo, sql);
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB", remoto ? "--remote" : "--local", "--file", archivo, "--yes", ...(process.env.D1_CARPETA ? ["--persist-to", process.env.D1_CARPETA] : [])], { stdio: "inherit" });
  console.log(`\nLista. ${admin} entra con ${correo} en /entrar?optica=${slug}`);
} finally {
  rmSync(carpeta, { recursive: true, force: true });
}
