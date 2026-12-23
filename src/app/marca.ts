import type { Marca } from "./api";

const CLAVE = "optica";

/** La óptica se recuerda para mostrar su marca antes de iniciar sesión. */
export function opticaRecordada() {
  const deUrl = new URLSearchParams(location.search).get("optica");
  if (deUrl && /^[a-z0-9-]+$/.test(deUrl)) localStorage.setItem(CLAVE, deUrl);
  return localStorage.getItem(CLAVE);
}

export function aplicarMarca(m: Marca, instalable = true) {
  const raiz = document.documentElement.style;
  raiz.setProperty("--primario", m.colorPrimario);
  raiz.setProperty("--acento", m.colorAcento);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", m.colorPrimario);
  document.title = m.nombre;
  if (m.logoVersion) {
    const icono = `/marca/${m.slug}/icono?v=${m.logoVersion}`;
    enlazar("icon", icono);
    enlazar("apple-touch-icon", icono);
  }
  if (instalable) {
    localStorage.setItem(CLAVE, m.slug);
    enlazar("manifest", `/marca/${m.slug}/manifest.webmanifest`);
  }
}

function enlazar(rel: string, href: string) {
  let el = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement("link");
    el.rel = rel;
    document.head.append(el);
  }
  if (el.getAttribute("href") !== href) el.href = href;
}
