/**
 * Varios dispositivos (un perfil de Edge cada uno) contra un Drive simulado que vive en la prueba.
 * Solo datos ficticios.
 */
import { type BrowserContext, expect, type Page } from "@playwright/test";
import type { Drive } from "../src/modulos/respaldo/casos";
import type { Conflicto, Elecciones, Estado } from "../src/modulos/respaldo/dominio";
import type { Claves } from "../src/nucleo/cifrado/cifrado";
import { abrir, cerrar, conBase, discoRompible, huella, romperDisco, test } from "./ayuda";

const OPTICA = "11111111-2222-4333-8444-555555555555";
const CLAVE = "contraseña ficticia árbol";
const NOMBRE = "Zutano Ficticio";
const TELEFONO = "449-555-0101";

declare global {
  interface Window {
    claves: Claves;
    drive: Drive;
    driveLlamar: (op: string, a?: string, b?: string) => Promise<never>;
    aMedias: boolean;
  }
}

type Operacion = "listar" | "subir" | "descargar" | "borrar";

/** Solo ve nombres y bytes. `cortar` deja la mitad del archivo y falla, como una red que se cae. */
class DriveFalso {
  archivos = new Map<string, { nombre: string; bytes: Buffer }>();
  recibidos: { nombre: string; bytes: Buffer }[] = [];
  fallas: Partial<Record<Operacion, "error" | "cortar" | "truncar">> = {};
  lentitud = 0;
  private siguiente = 0;

  async llamar(op: Operacion, a = "", b = "") {
    if (this.lentitud) await new Promise((r) => setTimeout(r, this.lentitud));
    const falla = this.fallas[op];
    if (falla === "error") throw new Error(`sin red al ${op}`);
    if (op === "listar") return [...this.archivos].map(([id, { nombre }]) => ({ id, nombre }));
    if (op === "borrar") return void this.archivos.delete(a);
    if (op === "descargar") return this.archivos.get(a)!.bytes.toString("base64");
    const bytes = Buffer.from(b, "base64");
    this.recibidos.push({ nombre: a, bytes });
    const id = `f${++this.siguiente}`;
    this.archivos.set(id, { nombre: a, bytes: falla === "cortar" || falla === "truncar" ? bytes.subarray(0, bytes.length >> 1) : bytes });
    if (falla === "cortar") throw new Error("se cortó la subida");
    return id;
  }

  /** Archivos de un dispositivo, del más viejo al más nuevo. */
  de(dispositivo: string) {
    return [...this.archivos].filter(([, a]) => a.nombre.includes(dispositivo)).sort(([, a], [, b]) => (a.nombre < b.nombre ? -1 : 1));
  }

  comprobarPrivacidad() {
    expect(this.recibidos.length).toBeGreaterThan(0);
    for (const { nombre, bytes } of this.recibidos) {
      expect(nombre).toMatch(/^gestor_[0-9a-f]{32}_\d{8}_\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\.gop$/);
      for (const prohibido of [NOMBRE, TELEFONO, "Ficticio", "SQLite format 3"]) expect(bytes.includes(prohibido)).toBe(false);
    }
  }
}

async function conectarDrive(p: Page, drive: DriveFalso) {
  await p.exposeFunction("driveLlamar", (op: Operacion, a?: string, b?: string) => drive.llamar(op, a, b));
  await p.evaluate(() => {
    const aTexto = (b: Uint8Array) =>
      new Promise<string>((r) => {
        const lector = new FileReader();
        lector.onload = () => r((lector.result as string).split(",")[1]!);
        lector.readAsDataURL(new Blob([b as Uint8Array<ArrayBuffer>]));
      });
    window.drive = {
      listar: () => window.driveLlamar("listar"),
      subir: async (nombre, bytes) => window.driveLlamar("subir", nombre, await aTexto(bytes)),
      descargar: async (id) => Uint8Array.from(atob(await window.driveLlamar("descargar", id)), (c) => c.charCodeAt(0)),
      borrar: (id) => window.driveLlamar("borrar", id),
    };
  });
}

type Navegador = (dispositivo?: string) => Promise<BrowserContext>;

/** Dispositivos de la misma óptica: el primero crea las claves y los demás las abren con el código. */
async function equipo(navegador: Navegador, drive: DriveFalso, nombres = ["android", "iphone", "compu"]) {
  const paginas: Page[] = [];
  let codigo = "";
  let archivo: number[] = [];
  for (const nombre of nombres) {
    const p = await conBase(await navegador(nombre));
    expect(await abrir(p)).toBe("abierta");
    await conectarDrive(p, drive);
    if (!codigo) {
      ({ codigo, archivo } = await p.evaluate(
        async ([clave, optica]) => {
          const r = await window.prueba.cifrado.crearClaves(clave!, optica!);
          window.claves = r.claves;
          return { codigo: r.codigoRecuperacion, archivo: Array.from(await window.prueba.respaldo.exportarArchivo(window.base, window.claves)) };
        },
        [CLAVE, OPTICA],
      ));
    } else await abrirClaves(p, archivo, codigo);
    paginas.push(p);
  }
  return { paginas, codigo, archivo };
}

const abrirClaves = (p: Page, archivo: number[], codigo: string) =>
  p.evaluate(
    async ({ archivo, codigo }) => {
      window.claves = (await window.prueba.cifrado.abrirRespaldo(new Uint8Array(archivo), { codigo })).claves;
    },
    { archivo, codigo },
  );

const paciente = (p: Page, id: string = crypto.randomUUID(), nombre = NOMBRE, telefono = TELEFONO) =>
  p.evaluate(
    async (v) => {
      await window.base.db.insert(window.prueba.paciente).values(v);
      return v.id;
    },
    { id, nombre, telefono },
  );
const pago = (p: Page, pacienteId: string, centavos: number, id: string = crypto.randomUUID()) =>
  p.evaluate(
    async (v) => {
      await window.base.db.insert(window.prueba.pago).values(v);
      return v.id;
    },
    { id, pacienteId, centavos, fecha: "2026-12-23" },
  );
const editar = (p: Page, id: string, cambios: { nombre?: string; telefono?: string }) =>
  p.evaluate(
    async ({ id, cambios }) => {
      const { paciente, eq } = window.prueba;
      await window.base.db.update(paciente).set(cambios).where(eq(paciente.id, id));
    },
    { id, cambios },
  );

const sinc = (p: Page, elecciones: Elecciones = {}, ahora?: string) =>
  p.evaluate(
    async ({ elecciones, ahora }) => {
      const r = await window.prueba.respaldo.sincronizar({ base: window.base, drive: window.drive, claves: window.claves, elecciones, ahora: ahora ? new Date(ahora) : undefined });
      window.claves = r.claves;
      return { situacion: r.situacion, hora: r.hora, cambio: r.cambio, subido: r.subido, conflictos: r.conflictos, avisos: r.avisos.map((a) => a.codigo) };
    },
    { elecciones, ahora },
  );
/** Devuelve "ok" o el mensaje del error. */
const intentarSinc = (p: Page) => sinc(p).then(() => "ok", (e: Error) => e.message);
const situacion = (p: Page) => p.evaluate(async () => (await window.prueba.respaldo.revisar({ base: window.base, drive: window.drive, claves: window.claves })).situacion);
const sincronizarTodos = async (paginas: Page[]) => {
  for (const p of [...paginas, ...paginas]) expect((await sinc(p)).conflictos).toEqual([]);
};

/** Elige en cada conflicto el valor indicado. */
const elegir = (conflictos: Conflicto[], valor: string) => Object.fromEntries(conflictos.map((c) => [c.id, valor]));

/** Los datos del negocio, sin la identidad de cada dispositivo. */
const foto = (p: Page) =>
  p.evaluate(async () => {
    const { sql } = window.prueba;
    const filas = async (c: string) => (await window.base.db.values(sql.raw(c))) as unknown as (string | number)[][];
    return {
      pacientes: await filas("SELECT id, nombre, telefono FROM paciente ORDER BY id"),
      pagos: await filas("SELECT id, paciente_id, centavos, fecha FROM pago ORDER BY id"),
      vector: await filas("SELECT dispositivo, numero FROM version ORDER BY dispositivo"),
    };
  });
const total = (f: Awaited<ReturnType<typeof foto>>) => f.pagos.reduce((t, p) => t + Number(p[2]), 0);
const identidad = (p: Page) => p.evaluate(async () => ((await window.base.db.values(window.prueba.sql`SELECT dispositivo FROM local`)) as unknown as string[][])[0]![0]!);
const copias = (p: Page) => p.evaluate(() => window.base.copias());
const deshacer = (p: Page, copia: string) => p.evaluate(async (n) => window.base.reemplazar(await window.base.exportarCopia(n)), copia);
const nombreDe = async (p: Page, id: string) => (await foto(p)).pacientes.find((f) => f[0] === id)!.slice(1);
const exportar = (p: Page) => p.evaluate(async () => Array.from(await window.prueba.respaldo.exportarArchivo(window.base, window.claves)));
const importar = (p: Page, archivo: number[], elecciones: Elecciones = {}) =>
  p.evaluate(
    async ({ archivo, elecciones }) => {
      try {
        const r = await window.prueba.respaldo.importar({ base: window.base, claves: window.claves, archivo: new Uint8Array(archivo), elecciones });
        return { cambio: r.cambio, conflictos: r.conflictos };
      } catch (e) {
        return { error: (e as { codigo: string }).codigo };
      }
    },
    { archivo, elecciones },
  );

test("compara por historial: los cuatro casos", async ({ navegador }) => {
  const p = await conBase(await navegador());
  const casos = await p.evaluate(() => {
    const { comparar } = window.prueba.reglas;
    return [comparar({ a: 2 }, { a: 2 }), comparar({ a: 2 }, { a: 3 }), comparar({ a: 2, b: 1 }, { a: 2 }), comparar({ a: 2 }, { b: 1 }), comparar({}, {})];
  });
  expect(casos).toEqual(["igual", "drive", "aqui", "ambos", "igual"]);
});

test("combinar no depende del orden en que llegan los demás", async ({ navegador }) => {
  const p = await conBase(await navegador());
  const resultados = await p.evaluate(() => {
    const campo = (valor: string, dispositivo: string, numero: number) => ({ valor, dispositivo, numero });
    const estado = (vector: Estado["vector"], c: ReturnType<typeof campo>): Estado => ({ vector, campos: { x: c }, pagos: {} });
    const base = estado({ a: 1 }, campo("viejo", "a", 1));
    const b = estado({ a: 1, b: 1 }, campo("de b", "b", 1));
    const c = estado({ a: 1, b: 1, c: 1 }, campo("de c", "c", 1)); // c ya conocía a b
    const d = estado({ a: 1, d: 1 }, campo("de d", "d", 1));
    const { combinar } = window.prueba.reglas;
    return [
      [combinar([base, b, c], "a"), combinar([base, c, b], "a"), combinar([c, b, base], "a")],
      [combinar([base, b, c, d], "a"), combinar([base, d, c, b], "a")],
    ];
  });
  for (const r of resultados[0]!) expect(r).toMatchObject({ estado: { campos: { x: { valor: "de c" } } } });
  const [uno, dos] = resultados[1] as { conflictos: Conflicto[] }[];
  expect(uno!.conflictos.map((c) => c.opciones.map((o) => o.valor))).toEqual([["de c", "de d"]]);
  expect(dos).toEqual(uno);
});

test("la tabla del plan: actualizar, subir y combinar", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "compu"])).paginas as [Page, Page];
  const id = await paciente(a);
  expect(await situacion(a)).toBe("aqui");
  expect(await sinc(a)).toMatchObject({ situacion: "aqui", subido: true, cambio: false });
  expect(await sinc(a)).toMatchObject({ situacion: "igual", subido: false, cambio: false });

  // Drive más nuevo y aquí sin cambios: se ofrece, y mirar no cambia nada.
  const antes = await huella(b);
  const oferta = await b.evaluate(() => window.prueba.respaldo.revisar({ base: window.base, drive: window.drive, claves: window.claves }));
  expect(oferta).toMatchObject({ situacion: "drive", hora: expect.stringMatching(/Z$/) });
  expect(await huella(b)).toBe(antes);
  expect(await sinc(b)).toMatchObject({ situacion: "drive", cambio: true });
  expect(await foto(b)).toEqual(await foto(a));

  await pago(a, id, 100);
  await pago(b, id, 250);
  await sinc(a);
  expect(await sinc(b)).toMatchObject({ situacion: "ambos", cambio: true, subido: true, conflictos: [] });
  await sinc(a);
  expect(total(await foto(a))).toBe(350);
  expect(await foto(a)).toEqual(await foto(b));
  drive.comprobarPrivacidad();
});

test("tres dispositivos sin conexión sincronizan en distinto orden y quedan idénticos", async ({ navegador }) => {
  const drive = new DriveFalso();
  const { paginas } = await equipo(navegador, drive);
  const [a, b, c] = paginas as [Page, Page, Page];
  const comun = await paciente(a);
  await sincronizarTodos(paginas);

  let esperado = 0;
  for (const [orden, centavos] of [
    [[a, b, c], [101, 2_033, 99]],
    [[c, a, b], [7, 500_000, 15_050]],
  ] as const) {
    for (const [i, p] of paginas.entries()) {
      await pago(p, comun, centavos[i]!);
      await pago(p, await paciente(p), centavos[i]!);
      esperado += 2 * centavos[i]!;
    }
    await sincronizarTodos([...orden]);
    const f = await foto(a);
    expect(total(f)).toBe(esperado);
    expect(await foto(b)).toEqual(f);
    expect(await foto(c)).toEqual(f);
  }
  expect((await foto(a)).pagos).toHaveLength(12);
  for (const p of paginas) expect(await sinc(p)).toMatchObject({ situacion: "igual", cambio: false, subido: false });
  drive.comprobarPrivacidad();
});

test("campos distintos se combinan; el mismo campo pregunta, y elegir distinto vuelve a preguntar", async ({ navegador }) => {
  const drive = new DriveFalso();
  const { paginas } = await equipo(navegador, drive);
  const [a, b, c] = paginas as [Page, Page, Page];
  const id = await paciente(a);
  await sincronizarTodos(paginas);

  await editar(a, id, { nombre: "Nombre Ficticio A" });
  await editar(b, id, { telefono: "449-000-000B" });
  await sincronizarTodos(paginas);
  for (const p of paginas) expect(await nombreDe(p, id)).toEqual(["Nombre Ficticio A", "449-000-000B"]);

  await editar(a, id, { telefono: "tel A" });
  await editar(b, id, { telefono: "tel B" });
  await sinc(a);
  const pagoB = await pago(b, id, 700);
  const antes = await foto(b);
  const r = await sinc(b);
  expect(r.conflictos.map((x) => x.opciones)).toEqual([[{ valor: "tel A", aqui: false }, { valor: "tel B", aqui: true }]]);
  // Nada se aplicó, pero lo de aquí sí quedó respaldado.
  expect(await foto(b)).toEqual(antes);
  expect(r).toMatchObject({ cambio: false, subido: true });

  // Elegir una sola de dos preguntas tampoco aplica nada.
  await editar(a, id, { nombre: "Otro A" });
  await editar(b, id, { nombre: "Otro B" });
  await sinc(a);
  const dos = await sinc(b);
  expect(dos.conflictos).toHaveLength(2);
  const antesDeElegir = await foto(b);
  expect((await sinc(b, { [dos.conflictos[0]!.id]: dos.conflictos[0]!.opciones[0]!.valor })).conflictos).toHaveLength(2);
  expect(await foto(b)).toEqual(antesDeElegir);

  // Entre mostrar y aplicar, cambió el teléfono: esa elección ya no vale.
  const elecciones = Object.fromEntries(dos.conflictos.map((x) => [x.id, x.opciones.find((o) => !o.aqui)!.valor]));
  await editar(b, id, { telefono: "tel B corregido" });
  const tarde = await sinc(b, elecciones);
  expect(tarde.conflictos.flatMap((x) => x.opciones.map((o) => o.valor))).toContain("tel B corregido");
  expect((await nombreDe(b, id))[1]).toBe("tel B corregido");

  // a y b eligen cosas distintas sin verse: se vuelve a preguntar, no gana nadie en silencio.
  const deA = await sinc(a);
  expect(deA.conflictos.length).toBeGreaterThan(0);
  // b todavía no ve la elección de a.
  const elegirDe = (x: Conflicto[], aqui: boolean) => Object.fromEntries(x.map((k) => [k.id, k.opciones.find((o) => o.aqui === aqui)!.valor]));
  const deB = await sinc(b);
  drive.fallas.subir = "error";
  await expect(sinc(a, elegirDe(deA.conflictos, true))).rejects.toThrow("sin red");
  drive.fallas = {};
  expect((await sinc(b, elegirDe(deB.conflictos, true))).conflictos).toEqual([]);
  const otraVez = await sinc(a);
  expect(otraVez.conflictos.length).toBeGreaterThan(0);
  expect(await nombreDe(a, id)).not.toEqual(await nombreDe(b, id));

  const final = otraVez.conflictos.map((x) => [x.id, x.opciones.find((o) => !o.aqui)!.valor]);
  expect((await sinc(a, Object.fromEntries(final))).conflictos).toEqual([]);
  await sincronizarTodos(paginas);
  const f = await foto(a);
  expect(await foto(b)).toEqual(f);
  expect(await foto(c)).toEqual(f);
  expect(f.pagos.map((x) => x[0])).toEqual([pagoB]);
  drive.comprobarPrivacidad();
});

test("dos elecciones distintas del mismo conflicto vuelven a preguntar", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b, c] = (await equipo(navegador, drive)).paginas as [Page, Page, Page];
  const id = await paciente(a);
  await sincronizarTodos([a, b, c]);
  await editar(a, id, { telefono: "tel A" });
  await editar(b, id, { telefono: "tel B" });
  const archivoA = await exportar(a);
  const archivoB = await exportar(b);
  expect((await importar(b, archivoA, elegir((await importar(b, archivoA)).conflictos!, "tel A"))).conflictos).toEqual([]);
  expect((await importar(a, archivoB, elegir((await importar(a, archivoB)).conflictos!, "tel B"))).conflictos).toEqual([]);
  await sinc(a);
  const r = await sinc(b);
  expect(r.conflictos.map((x) => x.opciones.map((o) => o.valor))).toEqual([["tel A", "tel B"]]);
  // Se elige lo que a había descartado: la elección nueva también debe ganarle a la suya.
  await sinc(b, elegir(r.conflictos, "tel A"));
  await sincronizarTodos([a, b, c]);
  for (const p of [a, b, c]) expect((await nombreDe(p, id))[1]).toBe("tel A");
});

test("subidas simultáneas, subida cortada y red caída no pierden ni duplican", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "compu"])).paginas as [Page, Page];
  const id = await paciente(a);
  await sincronizarTodos([a, b]);

  drive.lentitud = 60;
  await pago(a, id, 1);
  await pago(b, id, 2);
  await Promise.all([sinc(a), sinc(b)]);
  drive.lentitud = 0;
  await sincronizarTodos([a, b]);
  expect(total(await foto(a))).toBe(3);
  expect(await foto(a)).toEqual(await foto(b));

  await pago(a, id, 4);
  const buenos = drive.de(await identidad(a)).map(([k]) => k);
  drive.fallas.subir = "cortar";
  expect(await intentarSinc(a)).toContain("se cortó la subida");
  drive.fallas = {};
  // No se borró nada y el otro usa el anterior.
  for (const k of buenos) expect(drive.archivos.has(k)).toBe(true);
  expect(await sinc(b)).toMatchObject({ avisos: ["archivo-invalido"], cambio: false });
  expect(await sinc(a)).toMatchObject({ subido: true });
  await sinc(b);
  expect(total(await foto(b))).toBe(7);

  await pago(a, id, 8);
  await sinc(a);
  await pago(b, id, 16);
  for (const op of ["listar", "descargar"] as const) {
    const antes = await huella(b);
    const subidos = drive.recibidos.length;
    drive.fallas = { [op]: "error" };
    expect(await intentarSinc(b)).toContain(`sin red al ${op}`);
    drive.fallas = {};
    expect(await huella(b)).toBe(antes);
    expect(drive.recibidos).toHaveLength(subidos);
  }
  await sincronizarTodos([a, b]);
  expect(total(await foto(a))).toBe(31);
  expect((await foto(a)).pagos).toHaveLength(5);
  expect(await foto(a)).toEqual(await foto(b));
  drive.comprobarPrivacidad();
});

test("sin poder escribir el archivo entrante se detiene todo, sin tomarlo por dañado", async ({ navegador }) => {
  const drive = new DriveFalso();
  const rompible: Navegador = async (nombre) => {
    const contexto = await navegador(nombre);
    if (nombre === "compu") await discoRompible(contexto);
    return contexto;
  };
  const [a, b] = (await equipo(rompible, drive, ["celular", "compu"])).paginas as [Page, Page];
  const id = await paciente(a);
  await pago(a, id, 100);
  await sinc(a);
  await paciente(b); // tiene algo propio que no debe subir mientras falle
  const archivo = await exportar(a);
  const deA = await a.evaluate(async () => Array.from(await window.base.exportar()));
  const reemplazar = () => b.evaluate((bytes) => window.base.reemplazar(new Uint8Array(bytes)).then(() => "reemplazó", (e: { codigo: string }) => e.codigo), deA);

  // Falla al importar el entrante; y, con una versión nueva de la app, al migrarlo.
  for (const [roto, migraciones] of [["", []], ["/entrante.sqlite3", ["ALTER TABLE paciente ADD COLUMN correo TEXT"]]] as const) {
    await cerrar(b);
    expect(await abrir(b, [...migraciones])).toBe("abierta");
    const antes = await foto(b);
    const subidos = drive.recibidos.length;
    await romperDisco(b, roto);
    expect(await intentarSinc(b)).toContain("espacio");
    await expect(situacion(b)).rejects.toThrow("espacio");
    expect(await importar(b, archivo)).toEqual({ error: "fallo" });
    expect(await reemplazar()).toBe("fallo");
    expect(await foto(b)).toEqual(antes);
    expect(drive.recibidos).toHaveLength(subidos);
    await romperDisco(b);
  }
  expect(await sinc(b)).toMatchObject({ cambio: true, avisos: [], subido: true });
  expect(total(await foto(b))).toBe(100);
});

test("un respaldo que queda cortado se borra y no desplaza al bueno del día", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "compu"])).paginas as [Page, Page];
  const id = await paciente(a);
  await pago(a, id, 1);
  await sinc(a, {}, "2026-03-01T10:00:00Z");
  const [bueno] = drive.archivos.keys();

  await pago(a, id, 2);
  drive.fallas.subir = "truncar";
  await expect(sinc(a, {}, "2026-03-01T18:00:00Z")).rejects.toThrow("no quedó completo");
  expect([...drive.archivos.keys()]).toEqual([bueno]);
  // Si tampoco se puede borrar, el error que llega sigue siendo el mismo.
  drive.fallas.borrar = "error";
  await expect(sinc(a, {}, "2026-03-01T19:00:00Z")).rejects.toThrow("no quedó completo");
  drive.fallas = {};
  const sinBorrar = [...drive.archivos.keys()].filter((k) => k !== bueno);
  expect(sinBorrar).toHaveLength(1);
  drive.archivos.delete(sinBorrar[0]!);

  await sinc(a, {}, "2026-03-02T10:00:00Z");
  expect(drive.archivos.size).toBe(2);
  expect(await importar(b, [...drive.archivos.get(bueno!)!.bytes])).toEqual({ cambio: true, conflictos: [] });
  expect(total(await foto(b))).toBe(1);
});

test("un fallo o un cierre a mitad de aplicar no deja nada a medias", async ({ navegador }) => {
  test.setTimeout(90_000);
  const drive = new DriveFalso();
  const equipoInicial = await equipo(navegador, drive, ["celular", "compu"]);
  const [a, b] = equipoInicial.paginas as [Page, Page];
  // Suficiente volumen para que SQLite escriba en el archivo antes del corte.
  await a.evaluate(async () => {
    for (let i = 0; i < 40; i++) await window.base.db.insert(window.prueba.paciente).values({ id: crypto.randomUUID(), nombre: "x".repeat(200_000), telefono: "" });
  });
  await sinc(a);
  await paciente(b);
  const antes = await foto(b);

  const aplicarConTropiezo = (p: Page, como: "falla" | "cuelga") =>
    p.evaluate((como) => {
      const lenta: typeof window.base = {
        ...window.base,
        conCopia: (trabajo) =>
          window.base.conCopia((tx, copiar) => {
            const run = tx.run.bind(tx);
            let n = 0;
            tx.run = (async (consulta: Parameters<typeof run>[0]) => {
              const r = await run(consulta);
              if (++n === 40) {
                if (como === "falla") throw new Error("falla a la mitad");
                window.aMedias = true;
                await new Promise(() => {});
              }
              return r;
            }) as unknown as typeof tx.run;
            return trabajo(tx, copiar);
          }),
      };
      const hecho = window.prueba.respaldo.sincronizar({ base: lenta, drive: window.drive, claves: window.claves });
      return como === "falla" ? hecho.then(() => "ok", (e: Error) => e.message) : "en curso";
    }, como);

  expect(await aplicarConTropiezo(b, "falla")).toBe("falla a la mitad");
  expect(await foto(b)).toEqual(antes);
  // El interruptor de "combinando" también se deshizo: lo siguiente que se escriba se numera.
  await aplicarConTropiezo(b, "cuelga");
  await b.waitForFunction(() => window.aMedias);
  await b.context().close();

  const otra = await conBase(await navegador("compu"));
  expect(await abrir(otra)).toBe("abierta");
  await conectarDrive(otra, drive);
  await abrirClaves(otra, equipoInicial.archivo, equipoInicial.codigo);
  expect(await foto(otra)).toEqual(antes);
  expect(await sinc(otra)).toMatchObject({ cambio: true, conflictos: [] });
  expect((await foto(otra)).pacientes).toHaveLength(41);
});

test("importar dos veces lo mismo no cambia nada y se puede deshacer", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "compu"])).paginas as [Page, Page];
  const id = await paciente(a);
  await pago(a, id, 1234);
  const archivo = await exportar(a);
  await paciente(b);
  const antes = await foto(b);

  expect(await importar(b, archivo)).toEqual({ cambio: true, conflictos: [] });
  const despues = await huella(b);
  const [copia, ...otras] = await copias(b);
  expect(otras).toEqual([]);
  expect(await importar(b, archivo)).toEqual({ cambio: false, conflictos: [] });
  expect(await huella(b)).toBe(despues);
  expect(await copias(b)).toEqual([copia]);
  await deshacer(b, copia!);
  expect(await foto(b)).toEqual(antes);
});

test("un mismo pago con datos distintos no aplica nada", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "compu"])).paginas as [Page, Page];
  const id = await paciente(a);
  await sincronizarTodos([a, b]);
  const repetido = crypto.randomUUID();
  await pago(a, id, 100, repetido);
  await paciente(a);
  await pago(b, id, 999, repetido);
  await sinc(a);
  const antes = await foto(b);
  expect(await importar(b, await exportar(a))).toEqual({ error: "pago-distinto" });
  expect(await sinc(b)).toMatchObject({ cambio: false, avisos: ["pago-distinto"], subido: true });
  expect(await foto(b)).toEqual(antes);
});

test("un reloj un año adelantado o atrasado no decide nada", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "compu"])).paginas as [Page, Page];
  const id = await paciente(a);
  await sincronizarTodos([a, b]);
  await editar(a, id, { telefono: "primero" });
  await sinc(a, {}, "2027-12-23T12:00:00Z");
  await sinc(b, {}, "2025-12-23T12:00:00Z");
  await editar(b, id, { telefono: "después" });
  await pago(b, id, 50);
  await sinc(b, {}, "2025-12-23T12:05:00Z");
  expect(await sinc(a, {}, "2027-12-23T12:10:00Z")).toMatchObject({ situacion: "drive", conflictos: [] });
  expect((await nombreDe(a, id))[1]).toBe("después");

  // El reloj de a vuelve a la hora real: sus archivos "del futuro" no se prefieren al nuevo.
  await pago(a, id, 70);
  await sinc(a, {}, "2026-12-23T12:00:00Z");
  await sinc(b);
  expect(total(await foto(b))).toBe(120);
  expect(await foto(a)).toEqual(await foto(b));
});

test("retención: 7 días por dispositivo, sin borrar lo más nuevo ni lo de quien no ha vuelto", async ({ navegador }) => {
  test.setTimeout(90_000);
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "olvidada"])).paginas as [Page, Page];
  const id = await paciente(a);
  await pago(b, await paciente(b), 5);
  await sinc(b, {}, "2026-01-01T12:00:00Z");
  const olvidado = drive.de(await identidad(b)).map(([k]) => k);
  const deA = await identidad(a);
  const dias = () => drive.de(deA).map(([, x]) => x.nombre.split("_")[3]!.slice(0, 10));
  const subir = async (hora: string) => {
    await pago(a, id, 1);
    expect(await sinc(a, {}, hora)).toMatchObject({ subido: true });
  };

  for (let dia = 1; dia <= 10; dia++) {
    await subir(`2026-03-${String(dia).padStart(2, "0")}T10:00:00Z`);
    await subir(`2026-03-${String(dia).padStart(2, "0")}T18:00:00Z`);
  }
  // Uno por cada uno de los últimos 7 días (el último día conserva sus dos subidas).
  expect(dias().sort()).toEqual(["04", "05", "06", "07", "08", "09", "10", "10"].map((d) => `2026-03-${d}`));
  for (const k of olvidado) expect(drive.archivos.has(k)).toBe(true);

  // Reloj atrasado un año: lo recién subido no se borra aunque su fecha sea la más vieja.
  const antes = new Set(drive.archivos.keys());
  await subir("2025-03-01T10:00:00Z");
  const nuevo = [...drive.archivos.keys()].filter((k) => !antes.has(k));
  expect(nuevo).toHaveLength(1);
  await subir("2027-03-01T10:00:00Z");
  await subir("2026-03-11T10:00:00Z");
  expect(drive.de(deA).some(([k]) => k === nuevo[0])).toBe(true);
  expect(drive.de(deA).length).toBeLessThanOrEqual(8);
  for (const k of olvidado) expect(drive.archivos.has(k)).toBe(true);

  // Drive dice que sí pero guarda la mitad: se detecta y no se borra ningún respaldo anterior.
  const guardados = [...drive.archivos.keys()];
  drive.fallas.subir = "truncar";
  await pago(a, id, 1);
  await expect(sinc(a, {}, "2026-04-01T10:00:00Z")).rejects.toThrow("no quedó completo");
  drive.fallas = {};
  for (const k of guardados) expect(drive.archivos.has(k)).toBe(true);

  // Meses después vuelve, con su pago intacto en el total de ambos.
  await sincronizarTodos([b, a]);
  expect(total(await foto(a))).toBe(29);
  expect(await foto(a)).toEqual(await foto(b));
});

test("restaurar en un dispositivo vacío no hereda la identidad", async ({ navegador }) => {
  const drive = new DriveFalso();
  const { paginas, codigo } = await equipo(navegador, drive, ["celular"]);
  const a = paginas[0]!;
  const id = await paciente(a);
  await pago(a, id, 10);
  const archivo = await exportar(a);

  const nuevo = await conBase(await navegador("nuevo"));
  await abrir(nuevo);
  await conectarDrive(nuevo, drive);
  await abrirClaves(nuevo, archivo, codigo);
  await nuevo.evaluate(
    async ({ archivo, codigo }) => window.base.reemplazar((await window.prueba.cifrado.abrirRespaldo(new Uint8Array(archivo), { codigo })).contenido),
    { archivo, codigo },
  );
  expect(await identidad(nuevo)).not.toBe(await identidad(a));

  // Con la identidad repetida, ambos usarían el mismo número y un cambio desaparecería.
  await editar(a, id, { telefono: "desde el original" });
  await editar(nuevo, id, { nombre: "Desde el nuevo Ficticio" });
  await pago(a, id, 20);
  await pago(nuevo, id, 40);
  await sincronizarTodos([a, nuevo]);
  for (const p of [a, nuevo]) {
    expect(await nombreDe(p, id)).toEqual(["Desde el nuevo Ficticio", "desde el original"]);
    expect(total(await foto(p))).toBe(70);
  }
});

test("después de deshacer, lo que se capture no se ignora", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "compu"])).paginas as [Page, Page];
  const id = await paciente(a);
  await sincronizarTodos([a, b]);
  await pago(b, id, 5);
  await sinc(b);
  await sinc(a); // deja una copia previa
  const [copia] = await copias(a);
  await editar(a, id, { telefono: "uno" });
  await pago(a, id, 10);
  await sinc(a);
  await sinc(b);

  const anterior = await identidad(a);
  await deshacer(a, copia!);
  expect(await identidad(a)).not.toBe(anterior);
  await editar(a, id, { nombre: "Tras Deshacer Ficticio" });
  await pago(a, id, 20);
  await sincronizarTodos([a, b]);
  // Lo ya subido regresa y lo nuevo llega al otro.
  for (const p of [a, b]) {
    expect(await nombreDe(p, id)).toEqual(["Tras Deshacer Ficticio", "uno"]);
    expect(total(await foto(p))).toBe(35);
  }
});

test("un archivo dañado, de otra óptica o de una versión nueva se avisa y no estorba", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "compu"])).paginas as [Page, Page];
  const id = await paciente(a);
  await pago(a, id, 3);
  await sinc(a);
  await pago(a, id, 9);
  await sinc(a);
  const ultimo = drive.de(await identidad(a)).at(-1)![1];
  ultimo.bytes = Buffer.from(ultimo.bytes);
  ultimo.bytes[ultimo.bytes.length - 1]! ^= 1;

  const malos = await a.evaluate(async (optica) => {
    const { cifrado } = window.prueba;
    const ajeno = (await cifrado.crearClaves("otra contraseña ficticia", optica)).claves;
    const contenido = await window.base.exportar();
    const nuevo = new Uint8Array(contenido);
    nuevo[63] = 99; // user_version
    return [await cifrado.cifrar(ajeno, contenido), await cifrado.cifrar(window.claves, nuevo), new TextEncoder().encode("basura")].map((x) => Array.from(x));
  }, "99999999-2222-4333-8444-555555555555");
  for (const [i, bytes] of malos.entries()) await drive.llamar("subir", `gestor_${String(i).repeat(32)}_00000001_2026-12-23T10-00-00Z.gop`, Buffer.from(bytes).toString("base64"));

  const r = await sinc(b);
  expect(r.avisos.sort()).toEqual(["archivo-invalido", "archivo-invalido", "otra-optica", "version-nueva"]);
  expect(r.cambio).toBe(true);
  expect(total(await foto(b))).toBe(3);
  // El dueño del dañado vuelve a subir uno bueno.
  expect(await sinc(a)).toMatchObject({ subido: true });
  await sinc(b);
  expect(total(await foto(b))).toBe(12);

  const antes = await huella(b);
  for (const [bytes, codigo] of [[malos[0], "otra-optica"], [malos[1], "version-nueva"], [malos[2], "archivo-invalido"]] as const)
    expect(await importar(b, bytes!)).toEqual({ error: codigo });
  expect(await huella(b)).toBe(antes);
});

test("dos dispositivos migrados desde la misma base versión 1 no inventan conflictos", async ({ navegador }) => {
  const drive = new DriveFalso();
  const igual = crypto.randomUUID();
  const distinto = crypto.randomUUID();
  const cobro = crypto.randomUUID();
  const paginas: Page[] = [];
  let codigo = "";
  let archivo: number[] = [];
  let v1: number[] = [];
  for (const [nombre, telefonoDistinto] of [["celular", "v1 celular"], ["compu", "v1 compu"]] as const) {
    const p = await conBase(await navegador(nombre));
    await p.evaluate(async () => {
      window.base = await window.prueba.abrirBase([window.prueba.MIGRACIONES[0]!]);
    });
    await paciente(p, igual);
    await paciente(p, distinto, NOMBRE, telefonoDistinto);
    await pago(p, igual, 500, cobro);
    v1 = await p.evaluate(async () => Array.from(await window.base.exportar()));
    await p.evaluate(() => window.base.cerrar());
    expect(await abrir(p)).toBe("abierta");
    await conectarDrive(p, drive);
    if (!codigo)
      ({ codigo, archivo } = await p.evaluate(async (optica) => {
        const r = await window.prueba.cifrado.crearClaves("contraseña ficticia", optica);
        window.claves = r.claves;
        return { codigo: r.codigoRecuperacion, archivo: Array.from(await window.prueba.respaldo.exportarArchivo(window.base, window.claves)) };
      }, OPTICA));
    else await abrirClaves(p, archivo, codigo);
    paginas.push(p);
  }
  const [a, b] = paginas as [Page, Page];
  await editar(a, igual, { telefono: "editado tras migrar" });
  await sinc(a);
  // Solo pregunta por lo que de verdad ya era distinto en la versión 1.
  const r = await sinc(b);
  expect(r.situacion).toBe("ambos");
  expect(r.conflictos.map((x) => x.opciones.map((o) => o.valor))).toEqual([["v1 celular", "v1 compu"]]);
  await sinc(b, elegir(r.conflictos, "v1 compu"));
  await sincronizarTodos([a, b]);
  expect(await foto(a)).toEqual(await foto(b));
  expect((await nombreDe(a, igual))[1]).toBe("editado tras migrar");
  expect((await nombreDe(a, distinto))[1]).toBe("v1 compu");
  expect(total(await foto(a))).toBe(500);

  // Un archivo que quedó en versión 1 se puede importar las veces que sea sin ensuciar el historial.
  const viejo = await a.evaluate(async (v1) => Array.from(await window.prueba.cifrado.cifrar(window.claves, new Uint8Array(v1))), v1);
  const antes = await foto(a);
  for (let i = 0; i < 2; i++) expect(await importar(a, viejo)).toEqual({ cambio: false, conflictos: [] });
  expect(await foto(a)).toEqual(antes);
});

test("toda escritura de paciente queda marcada", async ({ navegador }) => {
  const p = await conBase(await navegador());
  await abrir(p);
  const r = await p.evaluate(async () => {
    const { sql, CAMPOS } = window.prueba;
    const { db } = window.base;
    const numero = async () => Number(((await db.values(sql`SELECT coalesce(max(numero), 0) FROM version`)) as unknown as number[][])[0]![0]);
    const marcas = async () => (await db.values(sql`SELECT clave, numero FROM marca ORDER BY clave`)) as unknown as [string, number][];
    const columnas = ((await db.values(sql`SELECT name FROM pragma_table_info('paciente') WHERE name <> 'id'`)) as unknown as string[][]).map((f) => f[0]);
    await db.run(sql`INSERT INTO paciente VALUES ('p', 'Uno Ficticio', '1')`);
    const alta = await marcas();
    // El OR IGNORE de la sentencia no debe impedir que se actualice la marca.
    await db.run(sql`UPDATE OR IGNORE paciente SET telefono = '2'`);
    await db.run(sql`INSERT INTO paciente VALUES ('p', 'Dos Ficticio', '2') ON CONFLICT (id) DO UPDATE SET nombre = excluded.nombre`);
    const cambios = await marcas();
    const antes = await numero();
    await db.run(sql`UPDATE paciente SET nombre = nombre`);
    const prohibidas: string[] = [];
    for (const q of [sql`UPDATE paciente SET id = 'q'`, sql`DELETE FROM paciente`]) prohibidas.push(await db.run(q).then(() => "permitida", () => "rechazada"));
    return { columnas, campos: [...CAMPOS], alta, cambios, sinCambio: (await numero()) - antes, prohibidas };
  });
  expect(r.columnas).toEqual(r.campos);
  expect(r.alta).toEqual([["paciente/p/nombre", 1], ["paciente/p/telefono", 1]]);
  expect(r.cambios).toEqual([["paciente/p/nombre", 3], ["paciente/p/telefono", 2]]);
  expect(r.sinCambio).toBe(0);
  expect(r.prohibidas).toEqual(["rechazada", "rechazada"]);
});

test("la contraseña nueva llega a los demás y no vuelve a subirse la anterior", async ({ navegador }) => {
  const drive = new DriveFalso();
  const [a, b] = (await equipo(navegador, drive, ["celular", "compu"])).paginas as [Page, Page];
  await paciente(a);
  await sincronizarTodos([a, b]);
  await a.evaluate(async (actual) => {
    window.claves = await window.prueba.respaldo.cambiarContrasenaRespaldo({ base: window.base, claves: window.claves, actual: { contrasena: actual }, nueva: "contraseña nueva ficticia" });
  }, CLAVE);
  await sinc(a);
  await pago(b, await paciente(b), 1); // b sigue con las claves de antes en memoria
  expect(await sinc(b)).toMatchObject({ conflictos: [], avisos: [], cambio: true, subido: true });

  const deB = drive.de(await identidad(b)).at(-1)![1].bytes;
  const abre = (contrasena: string) =>
    a.evaluate(
      async ({ archivo, contrasena }) => window.prueba.cifrado.abrirRespaldo(new Uint8Array(archivo), { contrasena }).then(() => true, () => false),
      { archivo: Array.from(deB), contrasena },
    );
  expect(await abre("contraseña nueva ficticia")).toBe(true);
  expect(await abre(CLAVE)).toBe(false);
});

/** mulberry32: la misma semilla repite la misma historia. */
function azar(semilla: number) {
  return () => {
    let t = (semilla += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * "Deshacer" vuelve este dispositivo a una copia local anterior. Un pago que ya había llegado a Drive
 * (o que otro dispositivo tiene) regresa al sincronizar; solo puede desaparecer el que nunca salió.
 */
test("historia al azar entre tres dispositivos: convergen y ningún pago confirmado falta ni sobra", async ({ navegador }) => {
  test.setTimeout(240_000);
  const SEMILLA = 20261223;
  const PASOS = 300;
  const al = azar(SEMILLA);
  const uno = <T>(lista: T[]) => lista[Math.floor(al() * lista.length)]!;
  const drive = new DriveFalso();
  const { paginas } = await equipo(navegador, drive);
  const capturados = new Map<string, number>();
  const confirmados = new Set<string>();
  const hechos = { pagos: 0, cortes: 0, deshacer: 0, conflictos: 0 };
  const ids = async (p: Page) => (await foto(p)).pagos.map((f) => String(f[0]));

  const sincronizar = async (p: Page, resolver: boolean) => {
    let r = await sinc(p);
    if (r.conflictos.length && resolver) {
      hechos.conflictos += r.conflictos.length;
      const enOrden = [...r.conflictos].sort((x, y) => (x.clave < y.clave ? -1 : 1));
      r = await sinc(p, Object.fromEntries(enOrden.map((x) => [x.id, uno(x.opciones).valor])));
      expect(r.conflictos).toEqual([]);
    }
    if (r.subido) for (const id of await ids(p)) confirmados.add(id);
    return r;
  };

  try {
    for (let paso = 0; paso < PASOS; paso++) {
      const p = uno(paginas);
      const dado = al();
      const pacientes = (await foto(p)).pacientes.map((f) => String(f[0]));
      if (dado < 0.08 || !pacientes.length) await paciente(p, `p${String(paso).padStart(3, "0")}`);
      else if (dado < 0.43) {
        const centavos = 1 + Math.floor(al() * 100_000);
        capturados.set(await pago(p, uno(pacientes), centavos), centavos);
        hechos.pagos++;
      } else if (dado < 0.63) await editar(p, uno(pacientes), al() < 0.5 ? { telefono: `t${paso}` } : { nombre: `Editado Ficticio ${paso}` });
      else if (dado < 0.87) await sincronizar(p, al() < 0.6);
      else if (dado < 0.95) {
        const [op, como] = uno([["listar", "error"], ["descargar", "error"], ["subir", "cortar"], ["subir", "error"]] as const);
        drive.fallas = { [op]: como };
        // Con datos sin cambios puede no llegar a la operación que falla.
        await sincronizar(p, false).catch((e: Error) => expect(e.message).toMatch(/sin red|se cortó/));
        drive.fallas = {};
        hechos.cortes++;
      } else {
        const lista = await copias(p);
        if (lista.length) {
          await deshacer(p, uno(lista));
          hechos.deshacer++;
        }
      }
    }

    const vivos = new Set((await Promise.all(paginas.map(ids))).flat());
    let quieto = false;
    for (let ronda = 0; ronda < 6 && !quieto; ronda++) {
      quieto = true;
      for (const p of paginas) {
        const r = await sincronizar(p, true);
        quieto &&= !r.cambio && !r.subido;
      }
    }
    expect(quieto).toBe(true);

    const final = await foto(paginas[0]!);
    for (const p of paginas.slice(1)) expect(await foto(p)).toEqual(final);
    const finales = new Set(final.pagos.map((f) => String(f[0])));
    expect(finales.size).toBe(final.pagos.length);
    expect([...confirmados, ...vivos].filter((id) => !finales.has(id))).toEqual([]);
    for (const f of final.pagos) expect(f[2]).toBe(capturados.get(String(f[0])));
    expect(total(final)).toBe([...finales].reduce((t, id) => t + capturados.get(id)!, 0));
    for (const [que, cuantos] of Object.entries(hechos)) expect(cuantos, que).toBeGreaterThan(0);
    console.log(`semilla ${SEMILLA}: ${JSON.stringify(hechos)}; capturados ${capturados.size}, finales ${finales.size}`);
    drive.comprobarPrivacidad();
  } catch (e) {
    console.log(`FALLÓ con la semilla ${SEMILLA}: ${JSON.stringify(hechos)}`);
    throw e;
  }
});
