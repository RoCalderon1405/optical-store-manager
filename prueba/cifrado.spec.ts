/** El respaldo cifrado en Edge real: WebCrypto y la base de verdad. Solo datos ficticios. */
import { expect, type Page } from "@playwright/test";
import type { Keys, Secret } from "../src/core/encryption/encryption";
import { abrir, conBase, estado, huella, sembrar, test } from "./ayuda";

const OPTICA = "11111111-2222-4333-8444-555555555555";
const OTRA = "99999999-2222-4333-8444-555555555555";
const CLAVE = "contraseña ficticia árbol";
const NOMBRE = "Persona Ficticia Cifrada";

declare global {
  interface Window {
    claves: Keys;
  }
}

async function dispositivo(contexto: Parameters<typeof conBase>[0], paciente?: string) {
  const pagina = await conBase(contexto);
  expect(await abrir(pagina)).toBe("abierta");
  if (paciente) await sembrar(pagina, paciente);
  return pagina;
}

/** Crea las claves en la página y devuelve el código de recuperación. */
const crear = (p: Page, contrasena = CLAVE, optica = OPTICA) =>
  p.evaluate(
    async ([contrasena, optica]) => {
      const r = await window.prueba.encryption.createKeys(contrasena!, optica!);
      window.claves = r.keys;
      return r.recoveryCode;
    },
    [contrasena, optica],
  );

/** Los archivos viajan entre páginas como arreglos de números. */
const respaldar = (p: Page) =>
  p.evaluate(async () => Array.from(await window.prueba.encryption.encrypt(window.claves, await window.base.exportBytes())));

/** Lo que hará la app: abrir el archivo y solo entonces reemplazar. Devuelve "restaurado" o el código de error. */
const restaurar = (p: Page, archivo: number[], secreto: Secret, optica?: string) =>
  p.evaluate(
    async ({ archivo, secreto, optica }) => {
      try {
        const r = await window.prueba.encryption.openBackup(new Uint8Array(archivo), secreto, optica);
        await window.base.replace(r.content);
        window.claves = r.keys;
        return "restaurado";
      } catch (e) {
        return (e as { code?: string }).code ?? String(e);
      }
    },
    { archivo, secreto, optica },
  );

const alterado = (archivo: number[], posicion: number) => archivo.map((b, i) => (i === posicion ? b ^ 1 : b));

test("el respaldo de un dispositivo se restaura en otro con la contraseña y con el código", async ({ navegador }) => {
  const origen = await dispositivo(await navegador("celular"), NOMBRE);
  const codigo = await crear(origen);
  expect(codigo).toMatch(/^([2-9A-HJ-NP-Z]{4}-){6}[2-9A-HJ-NP-Z]{4}$/);
  const archivo = await respaldar(origen);
  const esperado = await estado(origen);
  expect(esperado.pagos).toEqual(["15050|2026-12-23"]);

  const secretos: [string, Secret][] = [
    ["con-contrasena", { password: CLAVE }],
    ["con-codigo", { recoveryCode: codigo }],
  ];
  for (const [nombre, secreto] of secretos) {
    const destino = await dispositivo(await navegador(nombre));
    expect((await estado(destino)).pacientes).toEqual([]);
    expect(await restaurar(destino, archivo, secreto, OPTICA)).toBe("restaurado");
    expect(await estado(destino)).toEqual(esperado);
    // El dispositivo nuevo queda con claves que respaldan y conservan los dos accesos, sin ser legibles.
    const nuevo = await respaldar(destino);
    expect(await restaurar(destino, nuevo, { password: CLAVE })).toBe("restaurado");
    expect(await restaurar(destino, nuevo, { recoveryCode: codigo })).toBe("restaurado");
    expect(await destino.evaluate(() => window.claves.data.extractable)).toBe(false);
  }
  expect(await origen.evaluate(() => window.claves.data.extractable)).toBe(false);
});

test("un secreto equivocado o un archivo dañado, ajeno, nuevo o de otra óptica no cambia nada", async ({ navegador }) => {
  test.slow();
  const origen = await dispositivo(await navegador("origen"), NOMBRE);
  const codigo = await crear(origen);
  const archivo = await respaldar(origen);
  await crear(origen, CLAVE, OTRA);
  const deOtra = await respaldar(origen);

  const destino = await dispositivo(await navegador("destino"), "Se Queda Ficticia");
  const antes = await huella(destino);
  const bien: Secret = { password: CLAVE };
  const conCodigo: Secret = { recoveryCode: codigo };
  const probar = (a: number[], s: Secret = bien, optica?: string) => restaurar(destino, a, s, optica);

  expect(await probar(archivo, { password: "otra contraseña" })).toBe("secret");
  expect(await probar(archivo, { recoveryCode: "2222-2222-2222-2222-2222-2222-2222" })).toBe("secret");
  expect(await probar(deOtra, bien, OPTICA)).toBe("other-store");

  // [zona, posición, con contraseña, con código]
  const zonas: [string, number, string, string][] = [
    ["marca", 0, "invalid-file", "invalid-file"],
    ["versión, byte alto", 8, "newer-version", "newer-version"],
    ["versión, byte bajo", 9, "invalid-file", "invalid-file"],
    ["óptica", 10, "secret", "secret"],
    ["contraseña: iteraciones enormes", 26, "invalid-file", "invalid-file"],
    ["contraseña: iteraciones +1", 29, "secret", "invalid-file"],
    ["contraseña: sal", 30, "secret", "invalid-file"],
    ["contraseña: IV", 46, "secret", "invalid-file"],
    ["contraseña: clave cifrada", 58, "secret", "invalid-file"],
    ["código: iteraciones enormes", 106, "invalid-file", "invalid-file"],
    ["código: iteraciones +1", 109, "invalid-file", "secret"],
    ["código: sal", 110, "invalid-file", "secret"],
    ["código: IV", 126, "invalid-file", "secret"],
    ["código: clave cifrada", 138, "invalid-file", "secret"],
    ["IV del contenido", 186, "invalid-file", "invalid-file"],
    ["contenido", 198, "invalid-file", "invalid-file"],
    ["etiqueta", archivo.length - 1, "invalid-file", "invalid-file"],
  ];
  const obtenido: typeof zonas = [];
  for (const [zona, posicion] of zonas) {
    const malo = alterado(archivo, posicion);
    obtenido.push([zona, posicion, await probar(malo), await probar(malo, conCodigo)]);
  }
  expect(obtenido).toEqual(zonas);
  expect(await probar(alterado(archivo, 10), bien, OPTICA)).toBe("other-store");

  for (const largo of [0, 1, 8, 9, 10, 26, 100, 197, 213, 214, archivo.length - 1])
    expect([largo, await probar(archivo.slice(0, largo))]).toEqual([largo, "invalid-file"]);
  const ajeno = Array.from(new TextEncoder().encode("SQLite format 3 ".repeat(40)));
  expect(await probar(ajeno)).toBe("invalid-file");

  expect(await huella(destino)).toBe(antes);
  // Control: el mismo archivo, sin alterar, sí se restaura.
  expect(await probar(archivo, bien, OPTICA)).toBe("restaurado");
});

test("con las claves abiertas, descifrar rechaza otra óptica, otras claves y los mensajes no repiten secretos", async ({ navegador }) => {
  const pagina = await dispositivo(await navegador());
  const resultado = await pagina.evaluate(
    async ([clave, optica, otra]) => {
      const { createKeys, encrypt, decrypt, openBackup } = window.prueba.encryption;
      const contenido = new TextEncoder().encode("contenido ficticio");
      const [a, b, c] = await Promise.all([createKeys(clave!, optica!), createKeys(clave!, otra!), createKeys(clave!, optica!)]);
      const archivo = await encrypt(a.keys, contenido);
      const error = (p: Promise<unknown>) => p.then(() => "abrió", (e: { code: string; message: string }) => `${e.code}: ${e.message}`);
      return {
        propio: new TextDecoder().decode(await decrypt(a.keys, archivo)),
        errores: [
          await error(decrypt(b.keys, archivo)),
          await error(decrypt(c.keys, archivo)),
          await error(openBackup(archivo, { password: "secreto-equivocado" })),
          await error(openBackup(archivo, { recoveryCode: "codigo-equivocado" })),
        ],
        codigosDistintos: new Set([a, b, c].map((x) => x.recoveryCode)).size,
      };
    },
    [CLAVE, OPTICA, OTRA],
  );
  expect(resultado.propio).toBe("contenido ficticio");
  expect(resultado.errores.map((e) => e.split(":")[0])).toEqual(["other-store", "invalid-file", "secret", "secret"]);
  expect(resultado.errores.join()).not.toMatch(/equivocado|EQUIVOCADO/);
  expect(resultado.codigosDistintos).toBe(3);
});

test("el archivo no lleva datos en claro y cada cifrado es distinto", async ({ navegador }) => {
  const pagina = await dispositivo(await navegador(), NOMBRE);
  await pagina.evaluate(async () => {
    await window.base.db.update(window.prueba.patient).set({ phone: "449 123 9876" });
  });
  const codigo = await crear(pagina);
  const claro = Buffer.from(await pagina.evaluate(async () => Array.from(await window.base.exportBytes())));
  const uno = Buffer.from(await respaldar(pagina));
  const dos = Buffer.from(await respaldar(pagina));

  for (const dato of [NOMBRE, "449 123 9876", "SQLite format 3"]) {
    expect(claro.includes(dato), `la base sin cifrar contiene ${dato}`).toBe(true);
    expect(uno.includes(dato), `el respaldo no contiene ${dato}`).toBe(false);
  }
  for (const secreto of [CLAVE, codigo, codigo.replaceAll("-", "")]) expect(uno.includes(secreto)).toBe(false);

  // 600 000 iteraciones y una sal propia en cada envoltura.
  expect([uno.readUInt32BE(26), uno.readUInt32BE(106)]).toEqual([600_000, 600_000]);
  expect(uno.subarray(30, 46)).not.toEqual(uno.subarray(110, 126));

  expect(uno.subarray(186, 198)).not.toEqual(dos.subarray(186, 198));
  expect(uno.subarray(198)).not.toEqual(dos.subarray(198));
});

test("los acentos en NFC o NFD y el código en minúsculas y sin guiones abren igual", async ({ navegador }) => {
  const pagina = await dispositivo(await navegador(), NOMBRE);
  expect(CLAVE.normalize("NFD")).not.toBe(CLAVE.normalize("NFC"));
  for (const [alCrear, alAbrir] of [["NFD", "NFC"], ["NFC", "NFD"]] as const) {
    const codigo = await crear(pagina, CLAVE.normalize(alCrear));
    const archivo = await respaldar(pagina);
    expect(await restaurar(pagina, archivo, { password: CLAVE.normalize(alAbrir) })).toBe("restaurado");
    expect(await restaurar(pagina, archivo, { recoveryCode: codigo.toLowerCase().replaceAll("-", "") })).toBe("restaurado");
    expect(await restaurar(pagina, archivo, { recoveryCode: ` ${codigo.toLowerCase().replaceAll("-", " ")} ` })).toBe("restaurado");
  }
});

test("cambiar la contraseña reenvuelve la misma clave y los respaldos anteriores siguen abriendo", async ({ navegador }) => {
  const pagina = await dispositivo(await navegador(), NOMBRE);
  const codigo = await crear(pagina);
  const viejo = await respaldar(pagina);
  const NUEVA = "nueva contraseña ficticia";

  const cambio = await pagina.evaluate(
    async ([clave, nueva, codigo]) => {
      const { changePassword } = window.prueba.encryption;
      const antes = window.claves;
      const error = await changePassword(antes, { password: "no es" }, nueva!).then(() => "cambió", (e: { code: string }) => e.code);
      // Con la actual, y con el código para quien la olvidó.
      const conCodigo = await changePassword(antes, { recoveryCode: codigo! }, nueva!);
      window.claves = await changePassword(antes, { password: clave! }, nueva!);
      return { error, extraibles: [window.claves.data.extractable, conCodigo.data.extractable] };
    },
    [CLAVE, NUEVA, codigo],
  );
  expect(cambio).toEqual({ error: "secret", extraibles: [false, false] });
  const nuevo = await respaldar(pagina);

  expect(await restaurar(pagina, nuevo, { password: CLAVE })).toBe("secret");
  expect(await restaurar(pagina, nuevo, { password: NUEVA })).toBe("restaurado");
  expect(await restaurar(pagina, nuevo, { recoveryCode: codigo })).toBe("restaurado");
  expect(await restaurar(pagina, viejo, { password: NUEVA })).toBe("secret");
  expect(await restaurar(pagina, viejo, { password: CLAVE })).toBe("restaurado");
  expect(await restaurar(pagina, viejo, { recoveryCode: codigo })).toBe("restaurado");
  // La clave de datos no cambió: las claves nuevas abren el respaldo anterior.
  const largo = await pagina.evaluate(async (viejo) => (await window.prueba.encryption.decrypt(window.claves, new Uint8Array(viejo))).length, viejo);
  expect(largo).toBeGreaterThan(0);
});

test("tiempos con una base de unos 20 MB (informativo)", async ({ navegador }, info) => {
  test.slow();
  const pagina = await dispositivo(await navegador());
  const t = await pagina.evaluate(
    async ([clave, optica]) => {
      const { patient } = window.prueba;
      const { createKeys, encrypt, decrypt, openBackup } = window.prueba.encryption;
      await window.base.db.transaction(async (tx) => {
        for (let i = 0; i < 100; i++) await tx.insert(patient).values({ id: crypto.randomUUID(), name: "x".repeat(200_000), phone: "" });
      });
      const medir = async <T>(trabajo: () => Promise<T>) => {
        const inicio = performance.now();
        const valor = await trabajo();
        return { valor, ms: Math.round(performance.now() - inicio) };
      };
      const creadas = await medir(() => createKeys(clave!, optica!));
      const exportada = await medir(() => window.base.exportBytes());
      const cifrada = await medir(() => encrypt(creadas.valor.keys, exportada.valor));
      const descifrada = await medir(() => decrypt(creadas.valor.keys, cifrada.valor));
      // Un fallo de contraseña cuesta exactamente una derivación.
      const derivada = await medir(() => openBackup(cifrada.valor, { password: "no es" }).catch(() => null));
      return {
        MiB: +(exportada.valor.length / 1024 / 1024).toFixed(1),
        derivarMs: derivada.ms,
        crearClavesMs: creadas.ms,
        exportarMs: exportada.ms,
        cifrarMs: cifrada.ms,
        descifrarMs: descifrada.ms,
        igual: descifrada.valor.length === exportada.valor.length,
      };
    },
    [CLAVE, OPTICA],
  );
  expect(t.igual).toBe(true);
  expect(t.MiB).toBeGreaterThan(19);
  console.log(`[${info.project.name}] ${JSON.stringify(t)}`);
  await info.attach("tiempos", { body: JSON.stringify(t), contentType: "application/json" });
});
