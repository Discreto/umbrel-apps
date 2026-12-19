import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { enhancePhoto, tiltOf } from "../server/src/photos/enhance.js";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

/** A light grey photo with a dark blue card on it, turned by `deg`, with a slight yellow cast. */
async function photo(deg: number): Promise<Buffer> {
  const card = await sharp({ create: { width: 220, height: 140, channels: 3, background: { r: 20, g: 40, b: 120 } } }).png().toBuffer();
  const turned = await sharp(card).rotate(deg, { background: { r: 235, g: 230, b: 200 } }).png().toBuffer();
  return sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 235, g: 230, b: 200 } } })
    .composite([{ input: turned, left: 250, top: 200 }]).jpeg({ quality: 90 }).toBuffer();
}

describe("Enhance photo (automatic tidy-up)", () => {
  it("finds the tilt of a rectangle", () => {
    const pts: { x: number; y: number }[] = [];
    const t = (8 * Math.PI) / 180;
    for (let u = 0; u <= 100; u += 2) for (let v = 0; v <= 50; v += 2) pts.push({ x: u * Math.cos(t) - v * Math.sin(t), y: u * Math.sin(t) + v * Math.cos(t) });
    expect(tiltOf(pts)).toBeCloseTo(8, 0);
    expect(tiltOf([{ x: 0, y: 0 }])).toBe(0);
  });

  it("keeps the photo's size by default (1.20.4): straightened, not zoomed in", async () => {
    const out = await enhancePhoto(await photo(7));
    expect(out.steps.cropped).toBe(false);
    expect(Math.abs(out.steps.rotated)).toBeGreaterThan(5);
    const m = await sharp(out.bytes).metadata();
    expect([m.width, m.height]).toEqual([800, 600]);
  });

  it("straightens, crops to the item when asked, balances the colour, and makes a JPEG without metadata", async () => {
    const out = await enhancePhoto(await photo(7), true);
    expect(out.mime).toBe("image/jpeg");
    expect(out.steps.cropped).toBe(true);
    expect(Math.abs(out.steps.rotated)).toBeGreaterThan(5);
    expect(Math.abs(out.steps.rotated)).toBeLessThan(9);
    const m = await sharp(out.bytes).metadata();
    expect(m.format).toBe("jpeg");
    expect(m.width!).toBeLessThan(500);                     // cropped from 800 wide to the card and a margin
    expect(m.exif).toBeUndefined();
    const flat = await enhancePhoto(await sharp({ create: { width: 300, height: 200, channels: 3, background: "#808080" } }).png().toBuffer());
    expect(flat.steps).toEqual({ rotated: 0, cropped: false });   // nothing to find: kept whole
  });

  it("is refused for something that isn't a readable image", async () => {
    await expect(enhancePhoto(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]))).rejects.toThrow();
  });
});

describe("Enhance photo through the app", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });
  const upload = (itemId: string, body: Buffer, type = "image/jpeg") => client.req("POST", `/api/items/${itemId}/photos`, { body, headers: { "content-type": type } });

  it("adds the tidied copy right after the original and keeps the original as it was", async () => {
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Card" })).data.item;
    const original = await photo(6);
    const a = (await upload(item.id, original)).data.id, b = (await upload(item.id, original)).data.id;
    const r = await client.post(`/api/photos/${a}/enhance`, {});
    expect(r.status).toBe(201);
    expect(r.data.photos).toEqual([a, r.data.id, b]);
    expect((await client.get(`/api/items/${item.id}`)).data.item.photos).toEqual([a, r.data.id, b]);
    const stored = (app.db.prepare("SELECT stored_name FROM photos WHERE id = ?").get(a) as { stored_name: string }).stored_name;
    expect(fs.readFileSync(path.join(app.dataDir, "photos", stored)).equals(original)).toBe(true);
    const made = await client.req("GET", `/api/photos/${r.data.id}`);
    expect(made.headers.get("content-type")).toBe("image/jpeg");
    expect(fs.readdirSync(path.join(app.dataDir, "photos"))).toHaveLength(3);
    // the same size by default; smaller (cropped to the card) when asked (1.20.4)
    const fileOf = (id: string) => path.join(app.dataDir, "photos", (app.db.prepare("SELECT stored_name FROM photos WHERE id = ?").get(id) as { stored_name: string }).stored_name);
    expect((await sharp(fileOf(r.data.id)).metadata()).width).toBe(800);
    const crop = await client.post(`/api/photos/${a}/enhance`, { crop: true });
    expect(crop.status).toBe(201);
    expect((await sharp(fileOf(crop.data.id)).metadata()).width!).toBeLessThan(500);
    // bad input, someone else's photo, a full item, an unreadable photo
    expect((await client.post(`/api/photos/${a}/enhance`, { strength: 11 })).status).toBe(400);
    expect((await client.post(`/api/photos/${a}/enhance`, { crop: "yes" })).status).toBe(400);          // a boolean only
    expect((await client.post("/api/photos/nope/enhance", {})).status).toBe(404);
    const { client: other } = await addPerson(app, client, "someone");
    expect((await other.post(`/api/photos/${a}/enhance`, {})).status).toBe(404);
    for (let i = 4; i < 12; i++) await upload(item.id, original);
    expect((await client.post(`/api/photos/${a}/enhance`, {})).status).toBe(409);
    const item2 = (await client.post(`/api/collections/${c}/items`, { name: "Broken" })).data.item;
    const broken = (await upload(item2.id, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]))).data.id;
    const bad = await client.post(`/api/photos/${broken}/enhance`, {});
    expect(bad.status).toBe(422);
    expect(bad.data.message ?? bad.data.error).toMatch(/couldn't be enhanced/);
    expect((await client.get(`/api/items/${item2.id}`)).data.item.photos).toEqual([broken]);
  });
});
