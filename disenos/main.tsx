import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { makeReadableOnDark, paletteFromPixels as paletaDesdePixeles, READY_PALETTES as PALETAS_LISTAS, type Palette as Paleta } from "../src/shared/palette";
import { Contexto, leerRuta, MARCAS, url, type Ruta } from "./comun";
import Mostrador from "./d/mostrador";
import "./base.css";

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

function App() {
  const [ruta, setRuta] = useState<Ruta>(() => leerRuta(location.search));
  const [paleta, setPaleta] = useState<Paleta & { m: string }>();
  const [aviso, setAviso] = useState("");
  const [theme, setTheme] = useState(() => window.theme.get());
  const reloj = useRef<number>(undefined);
  const marca = MARCAS.find((x) => x.id === ruta.m)!;

  const ir = useCallback((cambio: Partial<Ruta>, reemplazar = false) => {
    const nueva = { ...leerRuta(location.search), ...cambio };
    history[reemplazar ? "replaceState" : "pushState"](null, "", url(nueva));
    setRuta(leerRuta(location.search));
    setAviso("");
    if (cambio.p) window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const volver = () => setRuta(leerRuta(location.search));
    addEventListener("popstate", volver);
    return () => removeEventListener("popstate", volver);
  }, []);

  useEffect(() => { void paletaDeLogo(marca.claro).then((p) => setPaleta({ ...p, m: marca.id })); }, [marca]);

  useEffect(() => { document.title = `Mostrador · ${marca.nombre}`; }, [marca]);

  // The header now has its colour: let the browser bar follow it.
  useEffect(() => { window.theme.apply(); }, [paleta]);

  const valor = useMemo(() => ({
    ruta, ir,
    aviso: (t: string) => {
      setAviso(t);
      clearTimeout(reloj.current);
      reloj.current = window.setTimeout(() => setAviso(""), 3500);
    },
  }), [ruta, ir]);

  if (paleta?.m !== marca.id) return null;
  const colores = {
    "--primario-claro": paleta.primary,
    "--acento-claro": paleta.accent,
    "--primario-oscuro": makeReadableOnDark(paleta.primary),
    "--acento-oscuro": makeReadableOnDark(paleta.accent),
    // Solid areas keep white text and only need to stand out. Deeper than text, so the store colour stays recognisable.
    "--primario-solido": makeReadableOnDark(paleta.primary, 2.1),
  } as React.CSSProperties;
  return (
    <Contexto.Provider value={valor}>
      <div className="marca" style={colores}>
        <a className="saltar" href="#contenido">Saltar al contenido</a>
        <nav className="maqueta" aria-label="Controles de la maqueta">
          <label>
            <span className="solo-lector">Marca</span>
            <select name="marca" value={ruta.m} onChange={(e) => ir({ m: e.target.value }, true)}>
              {MARCAS.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </select>
          </label>
          <label>
            <span className="solo-lector">Tema</span>
            <select name="tema" value={theme} onChange={(e) => { const next = e.target.value as Theme; window.theme.set(next); setTheme(next); }}>
              <option value="auto">Automático</option>
              <option value="light">Claro</option>
              <option value="dark">Oscuro</option>
            </select>
          </label>
        </nav>
        <div id="contenido" tabIndex={-1}>
          <Mostrador />
        </div>
        <div className="aviso" role="status">{aviso && <p>{aviso}</p>}</div>
      </div>
    </Contexto.Provider>
  );
}

createRoot(document.getElementById("raiz")!).render(<StrictMode><App /></StrictMode>);
