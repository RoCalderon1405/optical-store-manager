/** Turns the file the person picks into the stored logo. The file itself is never stored or shown as markup. */
import { paletteFromPixels } from "../../../shared/palette";
import type { Logo } from "../domain";

const MAX_WIDTH = 480, MAX_HEIGHT = 200;

export async function readLogo(file: File) {
  if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) throw new Error("Sube una imagen PNG, JPG, WebP o SVG");
  if (file.size > 10 * 1024 * 1024) throw new Error("La imagen pesa más de 10 MB");
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
  } catch {
    throw new Error("No se pudo leer la imagen");
  } finally {
    URL.revokeObjectURL(url);
  }
  // An SVG without dimensions arrives as 0.
  const w = image.naturalWidth || MAX_WIDTH, h = image.naturalHeight || MAX_HEIGHT;
  // Only vectors are enlarged.
  const scale = Math.min(MAX_WIDTH / w, MAX_HEIGHT / h, file.type.includes("svg") ? Infinity : 1);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const x = canvas.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = x.getImageData(0, 0, canvas.width, canvas.height);
  let visible = 0, brightness = 0, transparent = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) { transparent++; continue; }
    visible++;
    brightness += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
  }
  if (!visible) throw new Error("La imagen está vacía");
  // With its own background it reads anywhere; without one, it depends on how bright it is.
  const mean = brightness / visible;
  const tone: Logo["tone"] = !transparent ? "any" : mean > 215 ? "light" : mean < 160 ? "dark" : "any";
  return { logo: { png: canvas.toDataURL("image/png").split(",")[1]!, tone }, palette: paletteFromPixels(data) };
}
