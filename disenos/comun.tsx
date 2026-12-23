/** Navegación por URL y avisos. Lo visual vive en Mostrador. */
import { Button } from "../src/common/Button";
import { createContext, useContext, type AnchorHTMLAttributes, type ReactNode } from "react";

export const MARCAS = [
  { id: "pluslens", nombre: "pluslens", claro: "/logos/pluslens-horizontal-color.svg", oscuro: "/logos/pluslens-horizontal-reverse-color.svg", w: 1280, h: 330 },
  { id: "horizonte", nombre: "Óptica Horizonte", claro: "/logos/horizonte-color.svg", oscuro: "/logos/horizonte-reverso.svg", w: 640, h: 165 },
] as const;

export type Pantalla = "tablero" | "pacientes" | "ficha";
export type Ruta = { m: string; p: Pantalla; id: string | null };

export function leerRuta(search: string): Ruta {
  const q = new URLSearchParams(search);
  const p = q.get("p");
  return {
    m: MARCAS.some((x) => x.id === q.get("m")) ? q.get("m")! : "pluslens",
    p: p === "pacientes" || p === "ficha" ? p : "tablero",
    id: q.get("id"),
  };
}
export function url(r: Ruta) {
  const q = new URLSearchParams();
  q.set("m", r.m);
  q.set("p", r.p);
  if (r.p === "ficha" && r.id) q.set("id", r.id);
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
export function Accion({ children, variant }: { children: ReactNode; variant?: "solid" | "outline" }) {
  const { aviso } = useMaqueta();
  return <Button variant={variant} onClick={() => aviso("Es una maqueta: aquí no se guarda nada.")}>{children}</Button>;
}

export const FUTURAS = "Próximamente: Inventario, Ventas y Agenda completa.";
