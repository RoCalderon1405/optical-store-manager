/** One request to a Google API: time limit, retries and errors, the same for Drive and Calendar. */
import { accessToken, forgetToken, GoogleError } from "./auth";

export const API = "https://www.googleapis.com";

export type CallOptions = {
  token?: () => string;
  expired?: () => void;
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<unknown>;
};

export function createCall(service: string, scope: string, {
  token = () => accessToken(scope),
  expired = () => forgetToken(scope),
  fetch: request = (input, init) => fetch(input, init),
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
}: CallOptions) {
  /** `answers`: statuses that are not an error for who asks, with what the call returns for each. */
  return async function call<T>(path: string, read: (r: Response) => Promise<T>, init: RequestInit = {}, timeout = 30_000, answers: Record<number, T> = {}): Promise<T> {
    const method = init.method ?? "GET";
    for (let attempt = 0; ; attempt++) {
      const headers = { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token()}` };
      let status: number;
      let reason: string;
      try {
        const response = await request(API + path, { ...init, headers, signal: AbortSignal.timeout(timeout) });
        if (response.ok) return await read(response);
        status = response.status;
        reason = await response.json().then((b) => String(b?.error?.errors?.[0]?.reason ?? ""), () => "");
      } catch (e) {
        throw new GoogleError((e as Error).name === "TimeoutError" ? "timeout" : "offline");
      }
      if (status in answers) return answers[status] as T;
      const busy = status === 429 || status >= 500 || (status === 403 && /ratelimitexceeded/i.test(reason));
      // Never a POST, which would be duplicated, nor an upload. The next attempt of the person does it again.
      if (busy && method !== "POST" && !path.startsWith("/upload/") && attempt < 3) {
        await wait(500 * 2 ** attempt + Math.random() * 250);
        continue;
      }
      if (status === 401) {
        expired();
        throw new GoogleError("expired");
      }
      if (reason === "storageQuotaExceeded") throw new GoogleError("drive-full");
      if (reason === "insufficientPermissions") throw new GoogleError("scope-missing");
      throw new GoogleError("failure", `${service} respondió con un error (${status}). Inténtalo de nuevo.`);
    }
  };
}
