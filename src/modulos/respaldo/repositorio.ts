/** Único lugar del respaldo que consulta la base. */
import { sql } from "drizzle-orm";
import type { Database, Transaction } from "../../core/database/connection";
import { combinar, type Conflicto, type Elecciones, type Estado, mismoEstado } from "./dominio";

/** Campos editables del paciente; cada uno necesita también su trigger en una migración. */
export const CAMPOS = ["name", "phone"] as const;
export const CLAVE_CONTRASENA = "setting/password";

/** Las mismas consultas sirven para la base local y para un archivo de otro dispositivo. */
const CONSULTAS = [
  "SELECT device, number FROM version",
  `SELECT c.key, c.value, coalesce(m.device, ''), coalesce(m.number, 0) FROM (
     ${CAMPOS.map((c) => `SELECT 'patient/' || id || '/${c}' AS key, ${c} AS value FROM patient`).join(" UNION ALL ")}
     UNION ALL SELECT 'setting/' || key, value FROM setting
   ) c LEFT JOIN mark m ON m.key = c.key`,
  "SELECT id, patient_id, cents, date FROM payment",
];

function estadoDe([version, campos, pagos]: unknown[][][]): Estado {
  return {
    vector: Object.fromEntries(version as [string, number][]),
    campos: Object.fromEntries((campos as [string, string, string, number][]).map(([clave, valor, dispositivo, numero]) => [clave, { valor, dispositivo, numero }])),
    pagos: Object.fromEntries((pagos as [string, string, number, string][]).map(([id, pacienteId, centavos, fecha]) => [id, { id, pacienteId, centavos, fecha }])),
  };
}

async function leerDe(tx: Transaction) {
  const filas: unknown[][][] = [];
  for (const c of CONSULTAS) filas.push((await tx.values(sql.raw(c))) as unknown[][]);
  const [[dispositivo]] = (await tx.values(sql`SELECT device FROM local`)) as [[string]];
  return { estado: estadoDe(filas), dispositivo };
}

export const leerLocal = (base: Database) => base.db.transaction(leerDe);
export const leerArchivo = async (base: Database, contenido: Uint8Array) => estadoDe(await base.read(contenido, CONSULTAS));

export async function siguienteSubida(base: Database) {
  const [[dispositivo, subida]] = (await base.db.values(sql`UPDATE local SET uploaded = uploaded + 1 RETURNING device, uploaded`)) as [[string, number]];
  return { dispositivo, subida };
}

export async function guardarContrasena(base: Database, valor: string) {
  await base.db.run(sql`INSERT INTO setting VALUES ('password', ${valor}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
}

const soloDatos = (e: Estado): Estado => ({
  vector: {},
  campos: Object.fromEntries(Object.entries(e.campos).map(([k, c]) => [k, { valor: c.valor, dispositivo: "", numero: 0 }])),
  pagos: e.pagos,
});

/**
 * Combina los remotos con la base en una sola transacción. Lo local se vuelve a leer dentro de ella,
 * así una elección hecha sobre datos que ya cambiaron se devuelve como conflicto.
 */
export function aplicar(base: Database, remotos: Estado[], elecciones: Elecciones): Promise<{ cambio: boolean; conflictos: Conflicto[] }> {
  return base.withCopy(async (tx, copiar) => {
    const { estado: antes, dispositivo } = await leerDe(tx);
    const r = combinar([antes, ...remotos], dispositivo, elecciones);
    if ("conflictos" in r) return { cambio: false, conflictos: r.conflictos };
    const despues = r.estado;
    if (mismoEstado(antes, despues)) return { cambio: false, conflictos: [] };
    // Solo si cambian datos: si no, se perdería la copia anterior a la última combinación real.
    const cambio = !mismoEstado(soloDatos(antes), soloDatos(despues));
    if (cambio) await copiar();

    await tx.run(sql`UPDATE local SET merging = 1`);
    const cambiados = Object.entries(despues.campos).filter(([k, c]) => {
      const a = antes.campos[k];
      return !a || a.valor !== c.valor || a.dispositivo !== c.dispositivo || a.numero !== c.numero;
    });
    const pacientes = new Set(cambiados.filter(([k]) => k.startsWith("patient/")).map(([k]) => k.split("/")[1]!));
    for (const id of pacientes) {
      const [nombre, telefono] = CAMPOS.map((c) => despues.campos[`patient/${id}/${c}`]!.valor);
      await tx.run(sql`INSERT INTO patient (id, name, phone) VALUES (${id}, ${nombre}, ${telefono})
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, phone = excluded.phone`);
    }
    for (const [clave, c] of cambiados) {
      if (clave.startsWith("setting/"))
        await tx.run(sql`INSERT INTO setting VALUES (${clave.slice(8)}, ${c.valor}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
      await tx.run(sql`INSERT INTO mark VALUES (${clave}, ${c.dispositivo}, ${c.numero})
        ON CONFLICT (key) DO UPDATE SET device = excluded.device, number = excluded.number`);
    }
    for (const p of Object.values(despues.pagos))
      if (!antes.pagos[p.id]) await tx.run(sql`INSERT INTO payment VALUES (${p.id}, ${p.pacienteId}, ${p.centavos}, ${p.fecha})`);
    for (const [d, n] of Object.entries(despues.vector))
      await tx.run(sql`INSERT INTO version VALUES (${d}, ${n}) ON CONFLICT (device) DO UPDATE SET number = excluded.number`);
    await tx.run(sql`UPDATE local SET merging = 0`);
    return { cambio, conflictos: [] };
  });
}
