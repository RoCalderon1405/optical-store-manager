/**
 * A simulated Google Calendar: the events of `primary` as the app uses them. One instance is one Google account;
 * use `fetch` in unit tests and `route` in the browser, on as many contexts as there are devices.
 */
import type { Route } from "@playwright/test";
import type { CalendarEvent } from "../src/core/google/calendar";

const PATH = "/calendar/v3/calendars/primary/events";
/** "offline" never arrives; "lost" is done by Google and its reply does not arrive. */
type Failure = { status: number; reason?: string } | "offline" | "lost";
type Reply = { status: number; body: string };
type Stored = CalendarEvent & { id: string; etag: string };

/** As Google answers: the moment with its offset, not the local text that was sent. */
function moment({ dateTime, timeZone }: NonNullable<CalendarEvent["start"]>) {
  if (!dateTime || !timeZone || /(Z|[+-]\d\d:\d\d)$/.test(dateTime)) return { dateTime, timeZone };
  const clock = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "medium" });
  const wall = Date.parse(`${dateTime}Z`);
  const offset = Date.parse(`${clock.format(wall).replace(" ", "T")}Z`) - wall;
  return { dateTime: new Date(wall - offset).toISOString(), timeZone };
}

export class SimulatedCalendar {
  events = new Map<string, Stored>();
  requests: { method: string; url: string; body?: CalendarEvent }[] = [];
  /** One for each guest that Google would email. */
  emails: { method: string; id: string; to: string }[] = [];
  token = "simulated-token";
  /** Return something to make a request fail. */
  fail: (method: string, url: URL) => Failure | undefined = () => undefined;
  private version = 0;

  private save(event: CalendarEvent & { id: string }) {
    const stored = { ...event, ...(event.start && { start: moment(event.start) }), ...(event.end && { end: moment(event.end) }), etag: `"${++this.version}"` };
    this.events.set(event.id, stored);
    return stored;
  }
  /** As a change made by hand or by another app: nobody is counted as emailed. */
  edit(id: string, changes: CalendarEvent) {
    this.save({ ...this.events.get(id)!, ...changes, id });
  }

  handle(method: string, address: string, headers: Headers, body?: string): Reply | "offline" {
    const url = new URL(address);
    const sent = body ? (JSON.parse(body) as CalendarEvent) : undefined;
    this.requests.push({ method, url: address, body: sent });
    const failure = this.fail(method, url);
    if (failure === "offline") return failure;
    const error = (status: number, reason = "") => ({ status, body: JSON.stringify({ error: { code: status, errors: [{ reason }] } }) });
    if (failure && failure !== "lost") return error(failure.status, failure.reason);
    if (url.origin !== "https://www.googleapis.com" || !url.pathname.startsWith(PATH)) return error(404, "notFound");
    if (headers.get("authorization") !== `Bearer ${this.token}`) return error(401, "authError");

    const id = decodeURIComponent(url.pathname.slice(PATH.length + 1));
    const found = this.events.get(id);
    let result: Reply;
    if (method === "GET") return found ? { status: 200, body: JSON.stringify(found) } : error(404, "notFound");
    const notify = (event: CalendarEvent & { id: string }) => {
      if (url.searchParams.get("sendUpdates") !== "all") return;
      for (const { email } of event.attendees ?? []) this.emails.push({ method, id: event.id, to: email });
    };
    if (method === "POST" && !id) {
      // What Google accepts as an id of one's own.
      if (!sent?.id || !/^[a-v0-9]{5,1024}$/.test(sent.id)) return error(400, "invalid");
      if (this.events.has(sent.id)) return error(409, "duplicate");
      const stored = this.save({ status: "confirmed", ...sent, id: sent.id });
      notify(stored);
      result = { status: 200, body: JSON.stringify(stored) };
    } else {
      if (!found) return error(404, "notFound");
      const match = headers.get("if-match");
      if (match && match !== found.etag) return error(412, "conditionNotMet");
      if (method === "PATCH") {
        const stored = this.save({ ...found, ...sent, id });
        notify(stored);
        result = { status: 200, body: JSON.stringify(stored) };
      } else if (method === "DELETE") {
        if (found.status === "cancelled") return error(410, "deleted");
        notify(this.save({ ...found, status: "cancelled" }));
        result = { status: 204, body: "" };
      } else return error(400, "badRequest");
    }
    return failure === "lost" ? "offline" : result;
  }

  fetch: typeof fetch = async (input, init = {}) => {
    const reply = this.handle(init.method ?? "GET", String(input), new Headers(init.headers), init.body as string | undefined);
    if (reply === "offline") throw new TypeError("Failed to fetch");
    return new Response(reply.status === 204 ? null : reply.body, { status: reply.status });
  };

  /** For `context.route("https://www.googleapis.com/**", calendar.route)`. */
  route = async (route: Route) => {
    const request = route.request();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, if-match", "access-control-allow-methods": "GET, POST, PATCH, DELETE" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const reply = this.handle(request.method(), request.url(), new Headers(await request.allHeaders()), request.postData() ?? undefined);
    if (reply === "offline") return route.abort("internetdisconnected");
    await route.fulfill({ status: reply.status, headers: cors, body: reply.body });
  };
}
