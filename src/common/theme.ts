/** Defined in public/theme.js, so the theme is applied before the first paint. */
export type Theme = "auto" | "light" | "dark";

declare global {
  interface Window { theme: { get: () => Theme; set: (choice: Theme) => void; apply: () => void } }
}

export const THEMES = [
  { value: "auto", label: "Automático" },
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
];
