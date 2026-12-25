/** The addresses of what is seen once unlocked. */
export const SETTINGS = "#configuracion";
export const BACKUP = "#respaldo";
const PATIENT = /^#paciente\/([0-9a-f-]{36})(?:\/(editar|examen-nuevo|examen\/([0-9a-f-]{36})))?$/;

export type Route = { page: "home" | "new" | "settings" | "backup"; id?: undefined; examId?: undefined } | { page: "record" | "edit" | "exam"; id: string; examId?: string };

/** Nothing when the hash is not an address of ours. */
export function parseRoute(hash: string): Route | undefined {
  if (!hash) return { page: "home" };
  if (hash === SETTINGS) return { page: "settings" };
  if (hash === BACKUP) return { page: "backup" };
  if (hash === "#paciente-nuevo") return { page: "new" };
  const patient = PATIENT.exec(hash);
  if (!patient) return undefined;
  const [, id, rest, examId] = patient;
  return { page: !rest ? "record" : rest === "editar" ? "edit" : "exam", id: id!, examId };
}

/** The address on screen; an unknown one is cleared and shows home. */
export function readRoute(): Route {
  const route = parseRoute(location.hash);
  if (route) return route;
  history.replaceState(history.state, "", location.pathname);
  return { page: "home" };
}
