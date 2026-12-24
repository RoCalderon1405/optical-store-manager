/**
 * Registration without a server: the link a store shares, the WhatsApp message the patient sends back
 * and how it is read. No DOM, clock or database.
 */
import { isReadable } from "../../shared/palette";
import { birthDate, collapse, phone } from "../../shared/validation";
import type { PatientDraft } from "./domain";

export type RegistrationLink = { name: string; phone: string; primary?: string; accent?: string };

/** The same limit the store's name has. */
const MAX_STORE_NAME = 60;
/** Above what any field accepts, so the form still says it is too long. */
const MAX_VALUE = 200;
const MAX_TEXT = 20_000;

/** The data goes in the fragment, which browsers never send to a server. */
export const registrationLink = (origin: string, data: RegistrationLink) =>
  `${origin}/registro#${new URLSearchParams(data)}`;

/** Anyone can write a link: what is not valid is left out. */
export function readRegistrationLink(hash: string): RegistrationLink | undefined {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const name = collapse(params.get("name") ?? "");
  const digits = phone.safeParse(params.get("phone")).data;
  if (!name || name.length > MAX_STORE_NAME || !digits) return undefined;
  const link: RegistrationLink = { name, phone: digits };
  for (const key of ["primary", "accent"] as const) {
    const color = params.get(key) ?? "";
    if (isReadable(color)) link[key] = color;
  }
  return link;
}

const LABELS: Record<keyof PatientDraft, string> = {
  name: "Nombre",
  phone: "Teléfono",
  email: "Correo",
  birthDate: "Fecha de nacimiento",
  guardianName: "Tutor",
  guardianPhone: "Teléfono del tutor",
};
const KEYS = Object.keys(LABELS) as (keyof PatientDraft)[];

/** No value can start a line of its own. U+0085 is a line break that `\s` does not include. */
const oneLine = (text: string) => collapse(text.replace(/\u0085/g, " "));

export const registrationMessage = (storeName: string, draft: PatientDraft) =>
  [
    `Registro para ${oneLine(storeName)}`,
    ...KEYS.flatMap((key) => (oneLine(draft[key]) ? [`${LABELS[key]}: ${oneLine(draft[key])}`] : [])),
  ].join("\n");

/** Direction marks and other invisible characters added on copying. Not U+200D, which joins emoji. */
const INVISIBLE = /[\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
// The label may come in *bold* or _italics_; marks right after the colon only count if a space follows.
const FIELD = new RegExp(`^[*_\\s]*(${Object.values(LABELS).join("|")})[*_\\s]*:(?:[*_]+(?=\\s|$))?(.*)$`);
/** Anything may come before it: WhatsApp puts the time and sender on the same line. */
const HEADER = /Registro para[*_]*\s/;

/**
 * The fields of the one registration in a pasted text, "several" if there is more than one (two people
 * are never mixed), or undefined if there is none. Values are not validated: the form does that.
 */
export function readRegistrationMessage(text: string): Partial<PatientDraft> | "several" | undefined {
  if (text.length > MAX_TEXT) return undefined;
  const blocks: [keyof PatientDraft, string][][] = [];
  for (const line of text.replace(INVISIBLE, "").normalize("NFC").split(/[\r\n\u0085\u2028\u2029]+/)) {
    const match = FIELD.exec(line);
    if (match) {
      const key = KEYS.find((k) => LABELS[k] === match[1])!;
      blocks.at(-1)?.push([key, match[2]!.trim().slice(0, MAX_VALUE)]);
    } else if (HEADER.test(line)) blocks.push([]);
  }
  // A header without fields is only chat that mentions a registration.
  const found = blocks.filter((fields) => fields.length > 0);
  if (found.length > 1) return "several";
  const fields = found[0] ?? [];
  if (new Set(fields.map(([key]) => key)).size !== fields.length) return undefined;
  const draft: Partial<PatientDraft> = Object.fromEntries(fields.filter(([, value]) => value));
  return draft.name && draft.phone ? draft : undefined;
}

export const BLANK: PatientDraft = { name: "", phone: "", email: "", birthDate: "", guardianName: "", guardianPhone: "" };

/**
 * A whole form from a pasted registration: what did not come is blank, so two people never mix. A date the
 * date field could not show is returned apart, so that it does not vanish unnoticed.
 */
export function fromRegistration(found: Partial<PatientDraft>) {
  const draft = { ...BLANK, ...found };
  const unreadDate = draft.birthDate && !birthDate.safeParse(draft.birthDate).success ? draft.birthDate : "";
  if (unreadDate) draft.birthDate = "";
  return { draft, unreadDate };
}

/** Without a phone, WhatsApp asks which chat to send it to. */
export function whatsappLink(to: string | undefined, text: string) {
  const digits = phone.safeParse(to).data;
  return `https://wa.me/${digits ? `52${digits}` : ""}?text=${encodeURIComponent(text)}`;
}
