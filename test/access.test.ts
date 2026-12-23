import { describe, expect, it } from "vitest";
import { AccessError, confirmsCode, fieldErrors, newAccess, recovery } from "../src/modules/access/domain";

const errorsOf = (input: unknown, schema: typeof newAccess | typeof recovery = newAccess) => {
  const r = schema.safeParse(input);
  return r.success ? {} : fieldErrors(r.error);
};
const person = { email: "persona@example.com", password: "clave larga 1", repeat: "clave larga 1" };

describe("access rules", () => {
  it("cleans the email and leaves the password as typed", () => {
    expect(newAccess.parse({ email: " Persona@Example.com ", password: "  con espacios  ", repeat: "  con espacios  " }))
      .toEqual({ email: "persona@example.com", password: "  con espacios  ", repeat: "  con espacios  " });
  });
  it("asks for 10 characters, counted after NFC", () => {
    expect(errorsOf({ ...person, password: "123456789", repeat: "123456789" })).toEqual({ password: "Usa al menos 10 caracteres" });
    expect(errorsOf({ ...person, password: "1234567890", repeat: "1234567890" })).toEqual({});
    // Nine letters typed as letter plus accent are still nine.
    const nine = "e\u0301".repeat(9);
    expect(errorsOf({ ...person, password: nine, repeat: nine })).toHaveProperty("password");
  });
  it("compares the repetition in NFC and without trimming", () => {
    expect(errorsOf({ ...person, password: "contrase\u00f1a1", repeat: "contrasen\u0303a1" })).toEqual({});
    expect(errorsOf({ ...person, repeat: `${person.password} ` })).toEqual({ repeat: "Las contraseñas no coinciden" });
  });
  it("reports every empty field, one message each", () => {
    expect(Object.keys(errorsOf({ email: "", password: "", repeat: "" })!).sort()).toEqual(["email", "password"]);
    expect(Object.keys(errorsOf({ code: " ", password: "", repeat: "" }, recovery)!).sort()).toEqual(["code", "password"]);
  });
  it("accepts only the last 4 characters of the code, in any form", () => {
    const code = "ABCD-EFGH-JKLM-NPQR-STUV-WXYZ-2345";
    for (const typed of ["2345", " 23-45 ", "23 45"]) expect(confirmsCode(code, typed)).toBe(true);
    expect(confirmsCode("AAAA-WXYZ", "wxyz")).toBe(true);
    for (const typed of ["", "345", "12345", "2346", code]) expect(confirmsCode(code, typed)).toBe(false);
  });
  it("shows a use case rejection on its field and nothing for other failures", () => {
    expect(fieldErrors(new AccessError("code", "Mal"))).toEqual({ code: "Mal" });
    expect(fieldErrors(new Error("disco"))).toBeUndefined();
  });
});
