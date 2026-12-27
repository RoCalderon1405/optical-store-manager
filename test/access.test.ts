import { describe, expect, it } from "vitest";
import { DatabaseError } from "../src/core/database/errors";
import { EncryptionError } from "../src/core/encryption/encryption";
import { AccessError, confirmsCode, fieldErrors, newAccess, openingByCode, openingByPassword, openingError, recovery } from "../src/modules/access/domain";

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

describe("opening a backup", () => {
  it("asks for the file and for the secret, each at its field", () => {
    const missing = (r: { error?: Parameters<typeof fieldErrors>[0] }) => fieldErrors(r.error);
    expect(missing(openingByPassword.safeParse({ password: "" }))).toEqual({ file: "Elige el archivo de respaldo", password: "Escribe tu contraseña" });
    expect(missing(openingByCode.safeParse({ file: new Blob(), code: " " }))).toEqual({ code: "Escribe tu código de recuperación" });
    expect(openingByPassword.safeParse({ file: new Blob(), password: " x " }).data?.password).toBe(" x ");
  });
  it("puts each failure at its place, without technical detail", () => {
    const of = (e: unknown, secret: "password" | "code" = "password") => {
      const { field, message } = openingError(e, secret);
      return [field, message];
    };
    expect(of(new EncryptionError("secret", "x"))).toEqual(["password", "La contraseña no es correcta. Usa la que tenía tu óptica cuando se guardó el archivo."]);
    expect(of(new EncryptionError("secret", "x"), "code")[0]).toBe("code");
    expect(of(new EncryptionError("newer-version", "Actualízala."))).toEqual(["file", "Actualízala."]);
    expect(of(new DatabaseError("invalid-file", "No es válida. file is not a database"))[1]).not.toContain("database");
    expect(of(new DatabaseError("migration", "No se pudo. SQLITE_ERROR"))[1]).not.toContain("SQLITE");
    expect(of(new DatabaseError("failure", "Falta espacio; no se cambió nada."))).toEqual(["form", "Falta espacio; no se cambió nada."]);
    // Anything unknown may have happened after replacing: it does not say that nothing changed.
    for (const e of [new DatabaseError("unexpected", "SQLITE_ERROR"), new Error("boom")]) {
      expect(of(e)[0]).toBe("form");
      expect(of(e)[1]).not.toMatch(/SQLITE|boom|no se cambió/);
    }
  });
});
