import { createContext, useContext } from "react";
import type { Sesion } from "./api";

export const ContextoSesion = createContext<{ sesion: Sesion; recargar: () => void } | null>(null);
export const useSesion = () => useContext(ContextoSesion)!;
