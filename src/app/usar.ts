import { useCallback, useEffect, useState } from "react";
import { api, mensajeDe } from "./api";

/** Carga una ruta GET. Descarta respuestas viejas si la ruta cambia antes de que lleguen. */
export function useDatos<T>(ruta: string) {
  const [estado, setEstado] = useState<{ ruta: string; datos?: T; error?: string }>({ ruta });
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vigente = true;
    api<T>(ruta).then(
      (datos) => vigente && setEstado({ ruta, datos }),
      (e) => vigente && setEstado({ ruta, error: mensajeDe(e) }),
    );
    return () => { vigente = false; };
  }, [ruta, vuelta]);
  const recargar = useCallback(() => setVuelta((v) => v + 1), []);
  return { datos: estado.datos, error: estado.error, recargar };
}

/** Envía un formulario: bloquea dobles clics y guarda el error. */
export function useEnvio() {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const enviar = async (accion: () => Promise<void>) => {
    if (enviando) return;
    setEnviando(true);
    setError("");
    try { await accion(); } catch (e) { setError(mensajeDe(e)); } finally { setEnviando(false); }
  };
  return { enviando, error, enviar };
}
