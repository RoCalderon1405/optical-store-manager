export class ErrorApi extends Error {
  constructor(mensaje: string, readonly estado: number, readonly campo?: string) { super(mensaje); }
}

export async function api<T>(ruta: string, op: { metodo?: string; cuerpo?: unknown } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(ruta, {
      method: op.metodo ?? (op.cuerpo === undefined ? "GET" : "POST"),
      headers: op.cuerpo === undefined ? {} : { "content-type": "application/json" },
      body: op.cuerpo === undefined ? undefined : JSON.stringify(op.cuerpo),
    });
  } catch {
    throw new ErrorApi("Sin conexión a internet. Revisa tu red e intenta de nuevo.", 0);
  }
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErrorApi(json.error ?? "Algo falló. Intenta de nuevo.", r.status, json.campo);
  return json as T;
}

export const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : "Algo falló. Intenta de nuevo.");

export type Marca = { nombre: string; slug: string; colorPrimario: string; colorAcento: string; logoVersion: number };
export type Sesion = {
  usuario: { id: string; nombre: string; correo: string; rol: "admin" | "optometrista"; accesoTotal: boolean };
  optica: Marca & { configurada: boolean; tieneAviso: boolean };
};
