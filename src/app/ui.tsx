import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import type { Marca } from "./api";

export function Boton({ tono = "lleno", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tono?: "lleno" | "linea" }) {
  const estilo = tono === "lleno" ? "bg-primario text-white hover:opacity-90" : "border border-linea bg-white text-tinta hover:border-acento";
  return <button type="button" {...p} className={`min-h-12 rounded-lg px-5 font-medium transition disabled:opacity-50 ${estilo} ${className}`} />;
}

export function Campo({ etiqueta, ayuda, ...p }: InputHTMLAttributes<HTMLInputElement> & { etiqueta: string; ayuda?: string }) {
  const id = useId();
  return (
    <div className="text-sm">
      <label htmlFor={id} className="font-medium">{etiqueta}</label>
      <input {...p} id={id} aria-describedby={ayuda ? `${id}-ayuda` : undefined} className="campo" />
      {ayuda && <p id={`${id}-ayuda`} className="mt-1.5 text-suave">{ayuda}</p>}
    </div>
  );
}

export function Casilla({ children, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input type="checkbox" {...p} className="size-5 shrink-0 accent-primario" />
      <span>{children}</span>
    </label>
  );
}

export function Mensaje({ tipo = "error", children }: { tipo?: "error" | "bien" | "aviso"; children: ReactNode }) {
  if (!children) return null;
  const estilo = { error: "bg-red-50 text-red-800", bien: "bg-emerald-50 text-emerald-900", aviso: "bg-amber-50 text-amber-900" }[tipo];
  return <p role={tipo === "error" ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm ${estilo}`}>{children}</p>;
}

export function Logo({ marca, className = "h-10" }: { marca: Marca; className?: string }) {
  return marca.logoVersion
    ? <img src={`/marca/${marca.slug}/logo?v=${marca.logoVersion}`} alt={marca.nombre} className={`${className} max-w-full object-contain object-left`} />
    : <span className="text-xl font-semibold tracking-tight text-primario">{marca.nombre}</span>;
}

export const Titulo = ({ children, extra }: { children: ReactNode; extra?: ReactNode }) => (
  <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{children}</h1>{extra}
  </header>
);

export const Cargando = () => <p role="status" className="p-10 text-center text-suave">Cargando…</p>;
