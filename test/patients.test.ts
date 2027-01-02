import { describe, expect, it, test } from "vitest";
import { age, changesOf, contactPhone, isMinor, type Patient, patientSchema, samePhone, searchPatients } from "../src/modules/patients/domain";
import { showPhone } from "../src/shared/validation";

const TODAY = "2026-12-23";
const adult = { name: "Ana Ruiz", phone: "4495550101" };
const stored = (data: Partial<Patient>): Patient =>
  ({ id: "p", name: "Ana Ruiz Ficticia", phone: "4495550101", email: "", birthDate: "", guardianName: "", guardianPhone: "", ...data });
const parse = (data: object) => patientSchema(TODAY).safeParse({ ...adult, ...data });
const messages = (data: object) => parse(data).error?.issues.map((i) => [i.path[0], i.message]);

describe("patient validation", () => {
  it("starts each word of a name with a capital and leaves the rest as typed", () => {
    const saved = patientSchema(TODAY).parse({ ...adult, name: "  ána  de la McGregor ", guardianName: "luis ñandú" });
    expect([saved.name, saved.guardianName]).toEqual(["Ána De La McGregor", "Luis Ñandú"]);
  });

  it("cleans what was typed and fills what is absent with ''", () => {
    expect(patientSchema(TODAY).parse({ name: "  Ana    Ruiz  ", phone: "+52 1 449-555 0101" }))
      .toEqual({ name: "Ana Ruiz", phone: "4495550101", email: "", birthDate: "", guardianName: "", guardianPhone: "" });
    expect(parse({ email: "  ANA@Ejemplo.COM " }).data?.email).toBe("ana@ejemplo.com");
    for (const phone of ["449 555 0101", "+52 449-555-0101"]) expect(parse({ phone }).data?.phone).toBe("4495550101");
  });
  it("says in Spanish what is wrong", () => {
    expect(messages({ name: " a " })).toEqual([["name", "Escribe el nombre completo"]]);
    expect(messages({ name: "x".repeat(121) })).toEqual([["name", "Usa 120 caracteres como máximo"]]);
    expect(messages({ phone: "449555" })).toEqual([["phone", "El teléfono debe tener 10 dígitos"]]);
    expect(messages({ email: "ana@" })).toEqual([["email", "Correo no válido"]]);
  });
  it("accepts only real birth dates, from 1900 to today", () => {
    for (const birthDate of ["", "1900-01-01", TODAY, "2024-02-29"]) expect(parse({ birthDate, guardianName: "Tutora Ficticia" }).success).toBe(true);
    for (const birthDate of ["1899-12-31", "2023-02-29", "2026-13-01", "23/12/2000"])
      expect(messages({ birthDate })).toEqual([["birthDate", "Fecha de nacimiento no válida"]]);
    expect(messages({ birthDate: "2026-12-24" })).toEqual([["birthDate", "La fecha de nacimiento no puede ser futura"]]);
  });
  it("asks a minor for a guardian, with an optional 10 digit phone", () => {
    const birthDate = "2015-05-01";
    expect(messages({ birthDate, guardianName: "   " })).toEqual([["guardianName", "Escribe el nombre de su mamá, papá o tutor"]]);
    expect(messages({ birthDate, guardianName: "Tutora Ficticia", guardianPhone: "123" })).toEqual([["guardianPhone", "El teléfono debe tener 10 dígitos"]]);
    expect(parse({ birthDate, guardianName: "Tutora Ficticia" }).success).toBe(true);
    expect(parse({ birthDate, guardianName: " Tutora  Ficticia ", guardianPhone: "449 555 0102" }).data)
      .toMatchObject({ guardianName: "Tutora Ficticia", guardianPhone: "4495550102" });
  });
  it("keeps the guardian of an adult as typed, without demanding anything", () => {
    for (const birthDate of ["", "1980-05-01"])
      expect(parse({ birthDate, guardianPhone: "123" }).data).toMatchObject({ guardianName: "", guardianPhone: "123" });
  });
});

describe("age", () => {
  it("changes on the birthday, not the day before", () => {
    expect(age("2008-12-23", "2026-12-22")).toBe(17);
    expect(age("2008-12-23", "2026-12-23")).toBe(18);
    expect(isMinor("2008-12-23", "2026-12-22")).toBe(true);
    expect(isMinor("2008-12-23", "2026-12-23")).toBe(false);
    expect(isMinor("", "2026-12-23")).toBe(false);
  });
  it("turns a 29 February birthday on 1 March in common years", () => {
    expect(age("2008-02-29", "2026-02-28")).toBe(17);
    expect(age("2008-02-29", "2026-03-01")).toBe(18);
    expect(age("2008-02-29", "2028-02-29")).toBe(20);
  });
});

describe("searching", () => {
  const list = [
    stored({ id: "1", name: "Zoila Núñez Ficticia", phone: "4495550101" }),
    stored({ id: "2", name: "Álvaro Peña Ficticio", phone: "4495550202" }),
    stored({ id: "3", name: "Beto Peña Ficticio", phone: "4491110000", guardianPhone: "4495550303" }),
  ];
  const found = (text: string) => searchPatients(text, list).map((p) => p.id);
  it("ignores accents and case, and takes the words in any order", () => {
    expect(found("NUNEZ zoi")).toEqual(["1"]);
    expect(found("ficticio pena")).toEqual(["2", "3"]);
    expect(found("pena zoila")).toEqual([]);
  });
  it("sorts by name in Spanish, also with nothing typed", () => {
    expect(found("  ")).toEqual(["2", "3", "1"]);
  });
  it("looks up digits in the phone and in the guardian's", () => {
    expect(found("0303")).toEqual(["3"]);
    expect(found("449-555 02")).toEqual(["2"]);
    expect(found("+52 449 555 0101")).toEqual(["1"]);
    expect(found("zoila 0303")).toEqual([]);
  });
  it("warns about who has the same phone", () => {
    expect(samePhone(list, "449 555 0101").map((p) => p.id)).toEqual(["1"]);
    expect(samePhone(list, "449 555 0303")).toEqual([]);
    expect(samePhone(list, "449")).toEqual([]);
  });
});

describe("changes of a form", () => {
  const patient = stored({ email: "ana@ejemplo.com" });
  it("sends nothing when the same is typed differently", () => {
    expect(changesOf(patient, { ...patient, name: " Ana  Ruiz Ficticia", phone: "449 555 0101", email: "ANA@ejemplo.com " })).toEqual({});
  });
  it("sends only what changed, also what was cleared or is not valid", () => {
    expect(changesOf(patient, { ...patient, email: "" })).toEqual({ email: "" });
    expect(changesOf(patient, { ...patient, phone: "1", birthDate: "1990-01-01" })).toEqual({ phone: "1", birthDate: "1990-01-01" });
  });
});

describe("showing a phone", () => {
  it("groups 10 digits 3-3-4 and leaves anything else as it is", () => {
    expect(showPhone("4495550101")).toBe("449 555 0101");
    for (const other of ["", "449555010", "44955501010", "+524495550101", "449 555 0101"]) expect(showPhone(other)).toBe(other);
  });
});

test("the phone to reach: a minor's guardian first, and the guardian's when there is no other", () => {
  const of = (birthDate: string, phone: string, guardianPhone: string) => contactPhone({ birthDate, phone, guardianPhone }, "2026-12-23");
  expect([of("2015-01-01", "1", "2"), of("2015-01-01", "1", ""), of("1980-01-01", "1", "2"), of("", "", "2"), of("", "", "")]).toEqual(["2", "1", "1", "2", ""]);
});
