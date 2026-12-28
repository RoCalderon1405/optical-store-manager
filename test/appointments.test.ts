/** Appointments: the pure rules. Fictional data only. */
import { describe, expect, it, test } from "vitest";
import {
  type AppointmentData, appointmentData, appointmentSchema, calendarLink, CANCELLED, endOf, eventOf, guestsOf, type Invitation, invitationOfEvent,
  invitationText, isPending, nextStep, overlap, overlapping, parseAppointment, reminderText, STATUSES, wantedInvitation,
} from "../src/modules/appointments/domain";
import { subjectOf } from "../src/modules/backup/screens/describe";

const appointment: AppointmentData = { patientId: "p", date: "2026-12-23", start: "10:00", minutes: 30, reason: "Revisión ficticia", status: "Programada", invite: false };
const at = (start: string, minutes = 30, more: Partial<AppointmentData> = {}) => ({ ...appointment, start, minutes, ...more });

test("what an appointment accepts", () => {
  const ok = (changes: Partial<AppointmentData>) => appointmentSchema.safeParse({ ...appointment, ...changes }).success;
  for (const good of [{}, { minutes: 5 }, { minutes: 480 }, { start: "00:00" }, { start: "23:30" }, { reason: "" }, { reason: "x".repeat(200) }, { date: "2020-01-01" }])
    expect(ok(good)).toBe(true);
  for (const bad of [
    { minutes: 4 }, { minutes: 481 }, { minutes: 30.5 }, { minutes: NaN }, { start: "24:00" }, { start: "9:00" }, { start: "10:60" },
    { start: "23:31" }, { date: "2026-02-30" }, { patientId: "" }, { reason: "x".repeat(201) }, { status: "Otra" as never },
  ]) expect(ok(bad)).toBe(false);
  expect(appointmentSchema.safeParse(at("23:31")).error!.issues[0]!.message).toBe("La cita debe terminar el mismo día");
});

describe("time", () => {
  test("the end, also at midnight", () => {
    expect(endOf(at("09:45", 30))).toBe("10:15");
    expect(endOf(at("23:30", 30))).toBe("24:00");
  });

  test("touching ends do not overlap; another date neither", () => {
    expect(overlap(at("10:00"), at("10:30"))).toBe(false);
    expect(overlap(at("10:30"), at("10:00"))).toBe(false);
    expect(overlap(at("10:00"), at("10:29"))).toBe(true);
    expect(overlap(at("10:00", 120), at("10:30", 5))).toBe(true);
    expect(overlap(at("23:00", 60), at("23:55", 5))).toBe(true);
    expect(overlap(at("10:00"), at("10:00", 30, { date: "2026-12-24" }))).toBe(false);
  });

  test("Cancelada and No asistió do not take up time", () => {
    expect(STATUSES.filter((status) => overlap(at("10:00"), at("10:00", 30, { status })))).toEqual(["Programada", "Atendida"]);
  });

  test("the overlapping ones of a list", () => {
    const list = [at("09:00"), at("10:00", 60), at("10:30"), at("10:45", 30, { status: "Cancelada" }), at("12:00")];
    expect(overlapping(list)).toEqual([list[1], list[2]]);
    expect(overlapping([])).toEqual([]);
  });
});

test("what arrives from another device is parsed, not trusted", () => {
  expect(parseAppointment(appointmentData(appointment))).toEqual(appointment);
  for (const bad of ["{", "null", "{}", appointmentData(at("23:45")), appointmentData(at("10:00", 0)), appointmentData({ ...appointment, date: "2026-13-01" })])
    expect(parseAppointment(bad)).toBeUndefined();
  expect(subjectOf("appointment/a")).toEqual({ label: "Cita", kind: "appointment" });
});

describe("telling the patient", () => {
  // What a record holds, with what must never leave the device.
  const a = { date: "2026-12-23", start: "10:00", minutes: 30, reason: "Revisión ficticia", patientName: "Ana Ficticia" };
  const store = { name: "Óptica Ñ & Co #1", address: "Calle Ficción & 5 # 2." };

  it("says the store, when and where, leaving out what is missing", () => {
    expect(reminderText(a, store)).toBe("Hola. Te esperamos en Óptica Ñ & Co #1 el miércoles, 23 de diciembre de 2026 a las 10:00. Dirección: Calle Ficción & 5 # 2. Si necesitas cambiar tu cita, responde a este mensaje.");
    expect(reminderText(a, { name: null, address: null })).toBe("Hola. Te esperamos el miércoles, 23 de diciembre de 2026 a las 10:00. Si necesitas cambiar tu cita, responde a este mensaje.");
  });

  it("fills in the calendar event, with everything encoded", () => {
    const link = calendarLink(a, store, "America/Tijuana");
    expect(link.startsWith("https://calendar.google.com/calendar/render?action=TEMPLATE&")).toBe(true);
    expect(link).not.toMatch(/[ #Ññó]/);
    expect(Object.fromEntries(new URL(link).searchParams)).toEqual({ action: "TEMPLATE", text: "Cita en Óptica Ñ & Co #1", dates: "20261223T100000/20261223T103000", ctz: "America/Tijuana", location: store.address });
    const bare = new URL(calendarLink(a, { name: null, address: null }, "America/Cancun")).searchParams;
    expect([bare.get("text"), bare.has("location")]).toEqual(["Cita en la óptica", false]);
  });

  it("ends on the next day at midnight", () => {
    const dates = (date: string, start: string, minutes: number) => new URL(calendarLink({ date, start, minutes }, store, "America/Mexico_City")).searchParams.get("dates");
    expect(dates("2026-12-31", "23:30", 30)).toBe("20261231T233000/20270101T000000");
    expect(dates("2026-12-23", "23:50", 5)).toBe("20261223T235000/20261223T235500");
  });

  it("never carries the patient or the reason", () => {
    const sent = reminderText(a, store) + decodeURIComponent(calendarLink(a, store, "America/Tijuana").replace(/\+/g, " "));
    expect(sent).not.toMatch(/Ana|Revisión/);
  });
});

describe("invitations", () => {
  const today = "2026-12-23";
  const invited: AppointmentData = { ...appointment, invite: true };
  const wanted = (changes: Partial<AppointmentData> = {}, mail = " Uno@Example.com ", before = false) =>
    wantedInvitation({ ...invited, ...changes }, mail, today, before);
  const event = { date: "2026-12-23", start: "10:00", minutes: 30, email: "uno@example.com" };

  test("when there is an event, when the one sent is cancelled and when nothing is done", () => {
    expect(wanted()).toEqual(event);
    expect(wanted({ date: "2027-01-05" }, "uno@example.com", true)).toEqual({ ...event, date: "2027-01-05" });
    for (const [changes, mail] of [[{ status: "Cancelada" }], [{ invite: false }], [{}, ""], [{}, "no es correo"]] as const) {
      expect(wanted(changes, mail, true)).toBe("none");
      expect(wanted(changes, mail, false)).toBeUndefined();
    }
    for (const changes of [{ status: "Atendida" }, { status: "No asistió" }, { date: "2026-12-22" }, { date: "2026-12-22", status: "Cancelada" }] as const)
      expect(wanted(changes, "uno@example.com", true)).toBeUndefined();
  });

  const invitation: Invitation = { ...event, timeZone: "America/Mexico_City" };
  const place = { name: "Óptica Ficticia", address: "Calle Falsa 1" };

  test("the event says only the store, when and where; one that ends at midnight is on the next day", () => {
    expect(eventOf(invitation, place)).toEqual({
      summary: "Cita en Óptica Ficticia",
      location: "Calle Falsa 1",
      start: { dateTime: "2026-12-23T10:00:00", timeZone: "America/Mexico_City" },
      end: { dateTime: "2026-12-23T10:30:00", timeZone: "America/Mexico_City" },
    });
    expect(eventOf({ ...invitation, start: "23:30" }, { name: null, address: null })).toMatchObject({
      summary: "Cita en la óptica", location: "", end: { dateTime: "2026-12-24T00:00:00" },
    });
  });

  test("what Google has is read back in the zone of the event, whatever offset it answers in", () => {
    const google = {
      start: { dateTime: "2026-12-23T17:00:00+01:00", timeZone: "America/Mexico_City" },
      end: { dateTime: "2026-12-23T16:30:00Z" },
      attendees: [{ email: "UNO@example.com" }],
    };
    expect(invitationOfEvent(google, "America/Tijuana")).toEqual(invitation);
    // Without a zone it is read in the store's.
    expect(invitationOfEvent({ ...google, start: { dateTime: google.start.dateTime } }, "America/Mexico_City")).toEqual(invitation);
    expect(invitationOfEvent({ start: { dateTime: "no" } }, "America/Mexico_City")).toBeUndefined();
    expect(invitationOfEvent({}, "America/Mexico_City")).toBeUndefined();
    expect(guestsOf({ attendees: [{ email: "tienda@example.com", organizer: true }, { email: "uno@example.com" }] })).toBe("uno@example.com");
    expect(guestsOf({ attendees: [{ email: "uno@example.com", organizer: true }] })).toBe("uno@example.com");
    expect(guestsOf({ attendees: [{ email: "dos@example.com" }, { email: "uno@example.com" }] })).toBe("dos@example.com,uno@example.com");
  });

  test("the fingerprint changes with what the patient is told and with nothing else", () => {
    for (const changes of [{ date: "2026-12-24" }, { start: "10:05" }, { minutes: 45 }, { timeZone: "America/Tijuana" }, { email: "dos@example.com" }])
      expect(invitationText({ ...invitation, ...changes })).not.toBe(invitationText(invitation));
    expect(invitationText({ ...invitation, ...place } as Invitation)).toBe(invitationText(invitation));
  });

  test("pending while what is wanted was not confirmed or another attempt is open", () => {
    const note = (sent = "", trying = "") => ({ sent, trying, different: "" });
    expect(isPending(note(), "a")).toBe(true);
    expect(isPending(note("a"), "a")).toBe(false);
    expect(isPending(note("a", "b"), "a")).toBe(true);
    expect(isPending(note("", "a"), "a")).toBe(true);
    expect(isPending(note(CANCELLED), CANCELLED)).toBe(false);
  });

  it.each([
    // wanted, sent, trying, what Google has, without force
    ["a", "", "", undefined, "insert"],
    ["a", CANCELLED, "", undefined, "insert"],
    ["a", "", "a", undefined, "insert"],
    ["a", "b", "", undefined, "different"],
    ["a", "", "", "a", "note"],
    ["a", "b", "", "b", "patch"],
    ["a", "c", "b", "b", "patch"],
    ["a", CANCELLED, "", CANCELLED, "patch"],
    ["a", "b", "", "x", "different"],
    ["a", "b", "", CANCELLED, "different"],
    ["a", "", "", "x", "different"],
    [CANCELLED, "b", "", "b", "delete"],
    [CANCELLED, "", "b", "b", "delete"],
    [CANCELLED, "b", "", undefined, "note"],
    [CANCELLED, "b", "", CANCELLED, "note"],
    [CANCELLED, "b", "", "x", "different"],
  ])("wanted %s, sent %s, trying %s, Google has %s: %s", (want, sent, trying, google, step) => {
    const note = { sent, trying, different: "" };
    expect(nextStep(want, note, google, false)).toBe(step);
    const forced = step !== "different" ? step : google === undefined ? "insert" : want === CANCELLED ? "delete" : "patch";
    expect(nextStep(want, note, google, true)).toBe(forced);
  });
});
