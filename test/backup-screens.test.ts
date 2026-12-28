import { describe, expect, it } from "vitest";
import { type Conflict, observe, overdue, RowMismatchError, recordBackup } from "../src/modules/backup/domain";
import { driveWarnings, messageOf, patientName, subjectOf, textOf } from "../src/modules/backup/screens/describe";
import { examData, parseExam } from "../src/modules/exams/domain";
import { DatabaseError } from "../src/core/database/errors";

const eye = { sphere: "-1.00", cylinder: "", axis: "", addition: "", acuity: "" };
const exam = { date: "2026-12-23", right: eye, left: eye, pupillaryDistance: "62", notes: "" };

describe("a conflict put into words", () => {
  it.each([
    ["patient/p1/name", "Nombre", "text", "p1"],
    ["patient/p1/birth_date", "Fecha de nacimiento", "date", "p1"],
    ["patient/p1/guardian_phone", "Teléfono del tutor", "phone", "p1"],
    ["exam/p1/e1", "Examen de la vista", "exam", "p1"],
    ["product/x1", "Producto del inventario", "product", undefined],
    ["setting/store-name", "Nombre", "text", undefined],
    ["setting/brand", "Logo y colores", "brand", undefined],
    ["setting/store-phone", "WhatsApp", "phone", undefined],
    ["setting/store-address", "Dirección de la óptica", "text", undefined],
    ["setting/password", "Contraseña", "password", undefined],
    ["setting/store-time-zone", "Zona horaria", "timeZone", undefined],
    ["setting/something-new", "Otro dato", "unknown", undefined],
  ])("names %s", (key, label, kind, patientId) => {
    expect(subjectOf(key)).toEqual({ label, kind, ...(patientId && { patientId }) });
  });

  it("shows each value as it is read, and never fails on a damaged one", () => {
    expect(textOf("phone", "4495550101")).toBe("449 555 0101");
    expect(textOf("date", "1990-05-01")).toBe("1 de mayo de 1990");
    expect(textOf("text", "")).toBe("Sin dato");
    expect(textOf("date", "ayer")).toBe("No se puede mostrar");
    expect(textOf("date", "2026-13-45")).toBe("No se puede mostrar");
    expect(textOf("unknown", "secreto")).toBe("No se puede mostrar");
  });

  it("names a time zone as it is chosen, not by its code", () => {
    expect(textOf("timeZone", "America/Cancun")).toBe("Quintana Roo");
    expect(textOf("timeZone", "")).toBe("La de este dispositivo");
    expect(textOf("timeZone", "Europe/Madrid")).toBe("No se puede mostrar");
  });

  it("finds whose data it is", () => {
    const conflicts: Conflict[] = [{ id: "1", key: "patient/p2/name", options: [{ value: "", here: false }, { value: "Persona del Archivo", here: false }] }];
    expect(patientName("p1", [{ id: "p1", name: "Persona Ficticia" }], conflicts)).toBe("Persona Ficticia");
    expect(patientName("p2", [], conflicts)).toBe("Persona del Archivo");
    expect(patientName("p3", [], conflicts)).toBe("Paciente");
  });

  it.each(["", "{", "null", "[]", '"texto"', "{}", JSON.stringify({ ...exam, right: null }), JSON.stringify({ ...exam, date: "hoy" })])(
    "reads nothing from the damaged exam %j", (value) => expect(parseExam(value)).toBeUndefined());

  it("reads back a stored exam", () => expect(parseExam(examData(exam))).toEqual(exam));
});

describe("what is said when something fails", () => {
  it("passes on the messages written for the person", () => {
    const full = "No se pudo usar el almacenamiento de este dispositivo; no se cambió nada. Puede faltar espacio libre: revísalo y vuelve a intentar.";
    expect(messageOf(new DatabaseError("failure", full))).toBe(full);
    expect(messageOf(new RowMismatchError("payment"))).toBe("Un mismo pago aparece con datos distintos; no se cambió nada.");
  });
  it.each([new DatabaseError("unexpected", "SQLITE_CONSTRAINT: CHECK constraint failed"), new Error("Failed query: select"), "texto"])(
    "never shows a technical message nor promises that nothing changed: %s", (e) => {
      expect(messageOf(e)).toBe("Algo falló y no se pudo terminar. Recarga la app, revisa tus datos y vuelve a intentar.");
    });
});

describe("three days without a backup", () => {
  const at = (day: number, hour = 0) => new Date(Date.UTC(2026, 0, day, hour));
  const start = observe({}, { a: 1 }, at(1));

  it("counts from the first change without a backup, not from the latest", () => {
    const later = observe(start, { a: 5 }, at(3));
    expect(later.since).toBe(at(1).toISOString());
    expect(overdue(later.since, new Date(at(4).getTime() - 1))).toBe(false);
    expect(overdue(later.since, at(4))).toBe(true);
  });

  it("never warns with nothing pending", () => {
    expect(observe({}, {}, at(1)).since).toBeUndefined();
    const saved = recordBackup(start, { a: 1 }, at(2), { a: 1 }, at(2));
    expect(saved.since).toBeUndefined();
    expect(overdue(saved.since, at(30))).toBe(false);
  });

  it("a backup only covers what it had: later changes count from when it was made", () => {
    const state = recordBackup(start, { a: 1 }, at(2), { a: 2 }, at(2, 1));
    expect(state).toMatchObject({ since: at(2).toISOString(), last: { time: at(2).toISOString(), vector: { a: 1 } } });
    // A file from another device's numbers does not erase what was covered before.
    expect(recordBackup(state, { b: 3 }, at(3), { a: 1, b: 3 }, at(3)).since).toBeUndefined();
  });

  it("a clock moved backwards delays the warning by three days at most", () => {
    const back = observe(observe({}, { a: 1 }, at(20)), { a: 1 }, at(2));
    expect(back.since).toBe(at(2).toISOString());
    expect(overdue(back.since, at(5))).toBe(true);
  });
});

it("says what was wrong with the backups in Drive without names or codes", () => {
  expect(driveWarnings([{ code: "not-deleted" }])).toEqual([]);
  const all = driveWarnings([{ code: "invalid-file" }, { code: "other-store" }, { code: "newer-version" }, { code: "row-mismatch", message: new RowMismatchError("stock_movement").message }]);
  expect(all).toHaveLength(3);
  expect(all[0]).toBe("Un mismo movimiento de inventario aparece con datos distintos; no se cambió nada.");
  expect(all.join(" ")).not.toMatch(/gestor_|\.gop|invalid-file|other-store/);
});
