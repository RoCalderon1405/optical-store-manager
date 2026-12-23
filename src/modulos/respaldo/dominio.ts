/** Reglas puras para comparar y combinar respaldos. Sin base, red ni reloj. */

/** Dispositivo → último número de escritura que se conoce de él. */
export type Vector = Record<string, number>;
/** Quién y con qué número escribió un dato por última vez. */
export type Campo = { valor: string; dispositivo: string; numero: number };
export type Pago = { id: string; pacienteId: string; centavos: number; fecha: string };
export type Estado = {
  vector: Vector;
  /** `paciente/<id>/<campo>` y `ajuste/<clave>`. */
  campos: Record<string, Campo>;
  pagos: Record<string, Pago>;
};
export type Comparacion = "igual" | "drive" | "aqui" | "ambos";
export type Conflicto = {
  /** Incluye las opciones vistas: si algo cambió después, la elección ya no le corresponde. */
  id: string;
  clave: string;
  opciones: { valor: string; aqui: boolean }[];
};
/** id del conflicto → valor elegido. */
export type Elecciones = Record<string, string>;

export class ErrorPagoDistinto extends Error {
  readonly codigo = "pago-distinto";
  constructor() {
    super("Un mismo pago aparece con datos distintos; no se cambió nada.");
    this.name = "ErrorPagoDistinto";
  }
}

const conoce = (vector: Vector, c: Campo) => (vector[c.dispositivo] ?? 0) >= c.numero;
const incluye = (a: Vector, b: Vector) => Object.entries(b).every(([d, n]) => (a[d] ?? 0) >= n);

export function comparar(aqui: Vector, drive: Vector): Comparacion {
  const [a, d] = [incluye(aqui, drive), incluye(drive, aqui)];
  return a && d ? "igual" : d ? "drive" : a ? "aqui" : "ambos";
}

export function unirVectores(vectores: Vector[]): Vector {
  const todo: Vector = {};
  for (const v of vectores) for (const [d, n] of Object.entries(v)) todo[d] = Math.max(todo[d] ?? 0, n);
  return todo;
}

const ordenado = <T>(o: Record<string, T>) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1));
export const mismoEstado = (a: Estado, b: Estado) => {
  const texto = (e: Estado) => JSON.stringify([ordenado(e.vector), ordenado(e.campos), ordenado(e.pagos)]);
  return texto(a) === texto(b);
};

function unirPagos(estados: Estado[]) {
  const pagos: Record<string, Pago> = {};
  for (const e of estados)
    for (const p of Object.values(e.pagos)) {
      const otro = pagos[p.id];
      if (otro && (otro.pacienteId !== p.pacienteId || otro.centavos !== p.centavos || otro.fecha !== p.fecha)) throw new ErrorPagoDistinto();
      pagos[p.id] = p;
    }
  return pagos;
}

/**
 * Combina cualquier número de estados; el primero es el de este dispositivo y el orden de los demás
 * no importa. En cada campo se descartan los valores que otro ya conocía al escribir el suyo; si
 * quedan valores distintos, es un conflicto y no hay resultado hasta elegirlos todos.
 */
export function combinar(estados: Estado[], propio: string, elecciones: Elecciones = {}): { estado: Estado } | { conflictos: Conflicto[] } {
  const vector = unirVectores(estados.map((e) => e.vector));
  const pagos = unirPagos(estados);
  const campos: Record<string, Campo> = {};
  const conflictos: Conflicto[] = [];
  const elegidos: [string, string][] = [];
  let faltan = false;

  for (const clave of new Set(estados.flatMap((e) => Object.keys(e.campos)))) {
    const vistos = estados.flatMap((e) => (e.campos[clave] ? [{ ...e.campos[clave], de: e.vector }] : []));
    let vivos = vistos.filter((a) => !vistos.some((b) => conoce(b.de, a) && !conoce(a.de, b)));
    if (!vivos.length) vivos = vistos;
    // Un representante por valor, el mismo sea cual sea el orden de llegada.
    vivos.sort((a, b) => b.numero - a.numero || (a.dispositivo < b.dispositivo ? 1 : a.dispositivo > b.dispositivo ? -1 : 0));
    const opciones = vivos.filter((a, i) => vivos.findIndex((b) => b.valor === a.valor) === i);
    const { valor, dispositivo, numero } = opciones[0]!;
    if (opciones.length === 1) {
      campos[clave] = { valor, dispositivo, numero };
      continue;
    }
    const porValor = opciones.map((o) => [o.valor, o.dispositivo, o.numero] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const id = JSON.stringify([clave, porValor]);
    const eleccion = elecciones[id];
    const aqui = estados[0]!.campos[clave]?.valor;
    conflictos.push({ id, clave, opciones: porValor.map(([v]) => ({ valor: v, aqui: v === aqui })) });
    if (eleccion !== undefined && opciones.some((o) => o.valor === eleccion)) elegidos.push([clave, eleccion]);
    else faltan = true;
  }
  // Mientras falte una se devuelven todas, para elegirlas de una vez.
  if (faltan) return { conflictos };
  if (elegidos.length) {
    // La elección es una escritura nueva que ya conoce las dos.
    const numero = (vector[propio] ?? 0) + 1;
    vector[propio] = numero;
    for (const [clave, valor] of elegidos) campos[clave] = { valor, dispositivo: propio, numero };
  }
  return { estado: { vector, campos, pagos } };
}

/**
 * Cuáles respaldos propios sobran. Se ordenan por número de subida, nunca por la hora: quedan las dos
 * últimas subidas y la última de cada uno de los 7 días más recientes en que hubo respaldo.
 */
export function sobrantes<T extends { subida: number; dia: string }>(propios: T[]): T[] {
  const dias = new Set<string>();
  return [...propios]
    .sort((a, b) => b.subida - a.subida)
    .filter((a, i) => {
      const ultimoDelDia = !dias.has(a.dia) && dias.size < 7;
      if (ultimoDelDia) dias.add(a.dia);
      return i >= 2 && !ultimoDelDia;
    });
}
