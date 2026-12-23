export type Palette = { primary: string; accent: string };

/** For logos without color (white, black or gray). */
export const READY_PALETTES: (Palette & { name: string })[] = [
  { name: "Marino", primary: "#0E2A56", accent: "#1470C0" },
  { name: "Grafito", primary: "#1F2937", accent: "#4B5563" },
  { name: "Bosque", primary: "#1E4D3B", accent: "#2F7A5B" },
  { name: "Vino", primary: "#5B1A2E", accent: "#A23B55" },
  { name: "Terracota", primary: "#7A3419", accent: "#B0532B" },
];

/** The app's light background; colored text must be readable on it and on white. */
export const BACKGROUND = "#F6F7F9";
export const MIN_CONTRAST = 4.5;
export const isColor = (c: string) => /^#[0-9a-f]{6}$/i.test(c);

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();

function luminance(hex: string) {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Darkens the color, without changing its hue, until it reads on a light background and with white text on top. */
export function makeReadable(hex: string) {
  let rgb = toRgb(hex);
  while (contrast(toHex(rgb), BACKGROUND) < MIN_CONTRAST) rgb = rgb.map((v) => v * 0.95) as Rgb;
  return toHex(rgb);
}

export const isReadable = (hex: string) => isColor(hex) && contrast(hex, BACKGROUND) >= MIN_CONTRAST;

/** The lightest surface of the dark theme: what reads on it reads on the darker ones too. */
export const DARK_BACKGROUND = "#1D222B";

/** Counterpart of makeReadable: lightens the color, without changing its hue, until it stands out on the dark theme. */
export function makeReadableOnDark(hex: string, min = MIN_CONTRAST) {
  let rgb = toRgb(hex);
  while (contrast(toHex(rgb), DARK_BACKGROUND) < min) {
    const max = Math.max(...rgb);
    // Brighten first, which keeps the saturation; then mix with white, short of full intensity so it does not glare.
    rgb = rgb.map((v) => (max > 0 && max < 219.5 ? v * Math.min(1.03, 220 / max) : v + (255 - v) * 0.03)) as Rgb;
  }
  return toHex(rgb);
}

/**
 * Proposes colors from the logo's RGBA pixels. Returns null if the logo has no
 * color of its own; READY_PALETTES are offered then.
 */
export function paletteFromPixels(px: ArrayLike<number>): Palette | null {
  const buckets = Array.from({ length: 24 }, () => ({ n: 0, r: 0, g: 0, b: 0 }));
  let visible = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    const r = px[i]!, g = px[i + 1]!, b = px[i + 2]!;
    if (px[i + 3]! < 128) continue;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (max > 245 && d < 12) continue; // white background
    visible++;
    if (d < 25 || d / max < 0.18) continue; // gray
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const bucket = buckets[Math.floor(h * 4) % 24]!;
    bucket.n++; bucket.r += r; bucket.g += g; bucket.b += b;
  }
  const ranked = buckets.filter((g) => g.n > 0 && g.n >= visible * 0.03).sort((a, b) => b.n - a.n);
  const colors = ranked.slice(0, 2).map((g) => makeReadable(toHex([g.r / g.n, g.g / g.n, g.b / g.n])));
  if (!colors[0]) return null;
  // The darkest one leads: it gives sober buttons and leaves the vivid one as accent.
  const [primary, accent] = [...colors].sort((a, b) => luminance(a) - luminance(b));
  return { primary: primary!, accent: accent ?? primary! };
}
