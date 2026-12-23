import { describe, expect, it } from "vitest";
import { type Brand, changesOf, draftOf, EMPTY_STORE, MAX_LOGO, parseStore, storeChanges } from "../src/modules/store/domain";

const png = "iVBORw0KGgoAAAANSUhEUg==";
const brand: Brand = { primary: "#7A3419", accent: "#B0532B", logo: { png, tone: "dark" } };

describe("name and brand of the store", () => {
  it("asks for a name and limits it", () => {
    const messageFor = (name: string) => storeChanges.safeParse({ name }).error?.issues[0]?.message;
    expect(messageFor("   ")).toBe("Escribe el nombre de tu óptica");
    expect(messageFor("x".repeat(61))).toBe("Usa 60 caracteres como máximo");
    expect(storeChanges.parse({ name: "  Óptica Ficticia " })).toEqual({ name: "Óptica Ficticia" });
  });
  it("rejects what is not a PNG, is too large or would not be readable", () => {
    const rejected = (change: object) => !storeChanges.safeParse({ brand: { ...brand, ...change } }).success;
    expect(rejected({})).toBe(false);
    expect(rejected({ logo: null })).toBe(false);
    expect(rejected({ logo: { png: btoa("<svg onload=alert(1)>"), tone: "any" } })).toBe(true);
    expect(rejected({ logo: { png: `${png.slice(0, -2)}"><x`, tone: "any" } })).toBe(true);
    expect(rejected({ logo: { png: "iVBORw0KGgo" + "A".repeat(MAX_LOGO), tone: "any" } })).toBe(true);
    expect(rejected({ primary: "#FFF3B0" })).toBe(true);
    expect(rejected({ accent: "red" })).toBe(true);
  });
  it("reads back what was written", () => {
    expect(parseStore("Óptica Ficticia", JSON.stringify(brand))).toEqual({ name: "Óptica Ficticia", brand });
  });
  it.each(["", "{", "null", "[]", '"texto"', "{}", JSON.stringify({ ...brand, primary: "#FFFFFF" }), JSON.stringify({ ...brand, logo: { png: "no", tone: "any" } }), JSON.stringify({ primary: "#7A3419" })])(
    "falls back to the default with the damaged brand %j, keeping the name", (value) => {
      expect(parseStore("Óptica Ficticia", value)).toEqual({ name: "Óptica Ficticia", brand: null });
    });
  it("falls back to no name when the stored one is not valid", () => {
    for (const value of [undefined, "", "  ", "x".repeat(200)]) expect(parseStore(value, JSON.stringify(brand))).toEqual({ name: null, brand });
  });
  it("sends only what changed", () => {
    const store = { name: "Óptica Ficticia", brand };
    expect(changesOf(store, draftOf(store))).toEqual({});
    expect(changesOf(store, { ...draftOf(store), name: " Óptica Ficticia " })).toEqual({});
    expect(changesOf(store, { ...draftOf(store), name: "Otra" })).toEqual({ name: "Otra" });
    expect(changesOf(store, { name: store.name, brand: { ...brand, logo: null } })).toEqual({ brand: { ...brand, logo: null } });
    // Without a brand yet, giving only the name does not write the default colours.
    expect(changesOf(EMPTY_STORE, { ...draftOf(EMPTY_STORE), name: "Nueva" })).toEqual({ name: "Nueva" });
    expect(changesOf(EMPTY_STORE, draftOf(EMPTY_STORE))).toEqual({ name: "" });
  });
});
