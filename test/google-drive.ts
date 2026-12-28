/**
 * A simulated Google Drive: the part of the API that the app uses. One instance is one Google account;
 * use `fetch` in unit tests and `route` in the browser, on as many contexts as there are devices.
 */
import type { Route } from "@playwright/test";

const FOLDER_TYPE = "application/vnd.google-apps.folder";
export type SimulatedFile = { id: string; name: string; mimeType: string; parents: string[]; createdTime: string; trashed: boolean; bytes: Buffer };
type Failure = { status: number; reason?: string } | "offline";
type Reply = { status: number; body: Buffer | string; location?: string };

export class SimulatedDrive {
  files = new Map<string, SimulatedFile>();
  requests: { method: string; url: string }[] = [];
  token = "simulated-token";
  /** Lower it to force several pages. */
  pageSize = 1000;
  /** Return something to make a request fail. */
  fail: (method: string, url: URL) => Failure | undefined = () => undefined;
  private next = 0;
  /** Uploads asked for and not yet sent: what each session was told of its file. */
  private sessions = new Map<string, Partial<SimulatedFile> & { name: string }>();

  add(file: Partial<SimulatedFile> & { name: string }) {
    const id = `id${++this.next}`;
    const createdTime = new Date(Date.UTC(2026, 0, 1, 0, 0, this.next)).toISOString();
    this.files.set(id, { id, mimeType: "application/octet-stream", parents: [], createdTime, trashed: false, bytes: Buffer.alloc(0), ...file });
    return id;
  }
  folders = () => [...this.files.values()].filter((f) => f.mimeType === FOLDER_TYPE);

  handle(method: string, address: string, headers: Headers, body: Buffer = Buffer.alloc(0)): Reply | "offline" {
    const url = new URL(address);
    this.requests.push({ method, url: address });
    const failure = this.fail(method, url);
    if (failure === "offline") return failure;
    const error = (status: number, reason = "") => ({ status, body: JSON.stringify({ error: { code: status, errors: [{ reason }] } }) });
    const ok = (value: object) => ({ status: 200, body: JSON.stringify(value) });
    if (failure) return error(failure.status, failure.reason);
    if (url.origin !== "https://www.googleapis.com") return error(404);
    if (headers.get("authorization") !== `Bearer ${this.token}`) return error(401, "authError");

    if (method === "POST" && url.pathname === "/drive/v3/files") return ok({ id: this.add(JSON.parse(body.toString())) });
    if (url.pathname === "/upload/drive/v3/files" && url.searchParams.get("uploadType") === "resumable") {
      if (method === "POST") {
        const session = `s${this.sessions.size + 1}`;
        this.sessions.set(session, JSON.parse(body.toString()));
        return { status: 200, body: "", location: `${address}&upload_id=${session}` };
      }
      const metadata = this.sessions.get(url.searchParams.get("upload_id") ?? "");
      if (method === "PUT" && metadata) return ok({ id: this.add({ ...metadata, bytes: Buffer.from(body) }) });
      return error(404, "notFound");
    }
    if (method === "GET" && url.pathname === "/drive/v3/files") {
      const found = this.search(url.searchParams.get("q")!);
      const from = Number(url.searchParams.get("pageToken") ?? 0);
      const size = Math.min(this.pageSize, Number(url.searchParams.get("pageSize")));
      const files = found.slice(from, from + size).map(({ id, name, createdTime }) => ({ id, name, createdTime }));
      return ok({ files, ...(from + size < found.length && { nextPageToken: String(from + size) }) });
    }
    const file = this.files.get(decodeURIComponent(url.pathname.replace("/drive/v3/files/", "")));
    if (!file) return error(404, "notFound");
    if (method === "DELETE") {
      this.files.delete(file.id);
      return { status: 204, body: "" };
    }
    if (method === "GET" && url.searchParams.get("alt") === "media") return { status: 200, body: file.bytes };
    return error(400, "badRequest");
  }

  /** Only the clauses that the app writes; anything else is a mistake. */
  private search(q: string) {
    const parents = [...q.matchAll(/'([^']+)' in parents/g)].map((m) => m[1]!);
    const name = /name = '([^']+)'/.exec(q)?.[1];
    const mimeType = /mimeType = '([^']+)'/.exec(q)?.[1];
    const notType = /mimeType != '([^']+)'/.exec(q)?.[1];
    const rest = q.replace(/'[^']+' in parents|name = '[^']+'|mimeType !?= '[^']+'|trashed = false|\band\b|\bor\b|[()\s]/g, "");
    if (rest) throw new Error(`query not simulated: ${q}`);
    return [...this.files.values()].filter(
      (f) =>
        (!name || f.name === name) &&
        (!mimeType || f.mimeType === mimeType) &&
        f.mimeType !== notType &&
        (!parents.length || f.parents.some((p) => parents.includes(p))) &&
        !(q.includes("trashed = false") && f.trashed),
    );
  }

  fetch: typeof fetch = async (input, init = {}) => {
    const body = init.body === undefined || init.body === null ? undefined : Buffer.from(init.body as Uint8Array);
    const reply = this.handle(init.method ?? "GET", String(input), new Headers(init.headers), body);
    if (reply === "offline") throw new TypeError("Failed to fetch");
    const headers: Record<string, string> = reply.location ? { location: reply.location } : {};
    return new Response(reply.status === 204 ? null : new Uint8Array(Buffer.from(reply.body)), { status: reply.status, headers });
  };

  /** For `context.route("https://www.googleapis.com/**", drive.route)`. */
  route = async (route: Route) => {
    const request = route.request();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PUT, DELETE", "access-control-expose-headers": "location" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const reply = this.handle(request.method(), request.url(), new Headers(await request.allHeaders()), request.postDataBuffer() ?? undefined);
    if (reply === "offline") return route.abort("internetdisconnected");
    await route.fulfill({ status: reply.status, headers: { ...cors, ...(reply.location && { location: reply.location }) }, body: reply.body });
  };
}
