/** Único lugar del respaldo que consulta la base. */
import { sql } from "drizzle-orm";
import type { Base, Transaccion } from "../../nucleo/base/conexion";
import { combinar, type Conflicto, type Elecciones, type Estado, mismoEstado } from "./dominio";

/** Campos editables del paciente; cada uno necesita también su trigger en una migración. */
export const CAMPOS = ["nombre", "telefono"] as const;
export const CLAVE_CONTRASENA = "ajuste/contrasena";

/** Las mismas consultas sirven para la base local y para un archivo de otro dispositivo. */
const CONSULTAS = [
  "SELECT dispositivo, numero FROM version",
  `SELECT c.clave, c.valor, coalesce(m.dispositivo, ''), coalesce(m.numero, 0) FROM (
     ${CAMPOS.map((c) => `SELECT 'paciente/' || id || '/${c}' AS clave, ${c} AS valor FROM paciente`).join(" UNION ALL ")}
     UNION ALL SELECT 'ajuste/' || clave, valor FROM ajuste
   ) c LEFT JOIN marca m ON m.clave = c.clave`,
  "SELECT id, paciente_id, centavos, fecha FROM pago",
];

function estadoDe([version, campos, pagos]: unknown[][][]): Estado {
  return {
    vector: Object.fromEntries(version as [string, number][]),
    campos: Object.fromEntries((campos as [string, string, string, number][]).map(([clave, valor, dispositivo, numero]) => [clave, { valor, dispositivo, numero }])),
    pagos: Object.fromEntries((pagos as [string, string, number, string][]).map(([id, pacienteId, centavos, fecha]) => [id, { id, pacienteId, centavos, fecha }])),
  };
}

async function leerDe(tx: Transaccion) {
  const filas: unknown[][][] = [];
  for (const c of CONSULTAS) filas.push((await tx.values(sql.raw(c))) as unknown[][]);
  const [[dispositivo]] = (await tx.values(sql`SELECT dispositivo FROM local`)) as [[string]];
  return { estado: estadoDe(filas), dispositivo };
}

export const leerLocal = (base: Base) => base.db.transaction(leerDe);
export const leerArchivo = async (base: Base, contenido: Uint8Array) => estadoDe(await base.leer(contenido, CONSULTAS));

export async function siguienteSubida(base: Base) {
  const [[dispositivo, subida]] = (await base.db.values(sql`UPDATE local SET subida = subida + 1 RETURNING dispositivo, subida`)) as [[string, number]];
  return { dispositivo, subida };
}

export async function guardarContrasena(base: Base, valor: string) {
  await base.db.run(sql`INSERT INTO ajuste VALUES ('contrasena', ${valor}) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor`);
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
export function aplicar(base: Base, remotos: Estado[], elecciones: Elecciones): Promise<{ cambio: boolean; conflictos: Conflicto[] }> {
  return base.conCopia(async (tx, copiar) => {
    const { estado: antes, dispositivo } = await leerDe(tx);
    const r = combinar([antes, ...remotos], dispositivo, elecciones);
    if ("conflictos" in r) return { cambio: false, conflictos: r.conflictos };
    const despues = r.estado;
    if (mismoEstado(antes, despues)) return { cambio: false, conflictos: [] };
    // Solo si cambian datos: si no, se perdería la copia anterior a la última combinación real.
    const cambio = !mismoEstado(soloDatos(antes), soloDatos(despues));
    if (cambio) await copiar();

    await tx.run(sql`UPDATE local SET combinando = 1`);
    const cambiados = Object.entries(despues.campos).filter(([k, c]) => {
      const a = antes.campos[k];
      return !a || a.valor !== c.valor || a.dispositivo !== c.dispositivo || a.numero !== c.numero;
    });
    const pacientes = new Set(cambiados.filter(([k]) => k.startsWith("paciente/")).map(([k]) => k.split("/")[1]!));
    for (const id of pacientes) {
      const [nombre, telefono] = CAMPOS.map((c) => despues.campos[`paciente/${id}/${c}`]!.valor);
      await tx.run(sql`INSERT INTO paciente (id, nombre, telefono) VALUES (${id}, ${nombre}, ${telefono})
        ON CONFLICT (id) DO UPDATE SET nombre = excluded.nombre, telefono = excluded.telefono`);
    }
    for (const [clave, c] of cambiados) {
      if (clave.startsWith("ajuste/"))
        await tx.run(sql`INSERT INTO ajuste VALUES (${clave.slice(7)}, ${c.valor}) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor`);
      await tx.run(sql`INSERT INTO marca VALUES (${clave}, ${c.dispositivo}, ${c.numero})
        ON CONFLICT (clave) DO UPDATE SET dispositivo = excluded.dispositivo, numero = excluded.numero`);
    }
    for (const p of Object.values(despues.pagos))
      if (!antes.pagos[p.id]) await tx.run(sql`INSERT INTO pago VALUES (${p.id}, ${p.pacienteId}, ${p.centavos}, ${p.fecha})`);
    for (const [d, n] of Object.entries(despues.vector))
      await tx.run(sql`INSERT INTO version VALUES (${d}, ${n}) ON CONFLICT (dispositivo) DO UPDATE SET numero = excluded.numero`);
    await tx.run(sql`UPDATE local SET combinando = 0`);
    return { cambio, conflictos: [] };
  });
}
