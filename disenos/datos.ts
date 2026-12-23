/** Datos ficticios fijos, compartidos por las seis propuestas. Dinero en centavos enteros. */
export const HOY = "2026-12-23";
export const AHORA = "11:20";
export const RESPALDO = "Hoy a las 9:12 a. m.";

export type Ojo = { esf: string; cil: string; eje: number; add: string; av: string };
export type Examen = { fecha: string; od: Ojo; oi: Ojo; dp: string; nota: string };
export type Estado = "Solicitado" | "En proceso" | "Listo" | "Entregado";
export type Orden = { folio: string; fecha: string; detalle: string; estado: Estado; total: number; costo: number; entrega: string; vence: string };
export type Abono = { folio: string; fecha: string; monto: number; metodo: "Efectivo" | "Tarjeta" | "Transferencia" };
export type Paciente = {
  id: string; nombre: string; telefono: string; correo?: string; nacimiento: string;
  tutor?: { nombre: string; parentesco: string; telefono: string };
  examen?: Examen; ordenes: Orden[]; abonos: Abono[];
};

const ojo = (esf: string, cil: string, eje: number, add: string, av: string): Ojo => ({ esf, cil, eje, add, av });
const ex = (fecha: string, od: Ojo, oi: Ojo, dp: string, nota = ""): Examen => ({ fecha, od, oi, dp, nota });
const orden = (folio: string, fecha: string, detalle: string, estado: Estado, total: number, costo: number, entrega: string, vence: string): Orden =>
  ({ folio, fecha, detalle, estado, total: total * 100, costo: costo * 100, entrega, vence });
const abono = (folio: string, fecha: string, monto: number, metodo: Abono["metodo"] = "Efectivo"): Abono => ({ folio, fecha, monto: monto * 100, metodo });

export const PACIENTES: Paciente[] = [
  { id: "p1", nombre: "María Fernanda Ortega Luna", telefono: "449 555 0112", correo: "mafer.ortega@ejemplo.com", nacimiento: "1988-03-14",
    examen: ex("2026-11-06", ojo("-2.25", "-0.75", 170, "—", "20/20"), ojo("-2.00", "-0.50", 10, "—", "20/20"), "62 mm"),
    ordenes: [orden("A-104", "2026-11-06", "Armazón acetato carey y micas antirreflejantes", "Entregado", 3200, 1350, "2026-11-13", "2026-12-06")],
    abonos: [abono("A-104", "2026-11-06", 1500), abono("A-104", "2026-11-13", 500, "Tarjeta")] },
  { id: "p2", nombre: "José Antonio Ramírez Soto", telefono: "449 555 0127", correo: "jose.ramirez@ejemplo.com", nacimiento: "1971-07-02",
    examen: ex("2026-12-14", ojo("+1.25", "-0.50", 85, "+2.00", "20/25"), ojo("+1.50", "-0.75", 95, "+2.00", "20/25"), "65 mm", "Primer progresivo. Explicar adaptación."),
    ordenes: [orden("A-118", "2026-12-14", "Progresivos con filtro azul, armazón metálico", "Listo", 5400, 2300, "2026-12-23", "2027-01-13")],
    abonos: [abono("A-118", "2026-12-14", 2700, "Transferencia"), abono("A-118", "2026-12-21", 700)] },
  { id: "p3", nombre: "Sofía Hernández Mora", telefono: "449 555 0133", correo: "laura.mora@ejemplo.com", nacimiento: "2016-09-27",
    tutor: { nombre: "Laura Mora Díaz", parentesco: "Madre", telefono: "449 555 0134" },
    examen: ex("2026-12-18", ojo("-1.50", "-0.25", 180, "—", "20/30"), ojo("-1.75", "—" , 0, "—", "20/30"), "54 mm", "Control en 6 meses."),
    ordenes: [orden("A-121", "2026-12-18", "Armazón infantil flexible y micas de policarbonato", "En proceso", 2400, 980, "2026-12-28", "2027-01-18")],
    abonos: [abono("A-121", "2026-12-18", 1200, "Tarjeta")] },
  { id: "p4", nombre: "Guadalupe de los Ángeles Villaseñor Echeverría de la Peña", telefono: "449 555 0148", correo: "guadalupe.villasenor@ejemplo.com", nacimiento: "1956-12-12",
    examen: ex("2026-12-11", ojo("+2.75", "-1.00", 90, "+2.50", "20/40"), ojo("+3.00", "-1.25", 80, "+2.50", "20/40"), "60 mm"),
    ordenes: [orden("A-117", "2026-12-11", "Bifocales fotocromáticos", "En proceso", 3900, 1700, "2026-12-24", "2027-01-11")],
    abonos: [abono("A-117", "2026-12-11", 2000), abono("A-117", "2026-12-22", 900)] },
  { id: "p5", nombre: "Raúl Esparza Nieto", telefono: "449 555 0159", nacimiento: "1994-01-30",
    examen: ex("2026-12-19", ojo("-3.50", "-1.50", 15, "—", "20/25"), ojo("-3.25", "-1.25", 165, "—", "20/25"), "66 mm", "Prefiere contacto por llamada."),
    ordenes: [orden("A-122", "2026-12-19", "Micas de alto índice en armazón propio", "Solicitado", 2100, 900, "2026-12-30", "2027-01-19")],
    abonos: [abono("A-122", "2026-12-19", 1000)] },
  { id: "p6", nombre: "Daniela Cruz Aguilar", telefono: "449 555 0164", correo: "daniela.cruz@ejemplo.com", nacimiento: "2001-05-19",
    examen: ex("2026-12-16", ojo("-0.75", "-0.50", 175, "—", "20/20"), ojo("-1.00", "-0.50", 5, "—", "20/20"), "61 mm"),
    ordenes: [orden("A-119", "2026-12-16", "Armazón dorado ligero con filtro azul", "Listo", 2800, 1100, "2026-12-23", "2027-01-16")],
    abonos: [abono("A-119", "2026-12-16", 2800, "Tarjeta")] },
  { id: "p7", nombre: "Héctor Macías Romo", telefono: "449 555 0176", correo: "hector.macias@ejemplo.com", nacimiento: "1965-10-08",
    examen: ex("2026-11-20", ojo("+0.50", "—", 0, "+1.75", "20/20"), ojo("+0.75", "-0.25", 100, "+1.75", "20/20"), "64 mm"),
    ordenes: [orden("A-108", "2026-11-20", "Lentes de lectura y estuche", "Entregado", 1800, 650, "2026-11-27", "2026-12-20")],
    abonos: [abono("A-108", "2026-11-20", 900), abono("A-108", "2026-12-23", 400)] },
  { id: "p8", nombre: "Patricia Landeros Vega", telefono: "449 555 0181", correo: "patricia.landeros@ejemplo.com", nacimiento: "1982-02-25",
    examen: ex("2026-12-04", ojo("-4.00", "-0.75", 20, "—", "20/25"), ojo("-4.25", "-1.00", 160, "—", "20/30"), "63 mm"),
    ordenes: [orden("A-113", "2026-12-04", "Armazón de titanio y micas delgadas", "Entregado", 6200, 2600, "2026-12-15", "2027-01-04")],
    abonos: [abono("A-113", "2026-12-04", 3000, "Tarjeta"), abono("A-113", "2026-12-15", 3200, "Tarjeta")] },
  { id: "p9", nombre: "Emiliano Delgado Ruiz", telefono: "449 555 0195", correo: "emiliano.delgado@ejemplo.com", nacimiento: "1999-08-11",
    examen: ex("2026-12-09", ojo("-1.25", "-1.75", 5, "—", "20/20"), ojo("-1.00", "-1.50", 175, "—", "20/20"), "67 mm"),
    ordenes: [orden("A-115", "2026-12-09", "Lentes deportivos graduados", "Entregado", 4100, 1900, "2026-12-21", "2027-01-09")],
    abonos: [abono("A-115", "2026-12-09", 2000), abono("A-115", "2026-12-21", 2100, "Transferencia")] },
  { id: "p10", nombre: "Rosa Elena Jiménez Parra", telefono: "449 555 0203", correo: "rosa.jimenez@ejemplo.com", nacimiento: "1959-04-03",
    examen: ex("2026-12-07", ojo("+1.75", "-0.50", 70, "+2.25", "20/30"), ojo("+2.00", "-0.50", 110, "+2.25", "20/30"), "59 mm"),
    ordenes: [orden("A-114", "2026-12-07", "Progresivos básicos", "Listo", 4600, 2000, "2026-12-21", "2026-12-21")],
    abonos: [abono("A-114", "2026-12-07", 2300), abono("A-114", "2026-12-22", 800, "Tarjeta")] },
  { id: "p11", nombre: "Alberto Serna Gallegos", telefono: "449 555 0217", correo: "alberto.serna@ejemplo.com", nacimiento: "1977-11-23",
    examen: ex("2026-12-21", ojo("-0.50", "-0.25", 90, "+1.25", "20/20"), ojo("-0.50", "-0.50", 85, "+1.25", "20/20"), "68 mm"),
    ordenes: [orden("A-123", "2026-12-21", "Ocupacionales para computadora", "Solicitado", 3400, 1400, "2026-12-31", "2027-01-21")],
    abonos: [abono("A-123", "2026-12-21", 1700, "Transferencia")] },
  { id: "p12", nombre: "Ximena Robles Cardona", telefono: "449 555 0226", correo: "ximena.robles@ejemplo.com", nacimiento: "2004-06-17", ordenes: [], abonos: [] },
];

export const CITAS = [
  { dia: "2026-12-21", hora: "11:00", id: "p11", motivo: "Examen de la vista" },
  { dia: "2026-12-22", hora: "17:00", id: "p4", motivo: "Ajuste de armazón" },
  { dia: HOY, hora: "10:00", id: "p7", motivo: "Ajuste de armazón" },
  { dia: HOY, hora: "11:30", id: "p12", motivo: "Primer examen de la vista" },
  { dia: HOY, hora: "13:00", id: "p2", motivo: "Entrega de progresivos" },
  { dia: HOY, hora: "17:30", id: "p6", motivo: "Entrega de lentes" },
  { dia: "2026-12-24", hora: "10:30", id: "p4", motivo: "Entrega de bifocales" },
  { dia: "2026-12-26", hora: "12:00", id: "p1", motivo: "Revisión y pago" },
];

export const INVENTARIO_BAJO = [
  { nombre: "Armazón acetato carey 52", quedan: 1, minimo: 3 },
  { nombre: "Estuches rígidos", quedan: 4, minimo: 10 },
  { nombre: "Líquido limpiador 60 ml", quedan: 2, minimo: 8 },
];

export const GASTOS = [
  { concepto: "Renta del local", monto: 650000 },
  { concepto: "Luz e internet", monto: 118000 },
  { concepto: "Publicidad", monto: 150000 },
  { concepto: "Insumos", monto: 46000 },
];

const suma = <T>(xs: T[], f: (x: T) => number) => xs.reduce((n, x) => n + f(x), 0);

export const porId = (id: string | null) => PACIENTES.find((p) => p.id === id);
export const pagado = (p: Paciente, folio: string) => suma(p.abonos.filter((a) => a.folio === folio), (a) => a.monto);
export const saldoOrden = (p: Paciente, o: Orden) => o.total - pagado(p, o.folio);
export const saldo = (p: Paciente) => suma(p.ordenes, (o) => saldoOrden(p, o));
export const saldoVencido = (p: Paciente) => suma(p.ordenes.filter((o) => o.vence < HOY), (o) => saldoOrden(p, o));
export const citaHoy = (p: Paciente) => CITAS.find((c) => c.id === p.id && c.dia === HOY);

const todos = PACIENTES.flatMap((p) => p.ordenes.map((o) => ({ p, o })));
const abonos = PACIENTES.flatMap((p) => p.abonos.map((a) => ({ p, a })));
const delMes = todos.filter(({ o }) => o.fecha.startsWith(HOY.slice(0, 7)));
const ventas = suma(delMes, ({ o }) => o.total);
const costos = suma(delMes, ({ o }) => o.costo);
const gastos = suma(GASTOS, (g) => g.monto);
const semana = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"];

export const RESUMEN = {
  citas: CITAS.filter((c) => c.dia === HOY).map((c) => ({ ...c, p: porId(c.id)! })),
  trabajos: todos.filter(({ o }) => o.estado !== "Entregado").sort((a, b) => a.o.entrega.localeCompare(b.o.entrega)),
  porDia: semana.map((dia) => ({ dia, monto: suma(abonos.filter(({ a }) => a.fecha === dia), ({ a }) => a.monto) })),
  hoy: suma(abonos.filter(({ a }) => a.fecha === HOY), ({ a }) => a.monto),
  semana: suma(abonos.filter(({ a }) => semana.includes(a.fecha)), ({ a }) => a.monto),
  porCobrar: suma(PACIENTES, saldo),
  vencido: suma(PACIENTES, saldoVencido),
  deudores: PACIENTES.filter((p) => saldo(p) > 0).sort((a, b) => saldoVencido(b) - saldoVencido(a) || saldo(b) - saldo(a)),
  vencidos: PACIENTES.filter((p) => saldoVencido(p) > 0).sort((a, b) => saldoVencido(b) - saldoVencido(a)),
  ventas, costos, gastos,
  resultado: ventas - costos - gastos,
};

const sinAcentos = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function buscar(texto: string, lista: Paciente[] = PACIENTES) {
  const q = sinAcentos(texto.trim());
  if (!q) return lista;
  const cifras = q.replace(/\D/g, "");
  return lista.filter((p) => sinAcentos(p.nombre).includes(q) || (cifras.length > 1 && !/[a-z]/.test(q) && p.telefono.replace(/\D/g, "").includes(cifras)));
}

const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const dinero = (centavos: number) => pesos.format(centavos / 100);
const formato = (op: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("es-MX", { ...op, timeZone: "UTC" });
  return (iso: string) => f.format(new Date(iso + "T12:00:00Z"));
};
export const fechaCorta = formato({ day: "numeric", month: "short" });
export const fechaLarga = formato({ day: "numeric", month: "long", year: "numeric" });
export const fechaDia = formato({ weekday: "long", day: "numeric", month: "long" });
export const diaSemana = formato({ weekday: "short" });
export const edad = (p: Paciente) => {
  const anios = Number(HOY.slice(0, 4)) - Number(p.nacimiento.slice(0, 4));
  return HOY.slice(5) < p.nacimiento.slice(5) ? anios - 1 : anios;
};
export const primerNombre = (p: Paciente) => p.nombre.split(" ")[0]!;
export const iniciales = (p: Paciente) => p.nombre.split(" ").filter((w) => w[0] === w[0]!.toUpperCase()).slice(0, 2).map((w) => w[0]).join("");
export const telHref = (t: string) => "tel:+52" + t.replace(/\D/g, "");
