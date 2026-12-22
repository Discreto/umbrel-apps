import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";
import { cutOut, touchSchema, touchUp, CutoutError } from "../server/src/photos/cutout.js";

/** A red disc on a white table. */
const disc = () => sharp({ create: { width: 800, height: 600, channels: 3, background: "#ffffff" } })
  .composite([{ input: Buffer.from(`<svg width="800" height="600"><circle cx="400" cy="300" r="150" fill="#c81e1e"/></svg>`) }]).jpeg().toBuffer();

describe("fixing the cut-out by hand (1.20.9)", () => {
  it("keeps what a Keep stroke covers, removes what a Remove stroke covers, in order, and measures the outline again", async () => {
    const cut = await cutOut(await disc());
    const alpha = (c: typeof cut, x: number, y: number) => c.rgba[(y * c.width + x) * 4 + 3]!;
    expect(alpha(cut, 60, 60)).toBeLessThan(30);                                    // background, gone
    const kept = await touchUp(cut, { keepMore: 0, strokes: [{ mode: "keep", r: 0.02, pts: [[0.05, 0.1], [0.1, 0.1]] }] });
    expect(alpha(kept, 60, 60)).toBe(255);                                          // painted back
    expect(kept.box.left).toBeLessThan(50);                                         // the outline grows to hold it
    expect(alpha(cut, 60, 60)).toBeLessThan(30);                                    // the kept cut-out isn't changed
    const later = await touchUp(cut, { keepMore: 0, strokes: [{ mode: "keep", r: 0.02, pts: [[0.075, 0.1]] }, { mode: "remove", r: 0.02, pts: [[0.075, 0.1]] }] });
    expect(alpha(later, 60, 60)).toBeLessThan(10);                                  // a later stroke paints over an earlier one
    const hole = await touchUp(cut, { keepMore: 0, strokes: [{ mode: "remove", r: 0.02, pts: [[0.5, 0.5]] }] });
    expect(alpha(hole, 400, 300)).toBeLessThan(10);
    expect(alpha(hole, 400, 200)).toBeGreaterThan(200);                             // only under the brush
    expect(await touchUp(cut, { keepMore: 0, strokes: [] })).toBe(cut);              // nothing to do: the same cut-out
    await expect(touchUp(cut, { keepMore: 0, strokes: [{ mode: "remove", r: 0.1, pts: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0], [1, 1], [0, 0.5], [1, 0.5], [0.5, 0], [0.5, 1], [1, 0], [0, 1]] }] }))
      .rejects.toBeInstanceOf(CutoutError);                                         // nothing left
  }, 30_000);

  it("makes half-sure pixels solid with Keep more", async () => {
    const cut = await cutOut(await disc());
    const i = cut.rgba.findIndex((v, n) => n % 4 === 3 && v > 40 && v < 120);       // an unsure pixel on the outline
    if (i < 0) return;                                                               // a crisp mask: nothing unsure to show
    const more = await touchUp(cut, { keepMore: 100, strokes: [] });
    expect(more.rgba[i]!).toBe(255);
  }, 30_000);

  it("only takes small, well-formed touch-ups", () => {
    const ok = { keepMore: 10, strokes: [{ mode: "keep", r: 0.02, pts: [[0.1, 0.2]] }] };
    expect(touchSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { ...ok, keepMore: 101 }, { ...ok, keepMore: -1 }, { ...ok, extra: 1 },
      { keepMore: 0, strokes: [{ mode: "paint", r: 0.02, pts: [[0.1, 0.2]] }] },
      { keepMore: 0, strokes: [{ mode: "keep", r: 0.5, pts: [[0.1, 0.2]] }] },
      { keepMore: 0, strokes: [{ mode: "keep", r: 0.02, pts: [[1.1, 0.2]] }] },
      { keepMore: 0, strokes: [{ mode: "keep", r: 0.02, pts: [] }] },
      { keepMore: 0, strokes: [{ mode: "keep", r: 0.02, pts: [["<svg>", 0]] }] },
      { keepMore: 0, strokes: Array.from({ length: 61 }, () => ({ mode: "keep", r: 0.02, pts: [[0.1, 0.1]] })) },
      { keepMore: 0, strokes: Array.from({ length: 6 }, () => ({ mode: "keep", r: 0.02, pts: Array.from({ length: 600 }, () => [0.1, 0.1]) })) },
    ]) expect(touchSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false);
  });
});

describe("Enhance photo with a touch-up (1.20.9)", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("previews and saves the fixed cut-out; refuses strangers, sign-out and bad brushes", async () => {
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Pin" })).data.item;
    const ph = (await client.req("POST", `/api/items/${item.id}/photos`, { body: await disc(), headers: { "content-type": "image/jpeg" } })).data.id as string;
    const touch = { keepMore: 20, strokes: [{ mode: "keep", r: 0.03, pts: [[0.05, 0.1], [0.12, 0.1]] }] };
    const pre = await client.req("POST", `/api/photos/${ph}/enhance-preview`, { json: { bg: "auto", crop: true, touch } });
    expect(pre.status).toBe(200);
    // the part of the photo shown, so the brush lands where it's drawn: cropped around the disc and the stroke
    const f = (pre.headers.get("x-frame") ?? "").split(",").map(Number);
    expect(f).toHaveLength(4);
    expect(f[0]!).toBeLessThan(0.05);
    expect((await client.post(`/api/photos/${ph}/enhance-preview`, { bg: "auto", touch: { keepMore: 0, strokes: [{ mode: "x", r: 0.02, pts: [[0, 0]] }] } })).status).toBe(400);
    expect((await client.post(`/api/photos/${ph}/enhance-preview`, { bg: "auto", touch, other: 1 })).status).toBe(400);
    const other = (await addPerson(app, client)).client;
    expect((await other.post(`/api/photos/${ph}/enhance-preview`, { bg: "auto", touch })).status).toBe(404);
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview`, { method: "POST", headers: { "content-type": "application/json", origin: app.base }, body: JSON.stringify({ bg: "auto" }) })).status).toBe(401);
    // a body over the app's 64 KB limit is refused before any work
    const huge = { bg: "auto", touch: { keepMore: 0, strokes: [{ mode: "keep", r: 0.02, pts: Array.from({ length: 5000 }, () => [0.123456789, 0.123456789]) }] } };
    expect((await client.post(`/api/photos/${ph}/enhance-preview`, huge)).status).toBe(413);
    const saved = await client.post(`/api/photos/${ph}/enhance`, { background: "transparent", touch });
    expect(saved.status).toBe(201);
    expect(saved.data.steps).toEqual({ cutout: true, by: "local", crop: false, background: "transparent", touch: { keepMore: 20, strokes: 1 } });
    const png = await fetch(`${app.base}/api/photos/${saved.data.id}`, { headers: { cookie: client.cookie } });
    const { data, info } = await sharp(Buffer.from(await png.arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
    expect(data[(Math.round(info.height * 0.1) * info.width + Math.round(info.width * 0.08)) * 4 + 3]!).toBe(255);   // the stroke was kept
  }, 60_000);
});
