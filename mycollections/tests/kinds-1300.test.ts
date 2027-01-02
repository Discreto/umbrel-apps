/** Kinds of collection, areas, and renaming a series (1.30.0). */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COLLECTION_KINDS, SPEC_KEYS } from "../server/src/routes/collections.js";
import { AREAS, areaAlbums, areaName, areaValue } from "../web/src/lib/areas.js";
import { KIND_ORDER, KINDS, kindOf } from "../web/src/lib/kinds.js";
import { PT } from "../web/src/lib/pt.js";
import { seriesSheet } from "../web/src/lib/sheet.js";
import { SPEC_FIELDS, specsFor } from "../web/src/lib/specs.js";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

const pt = (s: string) => (PT as Record<string, string>)[s] ?? s;

describe("kinds", () => {
  it("come from the choice, then the collection's name, then the item's category", () => {
    for (const n of ["Sugar packets", "Pacotes de açúcar", "Saquetas de café e açúcar", "Suikerzakjes"]) expect(kindOf({ name: n })).toBe("sugar");
    expect(["Lanyards", "Fitas", "Pins", "Selos", "Moedas", "Postcards"].map((name) => kindOf({ name }))).toEqual(["lanyard", "lanyard", "pin", "stamp", "coin", "other"]);
    expect(kindOf({ name: "Pins", kind: "lanyard" })).toBe("lanyard");
    expect(kindOf({ name: "Mixed", kind: "" }, "sugar packet")).toBe("sugar");
    expect(kindOf({ name: "Pins", kind: "nonsense" })).toBe("pin");
    expect(specsFor("Anything", "", "coin")).toEqual(KINDS.coin.specs);
  });
  it("are known to the server too, with their fields", () => {
    expect([...COLLECTION_KINDS].filter(Boolean).sort()).toEqual([...KIND_ORDER].sort());
    expect([...SPEC_KEYS].sort()).toEqual(Object.keys(SPEC_FIELDS).sort());
  });
  it("keep a packer and a seal to sugar packets, and no order for lanyards", () => {
    expect(KIND_ORDER.filter((k) => KINDS[k].series.includes("packer") || KINDS[k].series.includes("closure"))).toEqual(["sugar"]);
    expect(KIND_ORDER.filter((k) => !KINDS[k].numbered)).toEqual(["lanyard"]);
  });
  it("lay out a series without an order as the list has it, with nothing missing", () => {
    const s = seriesSheet([{ seriesNo: 3 }, { seriesNo: null }, { seriesNo: 1 }], 10, true, false);
    expect(s.places.map((p) => [p.no, p.item?.seriesNo])).toEqual([[null, 3], [null, null], [null, 1]]);
    expect([s.have, s.missing, s.unnumbered]).toEqual([3, 0, 0]);
  });
});

describe("areas", () => {
  it("are kept in one spelling, from either language, and shown in the page's", () => {
    expect(areaValue(" football  CLUBS ")).toBe("Football clubs");
    expect(areaValue("clubes de futebol", pt)).toBe("Football clubs");
    expect(areaValue(" Scouts  group ")).toBe("Scouts group");
    expect(areaName("Football clubs", pt)).toBe("Clubes de futebol");
    expect(areaName("Education fans", pt)).toBe("Education fans");
    expect(AREAS.filter((a) => pt(a) === a)).toEqual([]);
  });
  it("group items in alphabetical order, those without one last", () => {
    const i = (area: string, valueCents: number | null = null, quantity = 1) => ({ area, valueCents, quantity });
    const a = areaAlbums([i(""), i("Telecommunications", 200, 2), i("Football clubs"), i("telecommunications", 100)], (x) => x, "en-GB");
    expect(a.map((x) => [x.label, x.items.length, x.valueCents])).toEqual([["Football clubs", 1, null], ["Telecommunications", 2, 500], ["", 1, null]]);
  });
});

describe("saving them", () => {
  let app: TestApp, client: Client, c: string;
  const details = { total: 18, ref: "S.2007.24", size: "", date: "", weight: "6 g", closure: "", printer: "", packer: "" };
  const put = (b: object, who = client) => who.put(`/api/collections/${c}/series`, { ...details, ...b });
  const add = async (name: string, maker: string, series: string, more = {}) => (await client.post(`/api/collections/${c}/items`, { name, maker, series, ...more })).data.item;
  const list = async (wish = "") => (await client.get(`/api/collections/${c}/items${wish}`)).data;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); c = (await client.post("/api/collections", { name: "Sugar" })).data.id; });
  afterEach(async () => { await app.close(); });

  it("renames a series on all its items, wishlist too, and takes its details along", async () => {
    await put({ maker: "Tofa", series: "Mane do Cafe" });
    await add("A", "Tofa", "Mane do Cafe", { seriesNo: 2 }); await add("B", "TOFA", "mane do  cafe"); await add("C", "Tofa", "Mane do Cafe", { wishlist: true });
    await add("D", "Delta", "Mane do Cafe"); await add("E", "Tofa", "Other");
    const r = await put({ maker: "Tofa", series: "Mane do Cafe", rename: { maker: "Cafés Tofa", series: "Mané do Café" } });
    expect(r.status).toBe(200);
    const d = await list();
    expect(Object.fromEntries(d.items.map((i: any) => [i.name, `${i.maker}/${i.series}/${i.seriesNo}`]))).toEqual({ A: "Cafés Tofa/Mané do Café/2", B: "Cafés Tofa/Mané do Café/null", D: "Delta/Mane do Cafe/null", E: "Tofa/Other/null" });
    expect((await list("?wishlist=1")).items[0]).toMatchObject({ maker: "Cafés Tofa", series: "Mané do Café" });
    expect(d.series).toHaveLength(1);
    expect(d.series[0]).toMatchObject({ maker: "cafés tofa", series: "mané do café", total: 18, weight: "6 g" });
  });
  it("changes only the capitals when that is all that changed", async () => {
    await put({ maker: "Tofa", series: "lisboa" }); await add("A", "Tofa", "lisboa");
    expect((await put({ maker: "Tofa", series: "lisboa", rename: { maker: "Tofa", series: "Lisboa" } })).status).toBe(200);
    const d = await list(); expect(d.items[0].series).toBe("Lisboa"); expect(d.series).toHaveLength(1);
  });
  it("refuses a name another series has, or no name, and then changes nothing", async () => {
    await put({ maker: "Tofa", series: "One" }); await add("A", "Tofa", "One"); await add("B", "Tofa", "Two");
    const before = JSON.stringify(await list());
    expect((await put({ maker: "Tofa", series: "One", total: 5, rename: { maker: "tofa", series: "two" } })).status).toBe(409);
    for (const series of ["", "Unknown", "<b>x</b>"]) expect((await put({ maker: "Tofa", series: "One", rename: { maker: "Tofa", series } })).status).toBe(400);
    expect(JSON.stringify(await list())).toBe(before);
  });
  it("renames only in your own collection", async () => {
    await add("A", "Tofa", "One");
    const { client: other } = await addPerson(app, client, "vera"), b = { maker: "Tofa", series: "One", rename: { maker: "Tofa", series: "Mine" } };
    expect((await put(b, other)).status).toBe(404);
    expect([401, 403]).toContain((await put(b, new Client(app.base))).status);
    expect((await list()).items[0].series).toBe("One");
  });
  it("keeps the kind, the area and whether a series is numbered", async () => {
    const p = (json: object) => client.req("PATCH", `/api/collections/${c}`, { json });
    expect((await p({ kind: "lanyard" })).data.collection).toMatchObject({ kind: "lanyard", name: "Sugar" });
    expect((await p({ name: "Fitas" })).data.collection.kind).toBe("lanyard");
    expect((await p({ kind: "spaceship" })).status).toBe(400);
    expect((await client.get("/api/collections")).data.collections[0].kind).toBe("lanyard");
    expect((await p({ columns: ["country", "area"] })).data.collection.columns).toEqual(["country", "area"]);
    const i = await add("A", "NOS", "", { area: "Telecommunications", specs: { width: "20 mm", packaging: "stick" } });
    expect(i).toMatchObject({ area: "Telecommunications", specs: { width: "20 mm", packaging: "stick" } });
    expect((await client.req("PATCH", `/api/items/${i.id}`, { json: { name: "B" } })).data.item.area).toBe("Telecommunications");
    expect((await list("?q=telecom")).items).toHaveLength(1);
    expect((await put({ maker: "NOS", series: "S" })).data.series.numbered).toBeNull();
    expect((await put({ maker: "NOS", series: "S", numbered: true })).data.series.numbered).toBe(true);
    expect((await put({ maker: "NOS", series: "S" })).data.series.numbered).toBe(true);              // left out: kept
  });
});
