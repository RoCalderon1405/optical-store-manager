import { describe, expect, it } from "vitest";
import type { PatientDraft } from "../src/modules/patients/domain";
import {
  fromRegistration, readRegistrationLink, readRegistrationMessage, registrationLink, registrationMessage,
} from "../src/modules/patients/registration";
import { whatsappLink } from "../src/shared/validation";

const draft = (data: Partial<PatientDraft> = {}): PatientDraft =>
  ({ name: "Ana Ruiz Ficticia", phone: "4495550101", email: "", birthDate: "", guardianName: "", guardianPhone: "", ...data });
const basic = { name: "Ana Ruiz Ficticia", phone: "4495550101" };
const message = registrationMessage("Óptica Ficticia", draft());

describe("registration message", () => {
  it("is one labelled line per field that has something", () => {
    expect(message).toBe("Registro para Óptica Ficticia\nNombre: Ana Ruiz Ficticia\nTeléfono: 4495550101");
  });
  it("reads back a minor with a guardian and unusual characters", () => {
    const minor = draft({
      name: "Iñaki Peña & Núñez #2 👨‍👩‍👦", email: "_inaki@example.com", birthDate: "2015-03-09",
      guardianName: "María José Ficticia", guardianPhone: "449 555 0102",
    });
    expect(readRegistrationMessage(registrationMessage("Óptica Ñandú 👓", minor))).toEqual(minor);
  });
  it("never lets a value create another line", () => {
    for (const breaker of ["\n", "\r\n", "\r", "\u2028", "\u2029", "\u0085", " "]) {
      const name = `Ana${breaker}Teléfono: 4495550199${breaker}Registro para otra`;
      const text = registrationMessage(`Óptica${breaker}Ficticia`, draft({ name }));
      expect(text.split("\n")).toHaveLength(3);
      expect(readRegistrationMessage(text)).toEqual({ name: "Ana Teléfono: 4495550199 Registro para otra", phone: "4495550101" });
    }
  });
  it.each([
    ["CRLF", message.replace(/\n/g, "\r\n")],
    ["direction marks and NBSP", `\u200E${message.replace(/: /g, ":\u00A0\u200F").replace(/\n/g, "  \n\u202A  ")}\u202C`],
    ["bold and italic labels", "*Registro para* Óptica Ficticia\n*Nombre:* Ana Ruiz Ficticia\n_Teléfono_: 4495550101"],
    ["a copied chat line", `[10:32, 23/12/2026] Ana: ${message}`],
    ["chat around it", `Hola, te mando mis datos para el Registro para mi lente\n${message}\n\n¡Gracias!\nNota: llego a las 5`],
    ["decomposed accents", message.normalize("NFD")],
  ])("tolerates %s", (_, text) => {
    expect(readRegistrationMessage(text)).toEqual(basic);
  });
  it("never mixes two registrations", () => {
    const other = registrationMessage("Óptica Ficticia", draft({ name: "Beto Ficticio", phone: "4495550103" }));
    for (const text of [`${message}\n${other}`, `[10:32] Ana: ${message}\n[10:33] Beto: ${other}`, `${message}\n${message}`, `${message}\nRegistro para X\nNombre: Beto Ficticio`])
      expect(readRegistrationMessage(text)).toBe("several");
  });
  it("rejects a repeated label", () => {
    for (const extra of ["Nombre: Beto Ficticio", "Teléfono: 4495550103", "*Teléfono:* 4495550101", "Correo:\nCorreo: a@example.com"])
      expect(readRegistrationMessage(`${message}\n${extra}`)).toBeUndefined();
  });
  it.each([
    "", "Hola, ¿a qué hora abren?", "Nombre: Ana Ruiz Ficticia\nTeléfono: 4495550101", "Registro para Óptica Ficticia",
    "Registro para Óptica Ficticia\nNombre: Ana Ruiz Ficticia", "Registro para Óptica Ficticia\nTeléfono: 4495550101",
    "Registro para Óptica Ficticia\nNombre:\nTeléfono: 4495550101", `${message}\n${"x".repeat(20_000)}`,
  ])("is not a registration: %j", (text) => {
    expect(readRegistrationMessage(text)).toBeUndefined();
  });
  it("leaves values to the form, but cuts absurd ones", () => {
    expect(readRegistrationMessage("Registro para X\nNombre: A\nTeléfono: no tengo")).toEqual({ name: "A", phone: "no tengo" });
    expect(readRegistrationMessage(`Registro para X\nNombre: ${"a".repeat(5000)}\nTeléfono: 1`))
      .toEqual({ name: "a".repeat(200), phone: "1" });
  });
});

describe("registration link", () => {
  const store = { name: "Óptica Ñandú & Cía #1", phone: "4495550101", primary: "#7A3419", accent: "#B0532B" };

  it("carries the store in the fragment and reads it back", () => {
    const url = new URL(registrationLink("https://example.com", store));
    expect([url.pathname, url.search]).toEqual(["/registro", ""]);
    expect(readRegistrationLink(url.hash)).toEqual(store);
  });
  it("needs a name and a phone", () => {
    for (const hash of ["", "#", "#%", "#name=X", "#phone=4495550101", "#name=%20&phone=4495550101", "#name=X&phone=449555", `#name=${"x".repeat(61)}&phone=4495550101`])
      expect(readRegistrationLink(hash)).toBeUndefined();
  });
  it("leaves out colors that are not readable ones", () => {
    for (const color of ["", "red", "#FFF", "#FFF3B0", "#7A3419;}body{display:none", "url(https://example.com)", "#zzzzzz"]) {
      const hash = `#${new URLSearchParams({ ...store, primary: color })}`;
      expect(readRegistrationLink(hash)).toEqual({ name: store.name, phone: store.phone, accent: store.accent });
    }
    expect(readRegistrationLink("#name=X&phone=4495550101")).toEqual({ name: "X", phone: "4495550101" });
  });
});

describe("WhatsApp link", () => {
  it("opens the store's chat, or asks for one without a phone", () => {
    const text = "Nombre: Ñ & #\n👓";
    const url = new URL(whatsappLink("4495550101", text));
    expect([url.origin, url.pathname, url.searchParams.get("text")]).toEqual(["https://wa.me", "/524495550101", text]);
    for (const phone of [undefined, "", "abc"]) expect(whatsappLink(phone, "a b")).toBe("https://wa.me/?text=a%20b");
  });
});

describe("filling the form from a registration", () => {
  it("leaves blank what did not come", () => {
    expect(fromRegistration(basic)).toEqual({ draft: draft(), unreadDate: "" });
  });
  it("returns apart a birth date the date field could not show", () => {
    for (const birthDate of ["09/03/2015", "2015-02-30", "0000-01-01"])
      expect(fromRegistration({ ...basic, birthDate })).toEqual({ draft: draft(), unreadDate: birthDate });
    expect(fromRegistration({ ...basic, birthDate: "2015-03-09" })).toEqual({ draft: draft({ birthDate: "2015-03-09" }), unreadDate: "" });
  });
});
