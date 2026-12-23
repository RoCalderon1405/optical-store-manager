/** Navegación por URL y avisos. Lo visual vive en cada propuesta. */
import { createContext, useContext, type AnchorHTMLAttributes, type ReactNode } from "react";

export const DISENOS = [
  { id: "editorial", nombre: "Editorial", para: "Para quien quiere leer su día como una página bien compuesta y atiende con calma.", limite: "Se ve poco a la vez: con muchos pacientes hay que desplazarse bastante." },
  { id: "mostrador", nombre: "Mostrador", para: "Para atender con el cliente enfrente: buscar, cobrar y entregar en pocas pulsaciones.", limite: "Las cifras del negocio quedan en segundo plano." },
  { id: "agenda", nombre: "Agenda primero", para: "Para quien trabaja con citas y quiere ver a qué hora pasa cada cosa.", limite: "En días sin citas la pantalla principal aporta poco." },
  { id: "ficha", nombre: "Lista y ficha", para: "Para consultar muchos expedientes seguidos, sobre todo en computadora.", limite: "En celular pierde su ventaja: se vuelve una lista con detalle." },
  { id: "tablero", nombre: "Tablero", para: "Para quien lleva las cuentas y quiere ver saldos y resultado sin buscar.", limite: "Es la más densa; cuesta más al principio y en celular." },
  { id: "cine", nombre: "Cinematográfica", para: "Para una óptica que quiere que la pantalla se vea tan cuidada como su aparador.", limite: "El fondo oscuro refleja más con mucha luz en el local." },
] as const;
export const MARCAS = [
  { id: "pluslens", nombre: "pluslens", claro: "/logos/pluslens-horizontal-color.svg", oscuro: "/logos/pluslens-horizontal-reverse-color.svg", w: 1280, h: 330 },
  { id: "horizonte", nombre: "Óptica Horizonte", claro: "/logos/horizonte-color.svg", oscuro: "/logos/horizonte-reverso.svg", w: 640, h: 165 },
] as const;

export type Pantalla = "tablero" | "pacientes" | "ficha";
export type Ruta = { d: string | null; m: string; p: Pantalla; id: string | null };

export function leerRuta(search: string): Ruta {
  const q = new URLSearchParams(search);
  const p = q.get("p");
  return {
    d: DISENOS.some((x) => x.id === q.get("d")) ? q.get("d") : null,
    m: MARCAS.some((x) => x.id === q.get("m")) ? q.get("m")! : "pluslens",
    p: p === "pacientes" || p === "ficha" ? p : "tablero",
    id: q.get("id"),
  };
}
export function url(r: Ruta) {
  const q = new URLSearchParams();
  if (r.d) q.set("d", r.d);
  q.set("m", r.m);
  if (r.d) q.set("p", r.p);
  if (r.d && r.p === "ficha" && r.id) q.set("id", r.id);
  return "?" + q.toString();
}

export const Contexto = createContext<{ ruta: Ruta; ir: (r: Partial<Ruta>, reemplazar?: boolean) => void; aviso: (texto: string) => void }>(null!);
export const useMaqueta = () => useContext(Contexto);

/** Enlace real (se puede abrir en otra pestaña) que navega sin recargar. */
export function Enlace({ a, onClick, ...resto }: { a: Partial<Ruta> } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const { ruta, ir } = useMaqueta();
  return (
    <a
      {...resto}
      href={url({ ...ruta, ...a })}
      onClick={(e) => {
        onClick?.(e);
        if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        ir(a);
      }}
    />
  );
}

export function Logo({ oscuro = false, className }: { oscuro?: boolean; className?: string }) {
  const { ruta } = useMaqueta();
  const marca = MARCAS.find((x) => x.id === ruta.m)!;
  return <img src={oscuro ? marca.oscuro : marca.claro} width={marca.w} height={marca.h} alt={marca.nombre} className={"logo " + (className ?? "")} />;
}

/** Acciones que en la maqueta no guardan nada. */
export function Accion({ children, texto, className }: { children: ReactNode; texto?: string; className?: string }) {
  const { aviso } = useMaqueta();
  return <button type="button" className={className} onClick={() => aviso(texto ?? "Es una maqueta: aquí no se guarda nada.")}>{children}</button>;
}

export const FUTURAS = "Próximamente: Inventario, Ventas y Agenda completa.";
