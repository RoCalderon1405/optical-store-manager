import { makeReadableOnDark, type Palette } from "../shared/palette";

/** The variables common.css expects for the store colours, in both themes. */
export const storeColors = ({ primary, accent }: Palette) => ({
  "--primario-claro": primary,
  "--acento-claro": accent,
  "--primario-oscuro": makeReadableOnDark(primary),
  "--acento-oscuro": makeReadableOnDark(accent),
  // Solid areas keep white text and only need to stand out. Deeper than text, so the store colour stays recognisable.
  "--primario-solido": makeReadableOnDark(primary, 2.1),
});

/** On :root, so that dialogs and popups, which render outside the page, get the store colours too. */
export function applyStoreColors(palette: Palette) {
  for (const [name, value] of Object.entries(storeColors(palette))) document.documentElement.style.setProperty(name, value);
}
