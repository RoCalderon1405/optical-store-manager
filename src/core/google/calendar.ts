/** Events of the person's own Google Calendar (`primary`). Google emails the guests of what is written. */
import { CALENDAR_SCOPE } from "./auth";
import { type CallOptions, createCall } from "./call";

const EVENTS = "/calendar/v3/calendars/primary/events";

type Time = { dateTime?: string; date?: string; timeZone?: string };
export type CalendarEvent = {
  id?: string;
  etag?: string;
  /** "cancelled" for a deleted one, which keeps its id. */
  status?: string;
  summary?: string;
  location?: string;
  start?: Time;
  end?: Time;
  attendees?: { email: string; organizer?: boolean; responseStatus?: string }[];
};

export function createCalendar(options: CallOptions = {}) {
  const call = createCall("Google Calendar", CALENDAR_SCOPE, options);
  const path = (id: string) => `${EVENTS}/${encodeURIComponent(id)}`;
  /** false: the event is not as it was when it was read; read it again. */
  const write = (method: string, url: string, answers: Record<number, boolean>, event?: CalendarEvent, etag?: string) =>
    call(`${url}?sendUpdates=all`, async () => true, {
      method,
      headers: { ...(event && { "Content-Type": "application/json" }), ...(etag && { "If-Match": etag }) },
      body: event && JSON.stringify(event),
    }, 30_000, answers);

  return {
    /** undefined: there is none with that id. */
    get: (id: string) => call<CalendarEvent | undefined>(path(id), (r) => r.json(), {}, 30_000, { 404: undefined, 410: undefined }),
    /** false: that id is already taken. */
    insert: (event: CalendarEvent & { id: string }) => write("POST", EVENTS, { 409: false }, event),
    patch: (id: string, changes: CalendarEvent, etag?: string) => write("PATCH", path(id), { 404: false, 410: false, 412: false }, changes, etag),
    /** Already gone is what was wanted. */
    delete: (id: string, etag?: string) => write("DELETE", path(id), { 404: true, 410: true, 412: false }, undefined, etag),
  };
}
export type Calendar = ReturnType<typeof createCalendar>;
