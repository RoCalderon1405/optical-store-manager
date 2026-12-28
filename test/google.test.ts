/** Sign-in and the Drive client, against a simulated Google. Nothing leaves the computer. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accessToken, authUrl, CALENDAR_SCOPE, CHANNEL, DRIVE_SCOPE, forgetToken, hasPermission, isConfigured, readReply, signIn } from "../src/core/google/auth";
import { createDrive } from "../src/core/google/drive";
import { SimulatedDrive } from "./google-drive";

const reply = (state: string, extra: Record<string, string> = {}) =>
  String(new URLSearchParams({ state, access_token: "secret-token", expires_in: "3600", scope: DRIVE_SCOPE, ...extra }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  forgetToken();
});

describe("reply from Google", () => {
  it("asks for permission returning to our page, with the state", () => {
    const url = new URL(authUrl("client", "https://app.example", DRIVE_SCOPE, "s1"));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "client",
      redirect_uri: "https://app.example/google",
      response_type: "token",
      scope: DRIVE_SCOPE,
      include_granted_scopes: "true",
      state: "s1",
    });
  });

  it("reads the token, ignores another state and reports what went wrong without the token", () => {
    expect(readReply(reply("s1"), "s1", DRIVE_SCOPE, 1000)).toEqual({ value: "secret-token", scopes: [DRIVE_SCOPE], expiresAt: 1000 + 3540 * 1000 });
    expect(readReply(reply("other"), "s1", DRIVE_SCOPE)).toBeUndefined();
    expect(readReply("error=access_denied&state=other", "s1", DRIVE_SCOPE)).toBeUndefined();
    expect(() => readReply("error=access_denied&state=s1", "s1", DRIVE_SCOPE)).toThrow(expect.objectContaining({ code: "denied" }));
    expect(() => readReply(reply("s1", { scope: "email" }), "s1", DRIVE_SCOPE)).toThrow(expect.objectContaining({ code: "scope-missing" }));
    expect(() => readReply(reply("s1", { expires_in: "" }), "s1", DRIVE_SCOPE)).toThrow(expect.objectContaining({ code: "failure" }));
    expect(() => readReply(reply("s1", { scope: "email" }), "s1", DRIVE_SCOPE)).toThrow(expect.not.objectContaining({ message: expect.stringContaining("secret-token") }));
  });
});

describe("sign-in", () => {
  let opened: URL[] = [];
  let online = true;
  let blocked = false;
  beforeEach(() => {
    opened = [];
    online = true;
    blocked = false;
    vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "client");
    vi.stubGlobal("location", { origin: "https://app.example" });
    vi.stubGlobal("navigator", { get onLine() { return online; } });
    vi.stubGlobal("window", { open: (url: string) => (blocked ? null : (opened.push(new URL(url)), { close() {} })) });
  });
  const answer = (fragment: string) => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage(fragment);
    channel.close();
  };
  const state = () => opened.at(-1)!.searchParams.get("state")!;

  it("opens the popup at once, ignores a foreign reply and keeps the token until a minute before it expires", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const done = signIn(DRIVE_SCOPE);
    expect(opened).toHaveLength(1);
    answer(reply("foreign", { access_token: "foreign-token" }));
    answer(reply(state()));
    await done;
    expect(accessToken(DRIVE_SCOPE)).toBe("secret-token");
    expect(hasPermission("https://www.googleapis.com/auth/calendar.events")).toBe(false);
    vi.advanceTimersByTime(3539_000);
    expect(hasPermission(DRIVE_SCOPE)).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(hasPermission(DRIVE_SCOPE)).toBe(false);
    expect(() => accessToken(DRIVE_SCOPE)).toThrow(expect.objectContaining({ code: "expired" }));
  });

  it("keeps each permission: another one, or a 401, does not drop the rest", async () => {
    const connect = async (asked: string, token: string, given = asked) => {
      const done = signIn(asked);
      answer(reply(state(), { access_token: token, scope: given }));
      await done;
    };
    await connect(DRIVE_SCOPE, "drive-token");
    await connect(CALENDAR_SCOPE, "calendar-token");
    expect([accessToken(DRIVE_SCOPE), accessToken(CALENDAR_SCOPE)]).toEqual(["drive-token", "calendar-token"]);
    const rejected = async () => new Response("{}", { status: 401 });
    await expect(createDrive({ fetch: rejected }).list()).rejects.toMatchObject({ code: "expired" });
    expect([hasPermission(DRIVE_SCOPE), hasPermission(CALENDAR_SCOPE)]).toEqual([false, true]);
    // One that covers both takes their place.
    await connect(DRIVE_SCOPE, "both-token", `${DRIVE_SCOPE} ${CALENDAR_SCOPE}`);
    expect([accessToken(DRIVE_SCOPE), accessToken(CALENDAR_SCOPE)]).toEqual(["both-token", "both-token"]);
    forgetToken();
    expect([hasPermission(DRIVE_SCOPE), hasPermission(CALENDAR_SCOPE)]).toEqual([false, false]);
  });

  it("never waits forever and says why it could not start", async () => {
    const stop = new AbortController();
    const cancelled = signIn(DRIVE_SCOPE, { signal: stop.signal });
    stop.abort();
    await expect(cancelled).rejects.toMatchObject({ code: "cancelled" });
    await expect(signIn(DRIVE_SCOPE, { signal: stop.signal })).rejects.toMatchObject({ code: "cancelled" });
    await expect(signIn(DRIVE_SCOPE, { timeoutMs: 10 })).rejects.toMatchObject({ code: "timeout" });
    blocked = true;
    await expect(signIn(DRIVE_SCOPE)).rejects.toMatchObject({ code: "popup-blocked" });
    online = false;
    await expect(signIn(DRIVE_SCOPE)).rejects.toMatchObject({ code: "offline" });
    vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "");
    expect(isConfigured()).toBe(false);
    await expect(signIn(DRIVE_SCOPE)).rejects.toMatchObject({ code: "not-configured" });
  });
});

describe("Drive client", () => {
  let google: SimulatedDrive;
  let waits: number[];
  let expired: number;
  const client = () =>
    createDrive({ token: () => google.token, expired: () => void expired++, fetch: google.fetch, wait: async (ms) => void waits.push(ms) });
  const bytes = new Uint8Array([0, 13, 10, 45, 45, 255, 1]);
  const folder = () => google.add({ name: "Gestor óptica", mimeType: "application/vnd.google-apps.folder" });
  const count = (method: string, part = "") => google.requests.filter((r) => r.method === method && r.url.includes(part)).length;
  beforeEach(() => {
    google = new SimulatedDrive();
    waits = [];
    expired = 0;
  });

  it("creates the folder once and returns the same bytes", async () => {
    const drive = client();
    expect(await drive.list()).toEqual([]);
    expect(google.folders()).toEqual([]);
    const id = await drive.upload("a.gop", bytes);
    await drive.upload("b.gop", bytes);
    expect(google.folders()).toHaveLength(1);
    expect((await drive.list()).map((f) => f.name)).toEqual(["a.gop", "b.gop"]);
    expect(await drive.download(id)).toEqual(bytes);
  });

  it("reads every page wherever the files are, uploads to the oldest folder and skips the trash", async () => {
    const oldest = folder();
    const newest = folder();
    google.add({ name: "Gestor óptica", mimeType: "application/vnd.google-apps.folder", trashed: true });
    for (const [name, parent] of [["a", newest], ["b", oldest], ["c", newest]] as const) google.add({ name, parents: [parent] });
    google.add({ name: "trashed", parents: [oldest], trashed: true });
    google.add({ name: "elsewhere", parents: ["root"] });
    google.pageSize = 1;
    const drive = client();
    expect((await drive.list()).map((f) => f.name).sort()).toEqual(["a", "b", "c", "elsewhere"]);
    const id = await drive.upload("d", bytes);
    expect(google.files.get(id)!.parents).toEqual([oldest]);
    expect(google.folders()).toHaveLength(3);
  });

  it("still finds the backups after the folder is renamed or moved", async () => {
    const drive = client();
    await drive.upload("a.gop", bytes);
    const [mine] = google.folders();
    mine!.name = "Otro nombre";
    mine!.parents = ["somewhere"];
    for (const f of google.files.values()) if (f !== mine) f.parents = ["root"];
    expect((await drive.list()).map((f) => f.name)).toEqual(["a.gop"]);
    await drive.upload("b.gop", bytes);
    expect((await drive.list()).map((f) => f.name)).toEqual(["a.gop", "b.gop"]);
  });

  it("retries a busy Google a few times when reading and deleting, never when uploading", async () => {
    const id = google.add({ name: "a", parents: [folder()] });
    const busy = [{ status: 429 }, { status: 403, reason: "userRateLimitExceeded" }, { status: 503 }];
    google.fail = () => busy.shift();
    expect(await client().download(id)).toEqual(new Uint8Array());
    expect(waits).toHaveLength(3);
    expect(waits[2]!).toBeGreaterThan(waits[0]!);

    google.fail = () => ({ status: 500 });
    await expect(client().delete(id)).rejects.toMatchObject({ code: "failure" });
    expect(count("DELETE")).toBe(4);

    google.fail = (method) => (method === "POST" ? { status: 500 } : undefined);
    await expect(client().upload("b", bytes)).rejects.toMatchObject({ code: "failure" });
    expect(count("POST", "/upload/")).toBe(1);
    // Nor the file itself, once the session is open.
    google.fail = (method) => (method === "PUT" ? { status: 503 } : undefined);
    await expect(client().upload("c", bytes)).rejects.toMatchObject({ code: "failure" });
    expect(count("PUT")).toBe(1);
  });

  it("an upload cut after asking for it leaves no file, and the next one goes through", async () => {
    folder();
    const drive = client();
    google.fail = (method) => (method === "PUT" ? "offline" : undefined);
    await expect(drive.upload("a.gop", bytes)).rejects.toMatchObject({ code: "offline" });
    expect(await drive.list()).toEqual([]);
    google.fail = () => undefined;
    const id = await drive.upload("a.gop", bytes);
    expect(await drive.download(id)).toEqual(bytes);
    expect(await drive.list()).toHaveLength(1);
  });

  it("sends the file and the permission only to Google's address", async () => {
    folder();
    const asked: string[] = [];
    const elsewhere: typeof fetch = async (input, init) => {
      asked.push(String(input));
      return init?.method === "POST" ? new Response("", { headers: { location: "https://www.googleapis.com.example.org/upload" } }) : google.fetch(input, init);
    };
    await expect(createDrive({ token: () => google.token, fetch: elsewhere }).upload("a.gop", bytes)).rejects.toMatchObject({ code: "failure" });
    expect(asked.every((url) => url.startsWith("https://www.googleapis.com/"))).toBe(true);
  });

  it("deleting what is no longer there is fine", async () => {
    await expect(client().delete("gone")).resolves.toBeUndefined();
    await expect(client().download("gone")).rejects.toMatchObject({ code: "failure" });
  });

  it.each([
    [{ status: 401 }, "expired"],
    [{ status: 403, reason: "storageQuotaExceeded" }, "drive-full"],
    [{ status: 403, reason: "insufficientPermissions" }, "scope-missing"],
    ["offline", "offline"],
  ] as const)("says in Spanish what happened: %j", async (failure, code) => {
    google.fail = () => failure;
    const error = await client().upload("a", bytes).catch((e: Error) => e);
    expect(error).toMatchObject({ code });
    expect((error as Error).message).not.toContain(google.token);
    expect(waits).toEqual([]);
    expect(expired).toBe(code === "expired" ? 1 : 0);
  });

  it("gives every request a time limit", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new DOMException("late", "TimeoutError")));
    const drive = createDrive({ token: () => "t", fetch: async (_url, init) => Promise.reject(init!.signal!.reason) });
    await expect(drive.list()).rejects.toMatchObject({ code: "timeout" });
    expect(limit).toHaveBeenCalledWith(30_000);
    limit.mockRestore();
  });

  it("without permission it does not even try", async () => {
    await expect(createDrive({ fetch: google.fetch }).list()).rejects.toMatchObject({ code: "expired" });
    expect(google.requests).toEqual([]);
  });
});
