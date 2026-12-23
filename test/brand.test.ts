import { beforeAll, describe, expect, it } from "vitest";
import { BACKGROUND, contrast, DARK_BACKGROUND, isReadable, makeReadable, makeReadableOnDark, paletteFromPixels, READY_PALETTES } from "../src/shared/palette";
import { age, patientNew } from "../src/shared/validation";
import { crearOptica, crearPersona, entrar, pedir } from "./ayuda";

const paint = (...blocks: [number, number, number, number, number][]) =>
  blocks.flatMap(([n, ...rgba]) => Array.from({ length: n }, () => rgba).flat());

describe("palette from the logo", () => {
  it("takes the two colors of the pluslens logo and ignores the background", () => {
    const p = paletteFromPixels(paint([500, 255, 255, 255, 255], [300, 14, 42, 86, 255], [100, 22, 141, 242, 255], [200, 255, 0, 0, 0]))!;
    expect(p.primary).toBe("#0E2A56");
    expect(isReadable(p.accent)).toBe(true);
  });
  it.each([["white", 255], ["black", 0], ["gray", 128]])("does not invent a color for a %s logo", (_n, v) => {
    expect(paletteFromPixels(paint([100, v, v, v, 255]))).toBeNull();
  });
  it("does not crash on a transparent image", () => expect(paletteFromPixels(paint([50, 9, 9, 200, 0]))).toBeNull());
  it.each(["#FFFF00", "#00FF00", "#FFFFFF", "#FFC0CB", "#168DF2"])("makes %s readable", (c) => {
    const l = makeReadable(c);
    expect(contrast(l, BACKGROUND)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(l, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
  it("the ready palettes are readable", () => {
    for (const p of READY_PALETTES) expect([p.name, isReadable(p.primary), isReadable(p.accent)]).toEqual([p.name, true, true]);
  });
});

describe("brand colors on the dark theme", () => {
  const readyColors = READY_PALETTES.flatMap((p) => [p.primary, p.accent]);
  // Black, very dark navy and saturated blue are the ones that need the most lightening.
  it.each([...readyColors, "#000000", "#000005", "#0000FF", "#0E2A56"])("makes %s readable as text", (c) => {
    expect(contrast(makeReadableOnDark(c), DARK_BACKGROUND)).toBeGreaterThanOrEqual(4.5);
  });
  it.each([...readyColors, "#000000", "#000005", "#0000FF"])("makes %s a solid area that stands out and takes white text", (c) => {
    const solid = makeReadableOnDark(c, 2.1);
    expect(contrast(solid, "#12151A")).toBeGreaterThanOrEqual(2.3); // the page of the dark theme
    expect(contrast(solid, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
  it("keeps the hue", () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(makeReadableOnDark("#0E2A56").slice(i, i + 2), 16)) as [number, number, number];
    // Navy has its green (42) 39% of the way from red (14) to blue (86).
    expect((g - r) / (b - r)).toBeCloseTo((42 - 14) / (86 - 14), 1);
  });
  it("leaves a color that already reads as it is", () => expect(makeReadableOnDark("#FFD54A")).toBe("#FFD54A"));
});

describe("validation", () => {
  it("cleans Mexican phone numbers", () => {
    for (const t of ["449 123 4567", "+52 449-123-4567", "+52 1 449 123 4567"])
      expect(patientNew.parse({ nombre: "Ana Ruiz", telefono: t }).telefono).toBe("4491234567");
    expect(patientNew.safeParse({ nombre: "Ana Ruiz", telefono: "123" }).success).toBe(false);
  });
  it("computes the age around the birthday", () => {
    expect(age("2008-12-23", "2026-12-22")).toBe(17);
    expect(age("2008-12-22", "2026-12-22")).toBe(18);
  });
});

describe("store brand", () => {
  let cookie: string;
  const png = btoa("\x89PNG\r\n\x1a\n" + "x".repeat(20));

  beforeAll(async () => {
    await crearPersona((await crearOptica("marca", "")).id, "marca@example.com");
    cookie = await entrar("marca@example.com");
  });

  it("saves the logo and uses it for the installed icon", async () => {
    expect((await pedir("/api/optica/logo", { cookie, metodo: "PUT", cuerpo: { logo: png, icono: png } })).json.logoVersion).toBe(1);
    const logo = await pedir("/marca/marca/logo?v=1");
    expect([logo.status, logo.headers.get("content-type")]).toEqual([200, "image/png"]);
    const m = await pedir("/marca/marca/manifest.webmanifest");
    expect(m.json).toMatchObject({ name: "Óptica marca", icons: [{ src: "/marca/marca/icono?v=1" }] });
  });
  it("rejects files that are not images and unreadable colors", async () => {
    const html = btoa("<script>alert(1)</script>");
    expect((await pedir("/api/optica/logo", { cookie, metodo: "PUT", cuerpo: { logo: html, icono: png } })).status).toBe(400);
    expect((await pedir("/api/optica", { cookie, metodo: "PATCH", cuerpo: { colorPrimario: "#FFFF00" } })).status).toBe(400);
  });
  it("bumps the notice version only when the text changes", async () => {
    const version = async (notice: string) => {
      await pedir("/api/optica", { cookie, metodo: "PATCH", cuerpo: { aviso: notice } });
      return (await pedir("/api/optica", { cookie })).json.avisoVersion;
    };
    expect([await version("Uno"), await version("Uno"), await version("Dos")]).toEqual([1, 1, 2]);
  });
  it("does not save a notice with unfilled blanks", async () => {
    expect((await pedir("/api/optica", { cookie, metodo: "PATCH", cuerpo: { aviso: "Domicilio en [ESCRIBE TU DOMICILIO]" } })).status).toBe(400);
  });
  it("does not expose internal store data publicly", async () => {
    expect(Object.keys((await pedir("/marca/marca/datos")).json).sort()).toEqual(["colorAcento", "colorPrimario", "logoVersion", "nombre", "slug"]);
  });
});
