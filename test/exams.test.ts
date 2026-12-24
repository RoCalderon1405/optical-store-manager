import { describe, expect, it } from "vitest";
import { currentExam, examData, type Exam, type ExamDraft, examSchema, type Eye, parseExam, sortExams } from "../src/modules/exams/domain";

const TODAY = "2026-12-23";
const noEye: Eye = { sphere: "", cylinder: "", axis: "", addition: "", acuity: "" };
const empty: ExamDraft = { date: TODAY, right: noEye, left: noEye, pupillaryDistance: "", notes: "" };
const parse = (changes: Partial<ExamDraft>, birthDate = "") => examSchema(TODAY, birthDate).safeParse({ ...empty, ...changes });
const right = (changes: Partial<Eye>) => parse({ right: { ...noEye, ...changes } });
const messages = (r: ReturnType<typeof parse>) => r.error?.issues.map((i) => [i.path.join("."), i.message]) ?? [];
/** The right eye's value as stored, or the fields with an error. */
const stored = (field: keyof Eye, typed: string, other: Partial<Eye> = {}) => {
  const r = right({ ...other, [field]: typed });
  return r.success ? r.data.right[field] : r.error.issues.map((i) => i.path.join("."));
};

describe("sphere and cylinder", () => {
  it("normalizes what is typed or pasted", () => {
    for (const typed of ["-2.25", " - 2,25 ", "\u22122.25", "\u20132.25", "\u20142,250"]) expect(stored("sphere", typed)).toBe("-2.25");
    expect(stored("sphere", "+1")).toBe("+1.00");
    expect(stored("sphere", "+.5")).toBe("+0.50");
    for (const typed of ["0", "-0", "+0,00"]) expect(stored("sphere", typed)).toBe("0.00");
  });
  it("never guesses the sign", () => {
    for (const field of ["sphere", "cylinder"] as const)
      expect(messages(right({ [field]: "2.25", axis: field === "cylinder" ? "5" : "" }))).toEqual([[`right.${field}`, "Pon el signo + o - antes del número"]]);
  });
  it("takes steps of 0.25 up to the limit", () => {
    for (const typed of ["+30", "-30"]) expect(stored("sphere", typed)).toBe(`${typed}.00`);
    for (const typed of ["+30.25", "-30.25", "+1.1", "abc", "+1.2.3", "1e2", "--1"]) expect(stored("sphere", typed)).toEqual(["right.sphere"]);
    for (const typed of ["+10", "-10"]) expect(stored("cylinder", typed, { axis: "90" })).toBe(`${typed}.00`);
    for (const typed of ["+10.25", "-10.25", "-0.10"]) expect(stored("cylinder", typed, { axis: "90" })).toEqual(["right.cylinder"]);
  });
});

describe("axis", () => {
  it("is a whole number from 0 to 180 and goes with a cylinder", () => {
    for (const [typed, kept] of [["0", "0"], ["005", "5"], ["180", "180"]] as const) expect(stored("axis", typed, { cylinder: "-1" })).toBe(kept);
    for (const typed of ["181", "-1", "90.5", "x"]) expect(stored("axis", typed, { cylinder: "-1" })).toEqual(["right.axis"]);
    expect(messages(right({ cylinder: "-1" }))).toEqual([["right.axis", "Escribe el eje del cilindro"]]);
  });
  it("is refused without a cylinder, not dropped", () => {
    for (const cylinder of ["", "0"]) expect(messages(right({ cylinder, axis: "90" }))).toEqual([["right.axis", "Hay eje sin cilindro: revisa uno de los dos"]]);
    expect(right({ cylinder: "0" }).success).toBe(true);
  });
  it("is also asked for when the cylinder has another error", () => {
    expect(messages(right({ cylinder: "1.25" })).map(([path]) => path)).toEqual(["right.cylinder", "right.axis"]);
  });
});

describe("addition, acuity, pupillary distance and notes", () => {
  it("takes the addition with or without sign, never negative", () => {
    for (const typed of ["2", "+2.00", "2,00"]) expect(stored("addition", typed)).toBe("+2.00");
    expect(stored("addition", "0.25")).toBe("+0.25");
    expect(stored("addition", "4")).toBe("+4.00");
    for (const typed of ["0", "4.25", "1.1", "x"]) expect(stored("addition", typed)).toEqual(["right.addition"]);
    expect(messages(right({ addition: "\u22121" }))).toEqual([["right.addition", "La adición no puede ser negativa"]]);
  });
  it("limits the free texts", () => {
    expect(stored("acuity", " 20/20 ")).toBe("20/20");
    expect(stored("acuity", "x".repeat(20))).toBe("x".repeat(20));
    expect(stored("acuity", "x".repeat(21))).toEqual(["right.acuity"]);
    expect(parse({ notes: " Nota\nficticia " }).data?.notes).toBe("Nota\nficticia");
    expect(parse({ notes: "x".repeat(1000) }).success).toBe(true);
    expect(messages(parse({ notes: "x".repeat(1001) }))).toEqual([["notes", "Usa 1000 caracteres como máximo"]]);
  });
  it("takes the pupillary distance from 40 to 80 in halves", () => {
    for (const [typed, kept] of [["40", "40"], ["80", "80"], ["62,5", "62.5"], ["62.0", "62"]] as const)
      expect(parse({ pupillaryDistance: typed }).data?.pupillaryDistance).toBe(kept);
    for (const typed of ["39.5", "80.5", "62.25", "x", "-62"])
      expect(messages(parse({ pupillaryDistance: typed })).map(([path]) => path)).toEqual(["pupillaryDistance"]);
  });
});

describe("date and the exam as a whole", () => {
  const notes = "Nota ficticia";
  it("asks for a real date, not future nor before the birth", () => {
    for (const date of [TODAY, "1900-01-01", "2024-02-29"]) expect(parse({ date, notes }).success).toBe(true);
    expect(parse({ date: "2015-05-01", notes }, "2015-05-01").success).toBe(true);
    for (const [date, message] of [
      ["", "Escribe la fecha del examen"],
      ["2023-02-29", "Fecha no válida"],
      ["1899-12-31", "Fecha no válida"],
      ["23/12/2026", "Fecha no válida"],
      ["2026-12-24", "La fecha del examen no puede ser futura"],
    ] as const)
      expect(messages(parse({ date, notes }))).toEqual([["date", message]]);
    expect(messages(parse({ date: "2015-04-30", notes }, "2015-05-01"))).toEqual([["date", "La fecha del examen no puede ser anterior al nacimiento del paciente"]]);
  });
  it("needs at least a measurement or a note", () => {
    for (const changes of [{}, { notes: "  " }, { right: { ...noEye, sphere: " " } }])
      expect(messages(parse(changes))).toEqual([["", "Anota al menos una medida o una nota"]]);
    for (const changes of [{ notes }, { left: { ...noEye, acuity: "20/20" } }, { pupillaryDistance: "62" }, { right: { ...noEye, sphere: "0" } }])
      expect(parse(changes).success).toBe(true);
  });
  it("gives all the errors in the same round, without repeating what was typed", () => {
    const r = parse({
      date: "2027-01-01",
      right: { ...noEye, sphere: "7.75", cylinder: "-1" },
      left: { ...noEye, axis: "10", addition: "-1" },
      pupillaryDistance: "99",
      notes: "secreto ".repeat(200),
    });
    expect(messages(r).map(([path]) => path)).toEqual([
      "date", "right.sphere", "right.axis", "left.axis", "left.addition", "pupillaryDistance", "notes",
    ]);
    for (const typed of ["7.75", "secreto"]) expect(r.error!.message).not.toContain(typed);
  });
});

describe("stored text and order", () => {
  it("writes equal exams as equal text, whatever the order of their keys", () => {
    const shuffled = { notes: "n", pupillaryDistance: "", left: noEye, right: { acuity: "", addition: "", axis: "", cylinder: "", sphere: "" }, date: TODAY, id: "x" };
    expect(examData(shuffled)).toBe(examData({ ...empty, notes: "n" }));
    expect(JSON.parse(examData(shuffled))).toEqual({ ...empty, notes: "n" });
  });
  it("puts the newest first and keeps the same order within a day", () => {
    const exam = (id: string, date: string): Exam => ({ ...empty, date, id, patientId: "p" });
    const list = [exam("b", "2025-01-01"), exam("c", "2026-01-01"), exam("a", "2025-01-01")];
    expect(sortExams(list).map((e) => e.id)).toEqual(["c", "a", "b"]);
    expect(sortExams([...list].reverse()).map((e) => e.id)).toEqual(["c", "a", "b"]);
  });
});

describe("voided exams", () => {
  const draft: ExamDraft = { ...empty, notes: "n" };
  const eyeText = '{"sphere":"","cylinder":"","axis":"","addition":"","acuity":""}';
  const text = `{"date":"${TODAY}","right":${eyeText},"left":${eyeText},"pupillaryDistance":"","notes":"n"}`;
  it("adds nothing to the text of an exam that is not voided, and marks the voided one", () => {
    expect(examData(draft)).toBe(text);
    expect(examData({ ...draft, voided: true })).toBe(`${text.slice(0, -1)},"voided":true}`);
  });
  it("reads an exam with and without the mark", () => {
    expect(parseExam(text)).toEqual(draft);
    expect(parseExam(text)).not.toHaveProperty("voided");
    expect(parseExam(examData({ ...draft, voided: true }))).toEqual({ ...draft, voided: true });
  });
  it("never counts a voided one as the current prescription", () => {
    const exam = (id: string, date: string, voided?: true): Exam => ({ ...draft, date, id, patientId: "p", ...(voided && { voided }) });
    const list = sortExams([exam("a", "2025-01-01"), exam("b", "2026-01-01", true), exam("c", "2024-01-01")]);
    expect(currentExam(list)?.id).toBe("a");
    expect(currentExam(list.filter((e) => e.voided))).toBeUndefined();
    expect(currentExam([])).toBeUndefined();
  });
});
