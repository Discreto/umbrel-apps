/** A series as a catalogue sheet (1.28.0): numbers, missing ones, its details and logo. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { seriesKeyOf, stripColour } from "../server/src/series.js";
import { seriesKey } from "../web/src/lib/series.js";
import { seriesMonth, seriesSheet } from "../web/src/lib/sheet.js";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

const n = (seriesNo: number | null) => ({ seriesNo });
const nos = (s: { places: { no: number | null; item: unknown }[] }) => s.places.map((p) => (p.item ? p.no : `-${p.no}`));

describe("the sheet", () => {
  it("puts items in number order with empty places for the ones missing", () => {
    const s = seriesSheet([n(4), n(2)], 5);
    expect(nos(s)).toEqual(["-1", 2, "-3", 4, "-5"]);
    expect([s.have, s.missing]).toEqual([2, 3]);
  });
  it("shows nothing missing without a total, in a search, or while an item has no number", () => {
    expect(nos(seriesSheet([n(4), n(2)], null))).toEqual([2, 4]);
    expect(nos(seriesSheet([n(4)], 5, false))).toEqual([4]);
    const s = seriesSheet([n(null), n(2)], 3);
    expect(nos(s)).toEqual([2, null]);
    expect([s.have, s.missing, s.unnumbered]).toEqual([2, 0, 1]);
  });
  it("counts doubles once and keeps a number above the total", () => {
    const s = seriesSheet([n(1), n(1), n(9)], 2);
    expect(nos(s)).toEqual([1, 1, "-2", 9]);
    expect(s.have).toBe(2);
  });
  it("reads a month as typed", () => {
    expect(["2007-06", "06/2007", "6.2007", "2007", "13/2007", "c. 1990s"].map(seriesMonth)).toEqual(["2007-06", "2007-06", "2007-06", null, null, null]);
  });
  it("compares series like the albums do", () => {
    for (const x of ["  Mané  do Café ", "MANE\u0301 DO CAFE\u0301", "Unknown", "desconhecido", "—", ""]) expect(seriesKeyOf(x)).toBe(seriesKey(x));
  });
  it("has a strip colour that white text can be read on, and none for a pale logo", () => {
    expect(stripColour(8, 88, 56)).toBe("#085838");
    expect(stripColour(255, 220, 0)).toMatch(/^#[0-9a-f]{6}$/); expect(stripColour(255, 220, 0)).not.toBe("#ffdc00");
    expect(stripColour(248, 248, 248)).toBe("");
  });
});

describe("a series' details", () => {
  let app: TestApp, client: Client, c: string;
  const body = { maker: "Tofa", series: "Mané do Café", total: 18, ref: "S.2007.24", size: "70 × 55 mm", date: "06/2007", weight: "6/8 g", closure: "", printer: "", packer: "RAR" };
  const put = (b: object, who = client) => who.put(`/api/collections/${c}/series`, b);
  const list = async () => (await client.get(`/api/collections/${c}/items`)).data.series;
  const green = async () => (await sharp({ create: { width: 300, height: 200, channels: 3, background: "#00573f" } }).png().toBuffer()).toString("base64");
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); c = (await client.post("/api/collections", { name: "Sugar" })).data.id; });
  afterEach(async () => { await app.close(); });

  it("keeps an item's number: set, kept by other edits, and removed", async () => {
    const i = (await client.post(`/api/collections/${c}/items`, { name: "Alfama", seriesNo: 2 })).data.item;
    expect(i.seriesNo).toBe(2);
    expect((await client.req("PATCH", `/api/items/${i.id}`, { json: { name: "Alfama 2" } })).data.item.seriesNo).toBe(2);
    expect((await client.req("PATCH", `/api/items/${i.id}`, { json: { seriesNo: null } })).data.item.seriesNo).toBeNull();
    for (const bad of [0, -1, 10_000, 1.5, "3"]) expect((await client.req("PATCH", `/api/items/${i.id}`, { json: { seriesNo: bad } })).status).toBe(400);
  });
  it("are saved once per maker and series, whatever the capitals, and are in the list and the export", async () => {
    expect((await put(body)).status).toBe(200);
    expect((await put({ ...body, maker: "TOFA ", series: "mané do  café", total: 20 })).status).toBe(200);
    const s = await list();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ maker: "tofa", series: "mané do café", total: 20, ref: "S.2007.24", packer: "RAR", logo: "" });
    const e = await client.get("/api/export/all"), d = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
    expect(d.series[0]).toMatchObject({ series_key: "mané do café", total: 20 });
  });
  it("take a logo, made small again as JPEG with its colour; kept when left out, removed with null", async () => {
    const r = await put({ ...body, logo: await green() });
    expect(r.data.series.logo).toMatch(/^data:image\/jpeg;base64,/);
    expect(r.data.series.colour).toMatch(/^#0[0-9a-f]5[0-9a-f]{3}$/);
    const m = await sharp(Buffer.from(r.data.series.logo.split(",")[1], "base64")).metadata();
    expect([m.format, m.width]).toEqual(["jpeg", 192]);
    expect((await put(body)).data.series.logo).toBe(r.data.series.logo);
    expect((await put({ ...body, logo: null })).data.series).toMatchObject({ logo: "", colour: "" });
  });
  it("refuse a logo that isn't a picture, is broken or too large, and markup in the texts", async () => {
    const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
    expect((await put({ ...body, logo: b64('<svg xmlns="http://www.w3.org/2000/svg"/>') })).status).toBe(415);
    expect((await put({ ...body, logo: b64(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300, 1)])) })).status).toBe(415);
    expect((await put({ ...body, logo: "data:image/png;base64,AAAA" })).status).toBe(400);
    expect([400, 413]).toContain((await put({ ...body, logo: Buffer.alloc(49 * 1024, 1).toString("base64") })).status);
    expect((await put({ ...body, ref: "<b>x</b>" })).status).toBe(400);
    expect((await put({ ...body, series: "Unknown" })).status).toBe(400);
    for (const total of [0, 1001, "18"]) expect((await put({ ...body, total })).status).toBe(400);
    expect(await list()).toEqual([]);
  });
  it("are private: not without signing in, nor someone else's collection", async () => {
    expect([401, 403]).toContain((await put(body, new Client(app.base))).status);
    const { client: other } = await addPerson(app, client, "vera");
    expect((await put(body, other)).status).toBe(404);
    expect(await list()).toEqual([]);
  });
  it("go with their collection, and come to an older database without losing items", async () => {
    await put(body); app.db.prepare("DELETE FROM collections WHERE id = ?").run(c);
    expect(app.db.prepare("SELECT COUNT(*) AS n FROM series_info").get()).toMatchObject({ n: 0 });
    c = (await client.post("/api/collections", { name: "Old" })).data.id;
    const i = (await client.post(`/api/collections/${c}/items`, { name: "Kept" })).data.item;
    app.db.exec("DROP TABLE series_info; ALTER TABLE items DROP COLUMN series_no; DELETE FROM schema_migrations WHERE version = 11;");
    const { migrate } = await import("../server/src/db.js");
    migrate(app.db); migrate(app.db);
    expect((await client.get(`/api/items/${i.id}`)).data.item).toMatchObject({ name: "Kept", seriesNo: null });
  });
});
