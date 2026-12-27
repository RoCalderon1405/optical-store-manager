import { expect, test } from "vitest";
import { parsePesos, typedPesos } from "../src/shared/money";

test("what is typed in pesos becomes whole cents", () => {
  const read = { "0": 0, "150": 15000, " 150.5 ": 15050, "0.07": 7, "1.15": 115, "1250.50": 125050, "1,250.50": 125050, "1,000,000": 100000000, "90071992547409.91": Number.MAX_SAFE_INTEGER };
  for (const [typed, cents] of Object.entries(read)) expect(parsePesos(typed), typed).toBe(cents);
});

test("what is not clearly an amount is refused", () => {
  const refused = ["", " ", "1.555", "abc", "12a", "$5", "-1", "+1", "1,5", "1,50", "12,34.5", "0,500", "1,0000", "1.", ".5", "1e3", "1 000", "1.2.3", "90071992547409.92", "9".repeat(30)];
  for (const typed of refused) expect(parsePesos(typed), typed).toBeUndefined();
});

test("cents are written back as they are typed", () => {
  for (const cents of [0, 7, 50, 115, 15000, 125050, Number.MAX_SAFE_INTEGER]) expect(parsePesos(typedPesos(cents))).toBe(cents);
  expect([typedPesos(7), typedPesos(125050), typedPesos(15000)]).toEqual(["0.07", "1250.50", "150"]);
});
