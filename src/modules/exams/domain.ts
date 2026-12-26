/** Eye exams: what is valid to store and in what order they are shown. No database, network or clock. */
import { z } from "zod";
import { collapse } from "../../shared/validation";

/** Every field is text; '' means absent. */
export type Eye = { sphere: string; cylinder: string; axis: string; addition: string; acuity: string };
/** A measurement and the pupillary distance as they are read, on screen and on paper; '' if absent. */
export const measureText = (eye: Eye, key: keyof Eye) => eye[key] && `${eye[key]}${key === "axis" ? "°" : ""}`;
export const distanceText = (pupillaryDistance: string) => pupillaryDistance && `${pupillaryDistance} mm`;
/** `voided`: recorded by mistake. It stays stored and in sight, and there is no way back. */
export type ExamDraft = { date: string; right: Eye; left: Eye; pupillaryDistance: string; notes: string; voided?: true };
export type Exam = ExamDraft & { id: string; patientId: string };

/** The stored text. The keys are listed so that equal exams always give equal text: it is what gets compared and merged. */
export function examData({ date, right, left, pupillaryDistance, notes, voided }: ExamDraft) {
  const eye = ({ sphere, cylinder, axis, addition, acuity }: Eye) => ({ sphere, cylinder, axis, addition, acuity });
  // `undefined` is not written, so the text of an exam that is not voided is the same as before there was a mark.
  return JSON.stringify({ date, right: eye(right), left: eye(left), pupillaryDistance, notes, voided });
}

/** Newest first; exams of the same day always in the same order. */
export const sortExams = <T extends Exam>(list: T[]) => [...list].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

/** The prescription that counts: the newest that is not voided, of a list already sorted. */
export const currentExam = <T extends Exam>(sorted: T[]) => sorted.find((e) => !e.voided);

/** Without spaces, with a dot for decimals and a plain minus instead of the dashes that get pasted. */
const cleanNumber = (text: string) => text.replace(/\s/g, "").replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, "-").replace(",", ".");
const toNumber = (clean: string) => (/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(clean) ? Number(clean) : NaN);
const signed = (n: number) => (n === 0 ? "0.00" : `${n > 0 ? "+" : ""}${n.toFixed(2)}`);

type Fail = (message: string) => void;

/** Sphere or cylinder. The sign is never guessed. */
function power(typed: string, max: number, name: string, fail: Fail) {
  const text = cleanNumber(typed);
  if (!text) return "";
  const n = toNumber(text);
  if (Number.isNaN(n)) fail("Escribe un número, por ejemplo -2.25");
  else if (n !== 0 && !/^[+-]/.test(text)) fail("Pon el signo + o - antes del número");
  else if (Math.abs(n) > max) fail(`${name} va de -${max}.00 a +${max}.00`);
  else if (!Number.isInteger(n * 4)) fail("Usa pasos de 0.25");
  else return signed(n);
  return "";
}

function axisOf(typed: string, cylinder: string, fail: Fail) {
  const text = cleanNumber(typed);
  // Decided by the number typed, even if the cylinder has another error; unreadable says nothing about the axis.
  const typedCylinder = cleanNumber(cylinder);
  const c = typedCylinder ? toNumber(typedCylinder) : 0;
  if (!text) {
    if (c) fail("Escribe el eje del cilindro");
  } else if (c === 0) fail("Hay eje sin cilindro: revisa uno de los dos");
  else if (!/^\d+$/.test(text) || Number(text) > 180) fail("El eje es un número entero de 0 a 180");
  else return String(Number(text));
  return "";
}

function additionOf(typed: string, fail: Fail) {
  const text = cleanNumber(typed);
  if (!text) return "";
  const n = toNumber(text);
  if (Number.isNaN(n)) fail("Escribe un número, por ejemplo +2.00");
  else if (n < 0) fail("La adición no puede ser negativa");
  else if (n < 0.25 || n > 4) fail("La adición va de +0.25 a +4.00");
  else if (!Number.isInteger(n * 4)) fail("Usa pasos de 0.25");
  else return signed(n);
  return "";
}

function distanceOf(typed: string, fail: Fail) {
  const text = cleanNumber(typed);
  if (!text) return "";
  const n = toNumber(text);
  if (Number.isNaN(n)) fail("Escribe un número en milímetros, por ejemplo 62.5");
  else if (n < 40 || n > 80) fail("La distancia pupilar va de 40 a 80 mm");
  else if (!Number.isInteger(n * 2)) fail("Usa pasos de 0.5 mm");
  else return String(n);
  return "";
}

const eyeText = z.object({ sphere: z.string(), cylinder: z.string(), axis: z.string(), addition: z.string(), acuity: z.string() });

const stored = z.object({ date: z.iso.date(), right: eyeText, left: eyeText, pupillaryDistance: z.string(), notes: z.string(), voided: z.literal(true).optional() });

/** For showing a stored text that may be damaged: nothing if it cannot be read as an exam. */
export function parseExam(data: string): ExamDraft | undefined {
  try { return stored.safeParse(JSON.parse(data)).data; } catch { return undefined; }
}

/**
 * `birthDate` is '' if unknown. All the rules live in one transform over plain text: a `superRefine`
 * on the object would not run once a field had failed, and the errors would arrive in several rounds.
 */
export function examSchema(today: string, birthDate: string) {
  return z
    .object({ date: z.string(), right: eyeText, left: eyeText, pupillaryDistance: z.string(), notes: z.string() })
    .transform((draft, context): ExamDraft => {
      const at =
        (...path: string[]): Fail =>
        (message) =>
          context.addIssue({ code: "custom", path, message });

      const { date } = draft;
      if (!date) at("date")("Escribe la fecha del examen");
      else if (!z.iso.date().safeParse(date).success || date < "1900-01-01") at("date")("Fecha no válida");
      else if (date > today) at("date")("La fecha del examen no puede ser futura");
      else if (date < birthDate) at("date")("La fecha del examen no puede ser anterior al nacimiento del paciente");

      const eye = (side: "right" | "left"): Eye => {
        const typed = draft[side];
        const acuity = collapse(typed.acuity);
        if (acuity.length > 20) at(side, "acuity")("Usa 20 caracteres como máximo");
        return {
          sphere: power(typed.sphere, 30, "La esfera", at(side, "sphere")),
          cylinder: power(typed.cylinder, 10, "El cilindro", at(side, "cylinder")),
          axis: axisOf(typed.axis, typed.cylinder, at(side, "axis")),
          addition: additionOf(typed.addition, at(side, "addition")),
          acuity,
        };
      };
      const right = eye("right");
      const left = eye("left");
      const pupillaryDistance = distanceOf(draft.pupillaryDistance, at("pupillaryDistance"));
      const notes = draft.notes.trim();
      if (notes.length > 1000) at("notes")("Usa 1000 caracteres como máximo");

      const typed = [...Object.values(draft.right), ...Object.values(draft.left), draft.pupillaryDistance, draft.notes];
      if (typed.every((t) => !t.trim())) at()("Anota al menos una medida o una nota");

      return { date, right, left, pupillaryDistance, notes };
    });
}
