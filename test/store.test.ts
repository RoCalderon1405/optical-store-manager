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
    expect(parseStore("Óptica Ficticia", JSON.stringify(brand))).toEqual({ name: "Óptica Ficticia", brand, phone: null });
  });
  it.each(["", "{", "null", "[]", '"texto"', "{}", JSON.stringify({ ...brand, primary: "#FFFFFF" }), JSON.stringify({ ...brand, logo: { png: "no", tone: "any" } }), JSON.stringify({ primary: "#7A3419" })])(
    "falls back to the default with the damaged brand %j, keeping the name", (value) => {
      expect(parseStore("Óptica Ficticia", value)).toEqual({ name: "Óptica Ficticia", brand: null, phone: null });
    });
  it("falls back to no name when the stored one is not valid", () => {
    for (const value of [undefined, "", "  ", "x".repeat(200)]) expect(parseStore(value, JSON.stringify(brand))).toEqual({ name: null, brand, phone: null });
  });
  it("takes an optional 10 digit phone", () => {
    expect(storeChanges.parse({ phone: "+52 449-555-0101" })).toEqual({ phone: "4495550101" });
    for (const phone of ["", "   "]) expect(storeChanges.parse({ phone })).toEqual({ phone: "" });
    for (const phone of ["449555", "no tengo", "44955501010"])
      expect(storeChanges.safeParse({ phone }).error?.issues[0]?.message).toBe("El teléfono debe tener 10 dígitos");
    expect(parseStore(undefined, undefined, "4495550101").phone).toBe("4495550101");
    for (const stored of [undefined, "", "449555", "x"]) expect(parseStore(undefined, undefined, stored).phone).toBeNull();
  });
  it("sends the phone only when it really changes", () => {
    const store = { ...EMPTY_STORE, name: "Óptica Ficticia", phone: "4495550101" };
    expect(changesOf(store, { ...draftOf(store), phone: " 449 555 0101 " })).toEqual({});
    expect(changesOf(store, { ...draftOf(store), phone: "4495550102" })).toEqual({ phone: "4495550102" });
    expect(changesOf(store, { ...draftOf(store), phone: " " })).toEqual({ phone: " " });
    expect(changesOf({ ...store, phone: null }, { ...draftOf(store), phone: "  " })).toEqual({});
  });
  it("sends only what changed", () => {
    const store = { name: "Óptica Ficticia", brand, phone: null };
    expect(changesOf(store, draftOf(store))).toEqual({});
    expect(changesOf(store, { ...draftOf(store), name: " Óptica Ficticia " })).toEqual({});
    expect(changesOf(store, { ...draftOf(store), name: "Otra" })).toEqual({ name: "Otra" });
    expect(changesOf(store, { ...draftOf(store), brand: { ...brand, logo: null } })).toEqual({ brand: { ...brand, logo: null } });
    // Without a brand yet, giving only the name does not write the default colours.
    expect(changesOf(EMPTY_STORE, { ...draftOf(EMPTY_STORE), name: "Nueva" })).toEqual({ name: "Nueva" });
    expect(changesOf(EMPTY_STORE, draftOf(EMPTY_STORE))).toEqual({ name: "" });
  });
});
