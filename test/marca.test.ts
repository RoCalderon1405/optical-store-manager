import { beforeAll, describe, expect, it } from "vitest";
import { contraste, esLegible, FONDO, hacerLegible, PALETAS_LISTAS, paletaDesdePixeles } from "../src/shared/paleta";
import { edad, pacienteNuevo } from "../src/shared/validacion";
import { crearOptica, crearPersona, entrar, pedir } from "./ayuda";

const pintar = (...bloques: [number, number, number, number, number][]) =>
  bloques.flatMap(([n, ...rgba]) => Array.from({ length: n }, () => rgba).flat());

describe("paleta desde el logo", () => {
  it("toma los dos colores del logo de pluslens e ignora el fondo", () => {
    const p = paletaDesdePixeles(pintar([500, 255, 255, 255, 255], [300, 14, 42, 86, 255], [100, 22, 141, 242, 255], [200, 255, 0, 0, 0]))!;
    expect(p.primario).toBe("#0E2A56");
    expect(esLegible(p.acento)).toBe(true);
  });
  it.each([["blanco", 255], ["negro", 0], ["gris", 128]])("no inventa color para un logo %s", (_n, v) => {
    expect(paletaDesdePixeles(pintar([100, v, v, v, 255]))).toBeNull();
  });
  it("no se cae con una imagen transparente", () => expect(paletaDesdePixeles(pintar([50, 9, 9, 200, 0]))).toBeNull());
  it.each(["#FFFF00", "#00FF00", "#FFFFFF", "#FFC0CB", "#168DF2"])("vuelve legible %s", (c) => {
    const l = hacerLegible(c);
    expect(contraste(l, FONDO)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(l, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
  it("las paletas listas son legibles", () => {
    for (const p of PALETAS_LISTAS) expect([p.nombre, esLegible(p.primario), esLegible(p.acento)]).toEqual([p.nombre, true, true]);
  });
});

describe("validación", () => {
  it("limpia teléfonos mexicanos", () => {
    for (const t of ["449 123 4567", "+52 449-123-4567", "+52 1 449 123 4567"])
      expect(pacienteNuevo.parse({ nombre: "Ana Ruiz", telefono: t }).telefono).toBe("4491234567");
    expect(pacienteNuevo.safeParse({ nombre: "Ana Ruiz", telefono: "123" }).success).toBe(false);
  });
  it("calcula la edad alrededor del cumpleaños", () => {
    expect(edad("2008-12-23", "2026-12-22")).toBe(17);
    expect(edad("2008-12-22", "2026-12-22")).toBe(18);
  });
});

describe("marca de la óptica", () => {
  let cookie: string;
  const png = btoa("\x89PNG\r\n\x1a\n" + "x".repeat(20));

  beforeAll(async () => {
    await crearPersona((await crearOptica("marca", "")).id, "marca@example.com");
    cookie = await entrar("marca@example.com");
  });

  it("guarda logo y lo usa en el icono instalado", async () => {
    expect((await pedir("/api/optica/logo", { cookie, metodo: "PUT", cuerpo: { logo: png, icono: png } })).json.logoVersion).toBe(1);
    const logo = await pedir("/marca/marca/logo?v=1");
    expect([logo.status, logo.headers.get("content-type")]).toEqual([200, "image/png"]);
    const m = await pedir("/marca/marca/manifest.webmanifest");
    expect(m.json).toMatchObject({ name: "Óptica marca", icons: [{ src: "/marca/marca/icono?v=1" }] });
  });
  it("rechaza archivos que no son imagen y colores ilegibles", async () => {
    const html = btoa("<script>alert(1)</script>");
    expect((await pedir("/api/optica/logo", { cookie, metodo: "PUT", cuerpo: { logo: html, icono: png } })).status).toBe(400);
    expect((await pedir("/api/optica", { cookie, metodo: "PATCH", cuerpo: { colorPrimario: "#FFFF00" } })).status).toBe(400);
  });
  it("sube la versión del aviso solo cuando cambia el texto", async () => {
    const version = async (aviso: string) => {
      await pedir("/api/optica", { cookie, metodo: "PATCH", cuerpo: { aviso } });
      return (await pedir("/api/optica", { cookie })).json.avisoVersion;
    };
    expect([await version("Uno"), await version("Uno"), await version("Dos")]).toEqual([1, 1, 2]);
  });
  it("no guarda un aviso con espacios sin llenar", async () => {
    expect((await pedir("/api/optica", { cookie, metodo: "PATCH", cuerpo: { aviso: "Domicilio en [ESCRIBE TU DOMICILIO]" } })).status).toBe(400);
  });
  it("no expone datos internos de la óptica en público", async () => {
    expect(Object.keys((await pedir("/marca/marca/datos")).json).sort()).toEqual(["colorAcento", "colorPrimario", "logoVersion", "nombre", "slug"]);
  });
});
