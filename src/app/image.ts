import { paletteFromPixels, type Palette } from "../shared/palette";

export type LoadedLogo = { image: HTMLImageElement; width: number; height: number; palette: Palette | null; light: boolean };

const makeCanvas = (width: number, height: number) => {
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  return { c, x: c.getContext("2d", { willReadFrequently: true })! };
};

export async function readLogo(file: File): Promise<LoadedLogo> {
  if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) throw new Error("Sube una imagen PNG, JPG, WebP o SVG");
  if (file.size > 10 * 1024 * 1024) throw new Error("La imagen pesa más de 10 MB");
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try { await image.decode(); } catch { throw new Error("No se pudo leer la imagen"); }
  // An SVG without dimensions arrives as 0.
  const w = image.naturalWidth || 480, h = image.naturalHeight || 200;
  const scale = Math.min(480 / w, 200 / h, file.type.includes("svg") ? Infinity : 1);
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
  const { x } = makeCanvas(width, height);
  x.drawImage(image, 0, 0, width, height);
  const { data } = x.getImageData(0, 0, width, height);
  let visible = 0, brightness = 0, transparent = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) { transparent++; continue; }
    visible++;
    brightness += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
  }
  if (!visible) throw new Error("La imagen está vacía");
  return { image, width, height, palette: paletteFromPixels(data), light: transparent > 0 && brightness / visible > 215 };
}

const toBase64 = (c: HTMLCanvasElement) => c.toDataURL("image/png").split(",")[1]!;

/** A light logo without background is painted over the primary color so it can be seen. */
export function prepareLogo(l: LoadedLogo, primary: string) {
  const margin = l.light ? 20 : 0;
  const a = makeCanvas(l.width + margin * 2, l.height + margin * 2);
  if (l.light) { a.x.fillStyle = primary; a.x.fillRect(0, 0, a.c.width, a.c.height); }
  a.x.drawImage(l.image, margin, margin, l.width, l.height);

  const b = makeCanvas(512, 512);
  b.x.fillStyle = l.light ? primary : "#FFFFFF";
  b.x.fillRect(0, 0, 512, 512);
  const e = Math.min(360 / l.width, 360 / l.height);
  b.x.drawImage(l.image, 256 - (l.width * e) / 2, 256 - (l.height * e) / 2, l.width * e, l.height * e);
  return { logo: toBase64(a.c), icono: toBase64(b.c) };
}
