/** The Calendar client against a simulated Google. Nothing leaves the computer. */
import { beforeEach, describe, expect, it } from "vitest";
import { CALENDAR_SCOPE, forgetToken } from "../src/core/google/auth";
import { createCalendar } from "../src/core/google/calendar";
import { SimulatedCalendar } from "./google-calendar";

describe("Calendar client", () => {
  let google: SimulatedCalendar;
  let waits: number[];
  let expired: number;
  const client = () =>
    createCalendar({ token: () => google.token, expired: () => void expired++, fetch: google.fetch, wait: async (ms) => void waits.push(ms) });
  const at = { dateTime: "2026-12-23T10:00:00", timeZone: "America/Mexico_City" };
  const event = { id: "abc123", summary: "Cita en Óptica Ficticia", start: at, end: at, attendees: [{ email: "uno@example.com" }] };
  const count = (method: string) => google.requests.filter((r) => r.method === method).length;
  beforeEach(() => {
    google = new SimulatedCalendar();
    waits = [];
    expired = 0;
    forgetToken();
  });

  it("asks only for the events of one's own calendars", () => {
    expect(CALENDAR_SCOPE).toBe("https://www.googleapis.com/auth/calendar.events.owned");
  });

  it("writes in primary telling the guests, and says when the event is not as it was read", async () => {
    const calendar = client();
    expect(await calendar.get("abc123")).toBeUndefined();
    expect(await calendar.insert(event)).toBe(true);
    expect(await calendar.insert(event)).toBe(false);
    const stored = (await calendar.get("abc123"))!;
    expect(stored.start).toEqual({ dateTime: "2026-12-23T16:00:00.000Z", timeZone: "America/Mexico_City" });
    expect(await calendar.patch("abc123", { summary: "otra" }, '"old"')).toBe(false);
    expect(await calendar.patch("abc123", { summary: "otra" }, stored.etag)).toBe(true);
    expect(await calendar.delete("abc123", stored.etag)).toBe(false);
    expect(await calendar.delete("abc123")).toBe(true);
    // Already gone: 410, and 404 for one that never was.
    expect(await calendar.delete("abc123")).toBe(true);
    expect(await calendar.delete("never")).toBe(true);
    for (const r of google.requests.filter((r) => r.method !== "GET")) {
      expect(r.url).toContain("/calendar/v3/calendars/primary/events");
      expect(r.url).toContain("sendUpdates=all");
    }
    expect(google.emails.map((e) => e.method)).toEqual(["POST", "PATCH", "DELETE"]);
  });

  it("retries a busy Google, never an insert", async () => {
    const calendar = client();
    const busy = [{ status: 429 }, { status: 403, reason: "rateLimitExceeded" }];
    google.fail = () => busy.shift();
    expect(await calendar.get("abc123")).toBeUndefined();
    expect(waits).toHaveLength(2);
    google.fail = () => ({ status: 503 });
    await expect(calendar.insert(event)).rejects.toMatchObject({ code: "failure", message: "Google Calendar respondió con un error (503). Inténtalo de nuevo." });
    expect(count("POST")).toBe(1);
  });

  it.each([
    [{ status: 401 }, "expired"],
    [{ status: 403, reason: "insufficientPermissions" }, "scope-missing"],
    ["offline", "offline"],
    ["lost", "offline"],
  ] as const)("says in Spanish what happened, without the token or the guest: %j", async (failure, code) => {
    google.fail = () => failure;
    const error = await client().insert(event).catch((e: Error) => e);
    expect(error).toMatchObject({ code });
    expect((error as Error).message).not.toContain(google.token);
    expect((error as Error).message).not.toContain("@");
    expect(expired).toBe(code === "expired" ? 1 : 0);
  });

  it.each(['{"error":{"code":401}}', '{"error":"invalid_token"}', "{}", "null"])("treats an error without the usual list by its status: %s", async (body) => {
    let status = 401;
    let asked = 0;
    const calendar = createCalendar({ token: () => "t", expired: () => void expired++, wait: async () => {}, fetch: async () => (asked++, new Response(body, { status })) });
    await expect(calendar.get("abc123")).rejects.toMatchObject({ code: "expired" });
    status = 503;
    await expect(calendar.get("abc123")).rejects.toMatchObject({ code: "failure" });
    expect([expired, asked]).toEqual([1, 5]);
  });

  it("without permission it does not even try", async () => {
    await expect(createCalendar({ fetch: google.fetch }).get("abc123")).rejects.toMatchObject({ code: "expired" });
    expect(google.requests).toEqual([]);
  });
});
