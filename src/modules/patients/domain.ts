/** Patients: what is valid to store, who is a minor and how they are searched. No database, network or clock. */
import { z } from "zod";
import { age, birthDate, cleanPhone, collapse, fullName, optionalEmail, phone } from "../../shared/validation";

export { age };

/** Every field is text; '' means absent. */
export type PatientDraft = {
  name: string;
  phone: string;
  email: string;
  birthDate: string;
  guardianName: string;
  guardianPhone: string;
};
export type Patient = PatientDraft & { id: string };

/** What was about to be written had changed in storage since the form was opened. */
export class StalePatientError extends Error {
  readonly code = "stale-patient";
  /** Not in the message: errors must not carry the data of anyone. */
  readonly stored: Patient;
  readonly fields: (keyof PatientDraft)[];
  constructor(stored: Patient, fields: (keyof PatientDraft)[]) {
    super("Estos datos cambiaron desde que abriste el formulario; no se guardó nada.");
    this.name = "StalePatientError";
    this.stored = stored;
    this.fields = fields;
  }
}

export const isMinor = (birthDate: string, today: string) => birthDate !== "" && age(birthDate, today) < 18;

/** How each field is compared, so that typing the same thing differently is not a change. */
const CLEAN: Record<keyof PatientDraft, (text: string) => string> = {
  name: collapse,
  phone: cleanPhone,
  email: (t) => t.trim().toLowerCase(),
  birthDate: (t) => t,
  guardianName: collapse,
  guardianPhone: cleanPhone,
};

/** Not a union with '': that would hide the message behind "Invalid input". */
const optionalBirthDate = (today: string) =>
  z.string().superRefine((date, context) => {
    if (!date) return;
    const real = birthDate.safeParse(date);
    const message = !real.success ? real.error.issues[0]!.message : date > today ? "La fecha de nacimiento no puede ser futura" : "";
    if (message) context.addIssue({ code: "custom", message });
  });

/** The guardian is only demanded of minors; for an adult it stays as typed. */
export function patientSchema(today: string) {
  return z
    .object({
      name: fullName,
      phone,
      email: optionalEmail.default(""),
      birthDate: optionalBirthDate(today).default(""),
      guardianName: z.string().transform(collapse).pipe(z.string().max(120, "Usa 120 caracteres como máximo")).default(""),
      guardianPhone: z.string().max(30, "El teléfono debe tener 10 dígitos").transform(cleanPhone).default(""),
    })
    .superRefine((p, context) => {
      // A date that was already rejected does not also ask for a guardian.
      if (!z.iso.date().safeParse(p.birthDate).success || p.birthDate > today || !isMinor(p.birthDate, today)) return;
      if (!p.guardianName) context.addIssue({ code: "custom", path: ["guardianName"], message: "Escribe el nombre de su mamá, papá o tutor" });
      if (p.guardianPhone && !/^\d{10}$/.test(p.guardianPhone))
        context.addIssue({ code: "custom", path: ["guardianPhone"], message: "El teléfono debe tener 10 dígitos" });
    });
}

/**
 * Only what the person changed: sending the rest would overwrite what arrived from another device.
 * `patient` is the one the form was opened with.
 */
export function changesOf(patient: Patient, draft: PatientDraft): Partial<PatientDraft> {
  const keys = Object.keys(CLEAN) as (keyof PatientDraft)[];
  return Object.fromEntries(keys.filter((k) => CLEAN[k](draft[k]) !== CLEAN[k](patient[k])).map((k) => [k, draft[k]]));
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Every typed word has to be in the name, in any order. Without letters, the digits are also looked up
 * in both phones.
 */
export function searchPatients<T extends Patient>(text: string, list: T[]): T[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  const digits = /\p{L}/u.test(text) ? "" : cleanPhone(text).replace(/\D/g, "");
  return list
    .filter((p) => {
      const name = plain(p.name);
      return words.every((w) => name.includes(w)) || (digits !== "" && [p.phone, p.guardianPhone].some((t) => t.includes(digits)));
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** For warning about a possible duplicate. Families share phones, so it never refuses. */
export function samePhone<T extends Patient>(list: T[], typed: string): T[] {
  const digits = phone.safeParse(typed).data;
  return digits ? list.filter((p) => p.phone === digits) : [];
}
