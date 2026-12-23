import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import type { Marca } from "./api";

export function Button({ variant = "solid", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "solid" | "outline" }) {
  const style = variant === "solid" ? "bg-primario text-white hover:opacity-90" : "border border-linea bg-white text-tinta hover:border-acento";
  return <button type="button" {...p} className={`min-h-12 rounded-lg px-5 font-medium transition disabled:opacity-50 ${style} ${className}`} />;
}

export function Field({ label, hint, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="text-sm">
      <label htmlFor={id} className="font-medium">{label}</label>
      <input {...p} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className="campo" />
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-suave">{hint}</p>}
    </div>
  );
}

export function Checkbox({ children, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input type="checkbox" {...p} className="size-5 shrink-0 accent-primario" />
      <span>{children}</span>
    </label>
  );
}

export function Message({ tone = "error", children }: { tone?: "error" | "success" | "warning"; children: ReactNode }) {
  if (!children) return null;
  const style = { error: "bg-red-50 text-red-800", success: "bg-emerald-50 text-emerald-900", warning: "bg-amber-50 text-amber-900" }[tone];
  return <p role={tone === "error" ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm ${style}`}>{children}</p>;
}

export function Logo({ brand, className = "h-10" }: { brand: Marca; className?: string }) {
  return brand.logoVersion
    ? <img src={`/marca/${brand.slug}/logo?v=${brand.logoVersion}`} alt={brand.nombre} className={`${className} max-w-full object-contain object-left`} />
    : <span className="text-xl font-semibold tracking-tight text-primario">{brand.nombre}</span>;
}

export const Title = ({ children, extra }: { children: ReactNode; extra?: ReactNode }) => (
  <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{children}</h1>{extra}
  </header>
);

export const Loading = () => <p role="status" className="p-10 text-center text-suave">Cargando…</p>;
