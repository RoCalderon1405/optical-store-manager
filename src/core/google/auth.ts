/**
 * Permission from Google: OAuth implicit flow in a popup that comes back to our own /google page.
 * No Google script is loaded. The token lives only in this module's memory and never goes into an error.
 */
declare global {
  interface ImportMetaEnv {
    readonly VITE_GOOGLE_CLIENT_ID?: string;
  }
}

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.owned";
/** How /google hands the reply to the app. `window.opener` and `popup.closed` are lost with Google's pages. */
export const CHANNEL = "google-auth";

const MESSAGES = {
  "popup-blocked": "El navegador bloqueó la ventana de Google. Permite las ventanas emergentes e inténtalo de nuevo.",
  denied: "No se dio el permiso en Google.",
  "scope-missing": "Faltó marcar un permiso en Google. Vuelve a conectar y marca las casillas.",
  cancelled: "Se canceló la conexión con Google.",
  timeout: "Google tardó demasiado en responder. Inténtalo de nuevo.",
  "not-configured": "La conexión con Google todavía no está disponible.",
  offline: "No hay conexión con Google. Revisa el internet e inténtalo de nuevo.",
  expired: "El permiso de Google venció o no se ha dado. Vuelve a conectar con Google.",
  "drive-full": "Tu Google Drive está lleno. Libera espacio e inténtalo de nuevo.",
  failure: "Google no pudo completar la operación. Inténtalo de nuevo.",
};
export type GoogleErrorCode = keyof typeof MESSAGES;

export class GoogleError extends Error {
  readonly code: GoogleErrorCode;
  constructor(code: GoogleErrorCode, message = MESSAGES[code]) {
    super(message);
    this.name = "GoogleError";
    this.code = code;
  }
}

type Token = { value: string; expiresAt: number; scopes: string[] };
/** One for each permission given: connecting one service with another account keeps the other's. */
let tokens: Token[] = [];

export const isConfigured = () => !!import.meta.env.VITE_GOOGLE_CLIENT_ID;
/** Without a scope, all of them. */
export const forgetToken = (scope?: string) => {
  tokens = scope ? tokens.filter((t) => !covers(t.scopes, scope)) : [];
};
const covers = (granted: string[], scope: string) => scope.split(" ").every((s) => granted.includes(s));
const usable = (scope: string) => tokens.find((t) => Date.now() < t.expiresAt && covers(t.scopes, scope));
export const hasPermission = (scope: string) => !!usable(scope);
export function accessToken(scope: string) {
  const token = usable(scope);
  if (!token) throw new GoogleError("expired");
  return token.value;
}

export const authUrl = (clientId: string, origin: string, scope: string, state: string) =>
  `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/google`,
    response_type: "token",
    scope,
    include_granted_scopes: "true",
    state,
  })}`;

/** undefined: the reply is not for this request and is ignored. */
export function readReply(fragment: string, state: string, scope: string, now = Date.now()): Token | undefined {
  const reply = new URLSearchParams(fragment);
  if (reply.get("state") !== state) return;
  const error = reply.get("error");
  if (error) throw new GoogleError(error === "access_denied" ? "denied" : "failure");
  const value = reply.get("access_token");
  const seconds = Number(reply.get("expires_in"));
  if (!value || !(seconds > 0)) throw new GoogleError("failure");
  const scopes = (reply.get("scope") ?? "").split(" ");
  if (!covers(scopes, scope)) throw new GoogleError("scope-missing");
  // A minute early, so that it does not expire on the way.
  return { value, scopes, expiresAt: now + (seconds - 60) * 1000 };
}

/** Call it directly from the click, with nothing awaited before: otherwise the popup is blocked. */
export function signIn(scope: string, { signal, timeoutMs = 5 * 60_000 }: { signal?: AbortSignal; timeoutMs?: number } = {}) {
  // The executor runs at once, so the popup opens within the click.
  return new Promise<void>((resolve, reject) => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) return reject(new GoogleError("not-configured"));
    if (signal?.aborted) return reject(new GoogleError("cancelled"));
    if (!navigator.onLine) return reject(new GoogleError("offline"));
    const state = crypto.randomUUID();
    const popup = window.open(authUrl(clientId, location.origin, scope, state), "_blank", "popup,width=500,height=650");
    if (!popup) return reject(new GoogleError("popup-blocked"));
    const channel = new BroadcastChannel(CHANNEL);
    const end = (error?: unknown) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      channel.close();
      popup.close();
      if (error) reject(error);
      else resolve();
    };
    const cancel = () => end(new GoogleError("cancelled"));
    const timer = setTimeout(() => end(new GoogleError("timeout")), timeoutMs);
    signal?.addEventListener("abort", cancel);
    channel.onmessage = ({ data }) => {
      try {
        const token = readReply(String(data), state, scope);
        if (!token) return;
        // It takes the place of those it covers.
        tokens = [...tokens.filter((old) => !old.scopes.every((s) => token.scopes.includes(s))), token];
        end();
      } catch (e) {
        end(e);
      }
    };
  });
}
