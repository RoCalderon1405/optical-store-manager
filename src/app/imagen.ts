import { paletaDesdePixeles, type Paleta } from "../shared/paleta";

export type LogoLeido = { imagen: HTMLImageElement; ancho: number; alto: number; paleta: Paleta | null; claro: boolean };

const lienzo = (ancho: number, alto: number) => {
  const c = document.createElement("canvas");
  c.width = ancho; c.height = alto;
  return { c, x: c.getContext("2d", { willReadFrequently: true })! };
};

export async function leerLogo(archivo: File): Promise<LogoLeido> {
  if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(archivo.type)) throw new Error("Sube una imagen PNG, JPG, WebP o SVG");
  if (archivo.size > 10 * 1024 * 1024) throw new Error("La imagen pesa más de 10 MB");
  const imagen = new Image();
  imagen.src = URL.createObjectURL(archivo);
  try { await imagen.decode(); } catch { throw new Error("No se pudo leer la imagen"); }
  // Un SVG sin medidas llega como 0.
  const w = imagen.naturalWidth || 480, h = imagen.naturalHeight || 200;
  const escala = Math.min(480 / w, 200 / h, archivo.type.includes("svg") ? Infinity : 1);
  const ancho = Math.max(1, Math.round(w * escala)), alto = Math.max(1, Math.round(h * escala));
  const { x } = lienzo(ancho, alto);
  x.drawImage(imagen, 0, 0, ancho, alto);
  const { data } = x.getImageData(0, 0, ancho, alto);
  let visibles = 0, luz = 0, transparentes = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) { transparentes++; continue; }
    visibles++;
    luz += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
  }
  if (!visibles) throw new Error("La imagen está vacía");
  return { imagen, ancho, alto, paleta: paletaDesdePixeles(data), claro: transparentes > 0 && luz / visibles > 215 };
}

const aBase64 = (c: HTMLCanvasElement) => c.toDataURL("image/png").split(",")[1]!;

/** Un logo claro sin fondo se pinta sobre el color principal para que se vea. */
export function prepararLogo(l: LogoLeido, primario: string) {
  const margen = l.claro ? 20 : 0;
  const a = lienzo(l.ancho + margen * 2, l.alto + margen * 2);
  if (l.claro) { a.x.fillStyle = primario; a.x.fillRect(0, 0, a.c.width, a.c.height); }
  a.x.drawImage(l.imagen, margen, margen, l.ancho, l.alto);

  const b = lienzo(512, 512);
  b.x.fillStyle = l.claro ? primario : "#FFFFFF";
  b.x.fillRect(0, 0, 512, 512);
  const e = Math.min(360 / l.ancho, 360 / l.alto);
  b.x.drawImage(l.imagen, 256 - (l.ancho * e) / 2, 256 - (l.alto * e) / 2, l.ancho * e, l.alto * e);
  return { logo: aBase64(a.c), icono: aBase64(b.c) };
}
