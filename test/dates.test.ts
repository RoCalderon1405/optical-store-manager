import { expect, test } from "vitest";
import { dayName, rangeName } from "../src/common/dates";

test("the names of a day and of a range say the month and the year only as needed", () => {
  expect(dayName("2026-12-23")).toBe("Miércoles, 23 de diciembre de 2026");
  expect(rangeName("2026-12-21", "2026-12-27")).toBe("Del 21 al 27 de diciembre de 2026");
  expect(rangeName("2026-09-28", "2026-10-04")).toBe("Del 28 de septiembre al 4 de octubre de 2026");
  expect(rangeName("2026-12-28", "2027-01-03")).toBe("Del 28 de diciembre de 2026 al 3 de enero de 2027");
});
