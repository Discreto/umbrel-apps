import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, fakeGemini, GEMINI_TEST_KEY, setUp, startApp, type TestApp } from "./helpers.js";
import { cutOut, fillAt, touchSchema, touchUp } from "../server/src/photos/cutout.js";
import { entriesOf, guided, maskFromAnswer, polygonsOf } from "../server/src/photos/gemini-mask.js";

/** A red disc on a white table. */
const disc = () => sharp({ create: { width: 800, height: 600, channels: 3, background: "#ffffff" } })
  .composite([{ input: Buffer.from(`<svg width="800" height="600"><circle cx="400" cy="300" r="150" fill="#c81e1e"/></svg>`) }]).jpeg().toBuffer();
const SQUARE = JSON.stringify([{ box_2d: [230, 300, 770, 700], mask: [[300, 230], [700, 230], [700, 770], [300, 770]], label: "pin" }]);

describe("Google's outline of the item (1.22.0)", () => {
  it("reads polygons and Gemini 2.5's PNG masks, and nothing else", async () => {
    expect(polygonsOf([[0, 0], [10, 0], [10, 10]])).toHaveLength(1);
    expect(polygonsOf([[[0, 0], [10, 0], [10, 10]], [[5, 5], [6, 6], [7, 5]]])).toHaveLength(2);
    expect(polygonsOf([[0, 0], [1, 1]])).toEqual([]);                                     // two points: no shape
    expect(polygonsOf([[0, 0], ["<x>", 1], [3, 3]])).toEqual([]);                            // only numbers
    expect(polygonsOf([[-50, 2000], [10, 0], [10, 10]])[0]![0]).toEqual([0, 1000]);          // kept on the photo
    expect(entriesOf("```json\n" + SQUARE + "\n```")).toHaveLength(1);
    expect(entriesOf("not json")).toEqual([]);
    expect(entriesOf(JSON.stringify({ masks: JSON.parse(SQUARE) }))).toHaveLength(1);
    const m = (await maskFromAnswer(SQUARE, 100, 100))!;
    expect(m[50 * 100 + 50]).toBe(255);
    expect(m[5 * 100 + 5]).toBe(0);
    // a base64 PNG of the box (white = the item)
    const png = (await sharp({ create: { width: 20, height: 20, channels: 3, background: "#fff" } }).png().toBuffer()).toString("base64");
    const p = (await maskFromAnswer(JSON.stringify([{ box_2d: [500, 500, 1000, 1000], mask: `data:image/png;base64,${png}`, label: "x" }]), 100, 100))!;
    expect([p[75 * 100 + 75], p[25 * 100 + 25]]).toEqual([255, 0]);
    expect(await maskFromAnswer(JSON.stringify([{ box_2d: [0, 0, 10, 10], mask: "<script>", label: "x" }]), 100, 100)).toBeNull();
  });

  it("keeps the inside solid, follows the on-device edge along the outline, and clears outside", async () => {
    const w = 100, h = 100, local = Buffer.alloc(w * h, 0), google = Buffer.alloc(w * h, 0);
    for (let y = 20; y < 80; y++) for (let x = 20; x < 80; x++) google[y * w + x] = 255;
    local[5 * w + 5] = 255;                                                                  // on-device thinks a far corner is the item
    const g = await guided(local, google, w, h);
    expect(g[50 * w + 50]).toBe(255);                                                        // inside, though the model said no
    expect(g[5 * w + 5]).toBe(0);                                                            // outside Google's outline
  });

  it("cuts the item out along Google's outline, and falls back to this Umbrel alone with a reason", async () => {
    const photo = await disc();
    const alpha = (c: Awaited<ReturnType<typeof cutOut>>, x: number, y: number) => c.rgba[(y * c.width + x) * 4 + 3]!;
    const local = await cutOut(photo);
    expect(local.by).toBe("local");
    expect(alpha(local, 270, 170)).toBeLessThan(60);                                        // white table next to the disc: gone
    const g = await cutOut(photo, async ({ width, height }) => maskFromAnswer(SQUARE, width, height));
    expect(g.by).toBe("google");
    expect(alpha(g, 270, 170)).toBe(255);                                                    // Google said it's the item
    expect(alpha(g, 40, 40)).toBe(0);
    const none = await cutOut(photo, async () => null);
    expect(none).toMatchObject({ by: "local", note: "Google didn't outline the item." });
    const all = await cutOut(photo, async ({ width, height }) => Buffer.alloc(width * height, 255));
    expect(all).toMatchObject({ by: "local", note: "Google's outline of the item wasn't usable." });
    const broken = await cutOut(photo, async () => { throw new Error("boom"); });
    expect(broken).toMatchObject({ by: "local", note: "Google couldn't be asked." });
  }, 60_000);
});

describe("tap an area to restore or erase it (1.22.0)", () => {
  it("fills the connected area of the tapped colour only", () => {
    // 10×10: left half red and removed, right half white and removed
    const w = 10, h = 10, rgba = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) { const red = i % w < 5; rgba.set(red ? [200, 30, 30, 0] : [255, 255, 255, 0], i * 4); }
    expect(fillAt(rgba, w, h, [0.1, 0.5], "keep")).toBe(50);
    expect(rgba[3]).toBe(255);                                                               // red, kept
    expect(rgba[9 * 4 + 3]).toBe(0);                                                         // white, not
    expect(fillAt(rgba, w, h, [0.1, 0.5], "keep")).toBe(0);                                  // already kept: nothing
    expect(fillAt(rgba, w, h, [0.2, 0.2], "remove")).toBe(50);
    expect(rgba[3]).toBe(0);
  });

  it("restores a part the cut-out took away with one tap", async () => {
    const cut = await cutOut(await disc());
    const alpha = (c: typeof cut, x: number, y: number) => c.rgba[(y * c.width + x) * 4 + 3]!;
    const t = await touchUp(cut, { keepMore: 0, strokes: [{ mode: "keep", r: 0.02, pts: [[0.05, 0.05]], fill: true }] });
    expect(alpha(t, 40, 40)).toBe(255);                                                      // the whole white table, back
    expect(alpha(t, 790, 590)).toBe(255);
  }, 30_000);

  it("takes a tap with one point only", () => {
    expect(touchSchema.safeParse({ strokes: [{ mode: "keep", r: 0.02, pts: [[0.1, 0.1]], fill: true }] }).success).toBe(true);
    expect(touchSchema.safeParse({ strokes: [{ mode: "keep", r: 0.02, pts: [[0.1, 0.1], [0.2, 0.2]], fill: true }] }).success).toBe(false);
    expect(touchSchema.safeParse({ strokes: [{ mode: "keep", r: 0.02, pts: [[0.1, 0.1]], fill: "yes" }] }).success).toBe(false);
  });
});

describe("Cut out with Google in the app (1.22.0)", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { fakeGemini.mask = SQUARE; app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("uses the Gemini key when asked, says so, and falls back without one", async () => {
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Pin" })).data.item;
    const ph = (await client.req("POST", `/api/items/${item.id}/photos`, { body: await disc(), headers: { "content-type": "image/jpeg" } })).data.id as string;
    const preview = (w: string) => fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto&with=${w}`, { headers: { cookie: client.cookie } });
    // no Gemini key: this Umbrel alone, and why
    const noKey = await preview("google");
    expect(noKey.status).toBe(200);
    expect(noKey.headers.get("x-cutout")).toBe("local");
    expect(decodeURIComponent(noKey.headers.get("x-cutout-note")!)).toMatch(/Gemini API key/);
    expect((await client.get("/api/settings/ai")).data.geminiKeySet).toBe(false);
    expect((await client.put("/api/settings/apis/gemini", { key: GEMINI_TEST_KEY })).status).toBe(200);
    expect((await client.get("/api/settings/ai")).data.geminiKeySet).toBe(true);
    // the photo was already cut out "with Google" (and fell back): a new photo is asked again
    const ph2 = (await client.req("POST", `/api/items/${item.id}/photos`, { body: await disc(), headers: { "content-type": "image/jpeg" } })).data.id as string;
    const g = await fetch(`${app.base}/api/photos/${ph2}/enhance-preview?bg=auto&with=google`, { headers: { cookie: client.cookie } });
    expect(g.headers.get("x-cutout")).toBe("google");
    expect((await client.get("/api/settings/ai")).data.geminiUsage.all.day).toBe(1);        // counted like any Gemini call
    expect((await preview("local")).headers.get("x-cutout")).toBe("local");
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto&with=nano`, { headers: { cookie: client.cookie } })).status).toBe(400);
    const saved = await client.post(`/api/photos/${ph2}/enhance`, { background: "transparent", with: "google" });
    expect(saved.status).toBe(201);
    expect(saved.data.steps).toMatchObject({ cutout: true, by: "google" });
  }, 60_000);
});
