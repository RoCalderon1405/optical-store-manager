import { StrictMode, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { paletteFromPixels as paletaDesdePixeles, READY_PALETTES as PALETAS_LISTAS, type Palette as Paleta } from "../src/shared/palette";
import { Contexto, DISENOS, Enlace, leerRuta, Logo, MARCAS, url, type Ruta } from "./comun";
import Agenda from "./d/agenda";
import Cine from "./d/cine";
import Editorial from "./d/editorial";
import Ficha from "./d/ficha";
import Mostrador from "./d/mostrador";
import Tablero from "./d/tablero";
import "./base.css";

const PROPUESTAS: Record<string, ComponentType> = { editorial: Editorial, mostrador: Mostrador, agenda: Agenda, ficha: Ficha, tablero: Tablero, cine: Cine };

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

function Inicio() {
  return (
    <main className="inicio">
      <Logo className="inicio-logo" />
      <h1>Seis formas de trabajar en el mostrador</h1>
      <p>Todas muestran los mismos pacientes ficticios, con fecha del miércoles 23 de diciembre de 2026. Ábrelas en el celular y en la computadora antes de elegir.</p>
      <ul>
        {DISENOS.map((d) => (
          <li key={d.id}>
            <h2><Enlace a={{ d: d.id, p: "tablero" }}>{d.nombre}</Enlace></h2>
            <p>{d.para}</p>
            <p className="limite">Límite: {d.limite}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}

function App() {
  const [ruta, setRuta] = useState<Ruta>(() => leerRuta(location.search));
  const [paleta, setPaleta] = useState<Paleta & { m: string }>();
  const [aviso, setAviso] = useState("");
  const reloj = useRef<number>(undefined);
  const marca = MARCAS.find((x) => x.id === ruta.m)!;

  const ir = useCallback((cambio: Partial<Ruta>, reemplazar = false) => {
    const nueva = { ...leerRuta(location.search), ...cambio };
    history[reemplazar ? "replaceState" : "pushState"](null, "", url(nueva));
    setRuta(leerRuta(location.search));
    setAviso("");
    if (cambio.p || cambio.d !== undefined) window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const volver = () => setRuta(leerRuta(location.search));
    addEventListener("popstate", volver);
    return () => removeEventListener("popstate", volver);
  }, []);

  useEffect(() => { void paletaDeLogo(marca.claro).then((p) => setPaleta({ ...p, m: marca.id })); }, [marca]);

  useEffect(() => {
    document.title = `${DISENOS.find((d) => d.id === ruta.d)?.nombre ?? "Propuestas de diseño"} · ${marca.nombre}`;
  }, [ruta.d, marca]);

  const valor = useMemo(() => ({
    ruta, ir,
    aviso: (t: string) => {
      setAviso(t);
      clearTimeout(reloj.current);
      reloj.current = window.setTimeout(() => setAviso(""), 3500);
    },
  }), [ruta, ir]);

  if (paleta?.m !== marca.id) return null;
  const Propuesta = ruta.d ? PROPUESTAS[ruta.d]! : null;
  return (
    <Contexto.Provider value={valor}>
      <div style={{ "--primario": paleta.primary, "--acento": paleta.accent } as React.CSSProperties}>
        <a className="saltar" href="#contenido">Saltar al contenido</a>
        <nav className="maqueta" aria-label="Controles de la maqueta">
          <Enlace a={{ d: null }} aria-current={ruta.d ? undefined : "page"}>Comparar</Enlace>
          {ruta.d && (
            <label>
              <span className="solo-lector">Diseño</span>
              <select name="diseno" value={ruta.d} onChange={(e) => ir({ d: e.target.value })}>
                {DISENOS.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
              </select>
            </label>
          )}
          <label>
            <span className="solo-lector">Marca</span>
            <select name="marca" value={ruta.m} onChange={(e) => ir({ m: e.target.value }, true)}>
              {MARCAS.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </select>
          </label>
        </nav>
        <div id="contenido" tabIndex={-1} data-pantalla={ruta.d ? ruta.p : "inicio"}>
          {Propuesta ? <Propuesta key={ruta.d} /> : <Inicio />}
        </div>
        <div className="aviso" role="status">{aviso && <p>{aviso}</p>}</div>
      </div>
    </Contexto.Provider>
  );
}

createRoot(document.getElementById("raiz")!).render(<StrictMode><App /></StrictMode>);
