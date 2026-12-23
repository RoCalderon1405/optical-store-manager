export type Paleta = { primario: string; acento: string };

/** Para logos sin color (blanco, negro o gris). */
export const PALETAS_LISTAS: (Paleta & { nombre: string })[] = [
  { nombre: "Marino", primario: "#0E2A56", acento: "#1470C0" },
  { nombre: "Grafito", primario: "#1F2937", acento: "#4B5563" },
  { nombre: "Bosque", primario: "#1E4D3B", acento: "#2F7A5B" },
  { nombre: "Vino", primario: "#5B1A2E", acento: "#A23B55" },
  { nombre: "Terracota", primario: "#7A3419", acento: "#B0532B" },
];

/** Fondo claro de la app; el texto de color debe leerse sobre él y sobre blanco. */
export const FONDO = "#F6F7F9";
export const CONTRASTE_MINIMO = 4.5;
export const esColor = (c: string) => /^#[0-9a-f]{6}$/i.test(c);

type Rgb = [number, number, number];
const aRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const aHex = (rgb: Rgb) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();

function luminancia(hex: string) {
  const [r, g, b] = aRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a: string, b: string) {
  const [x, y] = [luminancia(a), luminancia(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Oscurece el color, sin cambiar su tono, hasta que se lea sobre fondo claro y con texto blanco encima. */
export function hacerLegible(hex: string) {
  let rgb = aRgb(hex);
  while (contraste(aHex(rgb), FONDO) < CONTRASTE_MINIMO) rgb = rgb.map((v) => v * 0.95) as Rgb;
  return aHex(rgb);
}

export const esLegible = (hex: string) => esColor(hex) && contraste(hex, FONDO) >= CONTRASTE_MINIMO;

/**
 * Propone colores a partir de los píxeles RGBA del logo. Devuelve null si el logo
 * no tiene color propio; entonces se ofrecen PALETAS_LISTAS.
 */
export function paletaDesdePixeles(px: ArrayLike<number>): Paleta | null {
  const grupos = Array.from({ length: 24 }, () => ({ n: 0, r: 0, g: 0, b: 0 }));
  let visibles = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    const r = px[i]!, g = px[i + 1]!, b = px[i + 2]!;
    if (px[i + 3]! < 128) continue;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (max > 245 && d < 12) continue; // fondo blanco
    visibles++;
    if (d < 25 || d / max < 0.18) continue; // gris
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const grupo = grupos[Math.floor(h * 4) % 24]!;
    grupo.n++; grupo.r += r; grupo.g += g; grupo.b += b;
  }
  const orden = grupos.filter((g) => g.n > 0 && g.n >= visibles * 0.03).sort((a, b) => b.n - a.n);
  const colores = orden.slice(0, 2).map((g) => hacerLegible(aHex([g.r / g.n, g.g / g.n, g.b / g.n])));
  if (!colores[0]) return null;
  // El más oscuro manda: da botones sobrios y deja el vivo como acento.
  const [primario, acento] = [...colores].sort((a, b) => luminancia(a) - luminancia(b));
  return { primario: primario!, acento: acento ?? primario! };
}
