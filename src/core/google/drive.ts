/** The person's Google Drive, with the shape that the backup's `Drive` type asks for. */
import { accessToken, DRIVE_SCOPE, forgetToken, GoogleError } from "./auth";

const API = "https://www.googleapis.com";
const FOLDER = "Gestor óptica";
const FOLDER_TYPE = "application/vnd.google-apps.folder";
/** For the requests that carry a whole backup. */
const FILE_TIMEOUT = 120_000;

type Options = {
  token?: () => string;
  expired?: () => void;
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<unknown>;
};

export function createDrive({
  token = () => accessToken(DRIVE_SCOPE),
  expired = forgetToken,
  fetch: request = (input, init) => fetch(input, init),
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
}: Options = {}) {
  async function call<T>(path: string, read: (r: Response) => Promise<T>, init: RequestInit = {}, timeout = 30_000): Promise<T> {
    const method = init.method ?? "GET";
    for (let attempt = 0; ; attempt++) {
      const headers = { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token()}` };
      let status: number;
      let reason: string;
      try {
        const response = await request(API + path, { ...init, headers, signal: AbortSignal.timeout(timeout) });
        if (response.ok) return await read(response);
        status = response.status;
        reason = await response.json().then((b) => String(b.error.errors[0].reason), () => "");
      } catch (e) {
        throw new GoogleError((e as Error).name === "TimeoutError" ? "timeout" : "offline");
      }
      // Already gone is what was wanted.
      if (status === 404 && method === "DELETE") return undefined as T;
      const busy = status === 429 || status >= 500 || (status === 403 && /ratelimitexceeded/i.test(reason));
      // Never a POST: an upload that did arrive would be duplicated. The next sync uploads again.
      if (busy && method !== "POST" && attempt < 3) {
        await wait(500 * 2 ** attempt + Math.random() * 250);
        continue;
      }
      if (status === 401) {
        expired();
        throw new GoogleError("expired");
      }
      if (reason === "storageQuotaExceeded") throw new GoogleError("drive-full");
      if (reason === "insufficientPermissions") throw new GoogleError("scope-missing");
      throw new GoogleError("failure", `Google Drive respondió con un error (${status}). Inténtalo de nuevo.`);
    }
  }

  async function query<T>(q: string, fields: string) {
    const found: T[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({ q, fields: `nextPageToken,files(${fields})`, pageSize: "1000", ...(pageToken && { pageToken }) });
      const page = await call(`/drive/v3/files?${params}`, (r) => r.json() as Promise<{ files: T[]; nextPageToken?: string }>);
      found.push(...page.files);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return found;
  }

  /** Two devices may each have created one. The oldest first, so that all of them upload to the same. */
  const folders = async () =>
    (await query<{ id: string; createdTime: string }>(`name = '${FOLDER}' and mimeType = '${FOLDER_TYPE}' and trashed = false`, "id,createdTime"))
      .sort((a, b) => a.createdTime.localeCompare(b.createdTime) || a.id.localeCompare(b.id));

  const create = async (path: string, type: string, body: BodyInit, timeout?: number) =>
    (await call(path, (r) => r.json() as Promise<{ id: string }>, { method: "POST", headers: { "Content-Type": type }, body }, timeout)).id;

  return {
    async list() {
      const parents = (await folders()).map((f) => `'${f.id}' in parents`);
      if (!parents.length) return [];
      return query<{ id: string; name: string }>(`(${parents.join(" or ")}) and trashed = false`, "id,name");
    },

    async upload(name: string, bytes: Uint8Array) {
      const folder = (await folders())[0]?.id ?? (await create("/drive/v3/files?fields=id", "application/json", JSON.stringify({ name: FOLDER, mimeType: FOLDER_TYPE })));
      const boundary = crypto.randomUUID();
      const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder] })}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`;
      // In one array and not a Blob: the tests can read it.
      const encoder = new TextEncoder();
      const [start, end] = [encoder.encode(head), encoder.encode(`\r\n--${boundary}--`)];
      const body = new Uint8Array(start.length + bytes.length + end.length);
      body.set(start);
      body.set(bytes, start.length);
      body.set(end, start.length + bytes.length);
      // shortcut: Google documents multipart for files up to 5 MB; use a resumable upload if a real backup gets near.
      return create("/upload/drive/v3/files?uploadType=multipart&fields=id", `multipart/related; boundary=${boundary}`, body, FILE_TIMEOUT);
    },

    download: (id: string) =>
      call(`/drive/v3/files/${encodeURIComponent(id)}?alt=media`, async (r) => new Uint8Array(await r.arrayBuffer()), {}, FILE_TIMEOUT),

    delete: (id: string) => call<void>(`/drive/v3/files/${encodeURIComponent(id)}`, async () => {}, { method: "DELETE" }),
  };
}
