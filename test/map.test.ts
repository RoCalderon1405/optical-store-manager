import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const unmapped = (modules: string[], map: string) => modules.filter((name) => !map.includes(`src/modules/${name}/`));

test("every module is in docs/MAP.md", () => {
  const modules = readdirSync("src/modules", { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const map = readFileSync("docs/MAP.md", "utf8");
  expect(modules.length).toBeGreaterThan(0);
  expect(unmapped(modules, map)).toEqual([]);
  // A module nobody wrote down is reported.
  expect(unmapped([...modules, "not-in-the-map"], map)).toEqual(["not-in-the-map"]);
});
