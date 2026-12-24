import { describe, expect, it } from "vitest";
import { type Conflict, PaymentMismatchError } from "../src/modules/backup/domain";
import { messageOf, patientName, subjectOf, textOf } from "../src/modules/backup/screens/describe";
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
    ["setting/store-name", "Nombre", "text", undefined],
    ["setting/brand", "Logo y colores", "brand", undefined],
    ["setting/store-phone", "WhatsApp", "phone", undefined],
    ["setting/password", "Contraseña", "password", undefined],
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
    expect(messageOf(new PaymentMismatchError())).toBe(new PaymentMismatchError().message);
  });
  it.each([new DatabaseError("unexpected", "SQLITE_CONSTRAINT: CHECK constraint failed"), new Error("Failed query: select"), "texto"])(
    "never shows a technical message nor promises that nothing changed: %s", (e) => {
      expect(messageOf(e)).toBe("Algo falló y no se pudo terminar. Recarga la app, revisa tus datos y vuelve a intentar.");
    });
});
