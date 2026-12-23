import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Select } from "../src/common/Select";
import { clearNotices, notify, Toaster } from "../src/common/Toast";
import { makeReadableOnDark, paletteFromPixels as paletaDesdePixeles, READY_PALETTES as PALETAS_LISTAS, type Palette as Paleta } from "../src/shared/palette";
import { Contexto, leerRuta, MARCAS, url, type Ruta } from "./comun";
// Base styles first: the screen's own stylesheet has to win over them.
import "./base.css";
import "../src/common/common.css";
import Mostrador from "./d/mostrador";

/** Los colores salen de los píxeles del logo, igual que en la app. */
async function paletaDeLogo(src: string): Promise<Paleta> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const lienzo = document.createElement("canvas");
  lienzo.width = 400;
  lienzo.height = Math.round((400 * img.height) / img.width);
  const ctx = lienzo.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  return paletaDesdePixeles(ctx.getImageData(0, 0, lienzo.width, lienzo.height).data) ?? PALETAS_LISTAS[0]!;
}

/** Defined in index.html, so the theme is applied before the first paint. */
type Theme = "auto" | "light" | "dark";
declare global {
  interface Window { theme: { get: () => Theme; set: (choice: Theme) => void; apply: () => void } }
}

const THEMES = [
  { value: "auto", label: "Automático" },
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
];

function App() {
  const [ruta, setRuta] = useState<Ruta>(() => leerRuta(location.search));
  const [paleta, setPaleta] = useState<Paleta & { m: string }>();
  const [theme, setTheme] = useState(() => window.theme.get());
  const marca = MARCAS.find((x) => x.id === ruta.m)!;

  const ir = useCallback((cambio: Partial<Ruta>, reemplazar = false) => {
    const nueva = { ...leerRuta(location.search), ...cambio };
    history[reemplazar ? "replaceState" : "pushState"](null, "", url(nueva));
    setRuta(leerRuta(location.search));
    clearNotices();
    if (cambio.p) window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const volver = () => setRuta(leerRuta(location.search));
    addEventListener("popstate", volver);
    return () => removeEventListener("popstate", volver);
  }, []);

  useEffect(() => { void paletaDeLogo(marca.claro).then((p) => setPaleta({ ...p, m: marca.id })); }, [marca]);

  useEffect(() => { document.title = `Mostrador · ${marca.nombre}`; }, [marca]);

  // On :root, so that dialogs and popups, which render outside the page, get the store colours too.
  useLayoutEffect(() => {
    if (!paleta) return;
    const colors = {
      "--primario-claro": paleta.primary,
      "--acento-claro": paleta.accent,
      "--primario-oscuro": makeReadableOnDark(paleta.primary),
      "--acento-oscuro": makeReadableOnDark(paleta.accent),
      // Solid areas keep white text and only need to stand out. Deeper than text, so the store colour stays recognisable.
      "--primario-solido": makeReadableOnDark(paleta.primary, 2.1),
    };
    for (const [name, value] of Object.entries(colors)) document.documentElement.style.setProperty(name, value);
  }, [paleta]);

  // The header now has its colour: let the browser bar follow it.
  useEffect(() => { window.theme.apply(); }, [paleta]);

  const valor = useMemo(() => ({ ruta, ir, aviso: notify }), [ruta, ir]);

  if (paleta?.m !== marca.id) return null;
  return (
    <Contexto.Provider value={valor}>
      <a className="saltar" href="#contenido">Saltar al contenido</a>
      <nav className="maqueta" aria-label="Controles de la maqueta">
        <Select label="Marca" name="marca" value={ruta.m} options={MARCAS.map((m) => ({ value: m.id, label: m.nombre }))} onValueChange={(value) => ir({ m: value }, true)} />
        <Select label="Tema" name="tema" value={theme} options={THEMES} onValueChange={(value) => { window.theme.set(value as Theme); setTheme(value as Theme); }} />
      </nav>
      <div id="contenido" tabIndex={-1}>
        <Mostrador />
      </div>
      <Toaster />
    </Contexto.Provider>
  );
}

createRoot(document.getElementById("raiz")!).render(<StrictMode><App /></StrictMode>);
