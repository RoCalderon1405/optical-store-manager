import { afterEach, describe, expect, it, vi } from "vitest";
import { dateTime, setStoreTimeZone, today } from "../src/common/dates";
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
    expect(parseStore("Óptica Ficticia", JSON.stringify(brand))).toEqual({ name: "Óptica Ficticia", brand, phone: null, timeZone: null, address: null });
  });
  it.each(["", "{", "null", "[]", '"texto"', "{}", JSON.stringify({ ...brand, primary: "#FFFFFF" }), JSON.stringify({ ...brand, logo: { png: "no", tone: "any" } }), JSON.stringify({ primary: "#7A3419" })])(
    "falls back to the default with the damaged brand %j, keeping the name", (value) => {
      expect(parseStore("Óptica Ficticia", value)).toEqual({ name: "Óptica Ficticia", brand: null, phone: null, timeZone: null, address: null });
    });
  it("falls back to no name when the stored one is not valid", () => {
    for (const value of [undefined, "", "  ", "x".repeat(200)]) expect(parseStore(value, JSON.stringify(brand))).toEqual({ name: null, brand, phone: null, timeZone: null, address: null });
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
    expect(changesOf({ ...store, phone: null, timeZone: null, address: null }, { ...draftOf(store), phone: "  " })).toEqual({});
  });
  it("sends only what changed", () => {
    const store = { name: "Óptica Ficticia", brand, phone: null, timeZone: null, address: null };
    expect(changesOf(store, draftOf(store))).toEqual({});
    expect(changesOf(store, { ...draftOf(store), name: " Óptica Ficticia " })).toEqual({});
    expect(changesOf(store, { ...draftOf(store), name: "Otra" })).toEqual({ name: "Otra" });
    expect(changesOf(store, { ...draftOf(store), brand: { ...brand, logo: null } })).toEqual({ brand: { ...brand, logo: null } });
    // Without a brand yet, giving only the name does not write the default colours.
    expect(changesOf(EMPTY_STORE, { ...draftOf(EMPTY_STORE), name: "Nueva" })).toEqual({ name: "Nueva" });
    expect(changesOf(EMPTY_STORE, draftOf(EMPTY_STORE))).toEqual({ name: "" });
  });
});

describe("the store's time zone", () => {
  const store = { ...EMPTY_STORE, name: "Óptica Ficticia", timeZone: "America/Tijuana" };

  it("reads a known one; anything else is absent", () => {
    const read = (zone?: string) => parseStore("Óptica Ficticia", undefined, undefined, zone).timeZone;
    expect(read("America/Tijuana")).toBe("America/Tijuana");
    for (const zone of [undefined, "", "Europe/Madrid", "America/Nowhere", "tijuana"]) expect(read(zone)).toBeNull();
    expect(storeChanges.safeParse({ timeZone: "Europe/Madrid" }).success).toBe(false);
  });

  it("is sent only if changed, also to clear it", () => {
    expect(changesOf(store, draftOf(store))).toEqual({});
    expect(changesOf(store, { ...draftOf(store), timeZone: "America/Cancun" })).toEqual({ timeZone: "America/Cancun" });
    expect(changesOf(store, { ...draftOf(store), timeZone: "" })).toEqual({ timeZone: "" });
    expect(storeChanges.parse({ timeZone: "" })).toEqual({ timeZone: "" });
  });

  afterEach(() => { setStoreTimeZone(null); vi.useRealTimers(); vi.unstubAllEnvs(); });

  it("decides the day of today and the time of a moment; without one, the device does", () => {
    vi.stubEnv("TZ", "America/Mexico_City");
    vi.useFakeTimers({ now: new Date("2026-01-15T07:00:00Z") });
    expect(today()).toBe("2026-01-15");
    setStoreTimeZone("America/Tijuana");
    expect(today()).toBe("2026-01-14");
    expect(dateTime("2026-01-15T07:00:00Z")).toMatch(/^14 de enero de 2026/);
    setStoreTimeZone(null);
    expect(today()).toBe("2026-01-15");
  });

  it("falls back to the device with a zone the browser does not know", () => {
    vi.stubEnv("TZ", "America/Mexico_City");
    vi.useFakeTimers({ now: new Date("2026-01-15T07:00:00Z") });
    setStoreTimeZone("America/Nowhere");
    expect(today()).toBe("2026-01-15");
  });
});

describe("store address", () => {
  const store = { ...EMPTY_STORE, name: "Óptica Ficticia", address: "Calle Ficticia 1" };
  it("is one line, optional and limited", () => {
    expect(storeChanges.parse({ address: "  Calle Ficticia 1,\n  Centro " })).toEqual({ address: "Calle Ficticia 1, Centro" });
    expect(storeChanges.parse({ address: "  " })).toEqual({ address: "" });
    expect(storeChanges.safeParse({ address: "x".repeat(201) }).error?.issues[0]?.message).toBe("Usa 200 caracteres como máximo");
    const read = (stored?: string) => parseStore(undefined, undefined, undefined, undefined, stored).address;
    expect(read("Calle Ficticia 1")).toBe("Calle Ficticia 1");
    for (const stored of [undefined, "", "x".repeat(201)]) expect(read(stored)).toBeNull();
  });
  it("is sent only when it really changes", () => {
    expect(changesOf(store, { ...draftOf(store), address: " Calle  Ficticia 1 " })).toEqual({});
    expect(changesOf(store, { ...draftOf(store), address: "" })).toEqual({ address: "" });
    expect(changesOf({ ...store, address: null }, { ...draftOf(store), address: " " })).toEqual({});
  });
});
