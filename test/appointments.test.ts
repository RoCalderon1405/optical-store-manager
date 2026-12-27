/** Appointments: the pure rules. Fictional data only. */
import { describe, expect, it, test } from "vitest";
import { type AppointmentData, appointmentData, appointmentSchema, calendarLink, endOf, overlap, overlapping, parseAppointment, reminderText, STATUSES } from "../src/modules/appointments/domain";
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
