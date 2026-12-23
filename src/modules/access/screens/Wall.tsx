import type { ReactNode } from "react";

/** Six frame shapes drawn on a 200x80 box, each with the height of its lowest point so it rests on the shelf. */
const SHAPES: [number, ReactNode][] = [
  [73, <><circle cx="52" cy="42" r="31" /><circle cx="148" cy="42" r="31" /><path d="M83 38q17-14 34 0M21 36L6 30M179 36l15-6" /></>],
  [66, <><rect x="16" y="16" width="70" height="50" rx="13" /><rect x="114" y="16" width="70" height="50" rx="13" /><path d="M86 34q14-9 28 0M16 28L4 25M184 28l12-3" /></>],
  [68, <path d="M14 18q38-12 74 2q2 48-34 48q-36 0-40-50zM186 18q-38-12-74 2q-2 48 34 48q36 0 40-50zM88 27q12-7 24 0M88 18h24M14 22L4 22M186 22h10" />],
  [66, <path d="M8 12q42 0 78 12q2 42-32 42q-36 0-38-34zM192 12q-42 0-78 12q-2 42 32 42q36 0 38-34zM86 32q14-9 28 0" />],
  [66, <path d="M34 14h38l14 17v14l-14 21H34L18 45V31zM166 14h-38l-14 17v14l14 21h38l16-21V31zM86 36q14-8 28 0M18 34L5 28M182 34l13-6" />],
  [66, <path d="M16 20h70v18q0 28-35 28t-35-28zM184 20h-70v18q0 28 35 28t35-28zM86 30q14-8 28 0M16 24L4 22M184 24l12-2" />],
];
/** Quiet tones made from the store colours and greys, so they never clash with a logo. */
const TONES = [
  "var(--primario)",
  "color-mix(in srgb, var(--acento) 55%, var(--gris))",
  "var(--acento)",
  "color-mix(in srgb, var(--primario) 45%, var(--gris))",
  "var(--gris)",
  "color-mix(in srgb, var(--primario) 60%, var(--tinta))",
];
const COLUMN = 214, ROW = 150, SHELF = 143, SCALE = 0.84, STROKE = 7;

/** The display wall behind the lens: decoration only. A tile of 3 shelves of 6 frames, repeated. */
export function Wall() {
  return (
    <div className="access-wall" aria-hidden="true">
      <svg focusable="false">
        <pattern id="access-shelves" patternUnits="userSpaceOnUse" x="50%" y="10" width={6 * COLUMN} height={3 * ROW}>
          {[0, 1, 2].map((row) => (
            <g key={row}>
              <rect y={row * ROW + SHELF} width={6 * COLUMN} height={ROW - SHELF} style={{ fill: "var(--solido)", opacity: 0.55 }} />
              {[0, 1, 2, 3, 4, 5].map((column) => {
                const [bottom, shape] = SHAPES[(row * 2 + column * 5) % 6]!;
                const x = column * COLUMN + (COLUMN - 200 * SCALE) / 2;
                const y = row * ROW + SHELF - (bottom + STROKE / 2) * SCALE;
                return (
                  <g key={column} transform={`translate(${x} ${y}) scale(${SCALE})`} strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round"
                    style={{ stroke: TONES[(row * 2 + column) % 6], fill: "color-mix(in srgb, var(--acento) 10%, transparent)" }}>
                    {shape}
                  </g>
                );
              })}
            </g>
          ))}
        </pattern>
        <rect width="100%" height="100%" fill="url(#access-shelves)" />
      </svg>
    </div>
  );
}
