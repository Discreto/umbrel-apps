import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { editPhoto, editSchema } from "../server/src/photos/edit.js";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";

/** 400×200: a red left half and a blue right half. */
const photo = () => sharp({ create: { width: 400, height: 200, channels: 3, background: "#0000ff" } })
  .composite([{ input: { create: { width: 200, height: 200, channels: 3, background: "#ff0000" } }, left: 0, top: 0 }]).jpeg({ quality: 95 }).toBuffer();
const NONE = { rotate: 0, crop: null, brightness: 100, contrast: 100, saturation: 100 } as const;
const pixel = async (b: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(b).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i]!, data[i + 1]!, data[i + 2]!];
};

describe("Edit photo (turn, crop, light and colour)", () => {
  it("turns, crops, and makes a JPEG without metadata", async () => {
    const turned = await editPhoto(await photo(), { ...NONE, rotate: 90 });
    expect([turned.width, turned.height]).toEqual([200, 400]);
    expect((await pixel(turned.bytes, 100, 50))[0]).toBeGreaterThan(180); // turned right (clockwise, like the preview): red on top
    expect((await pixel(turned.bytes, 100, 350))[0]).toBeLessThan(80);     // blue below
    const cropped = await editPhoto(await photo(), { ...NONE, crop: { x: 0, y: 0, w: 0.5, h: 1 } });
    expect([cropped.width, cropped.height]).toEqual([200, 200]);
    expect((await pixel(cropped.bytes, 190, 100))[0]).toBeGreaterThan(180); // only the red half
    const m = await sharp(cropped.bytes).metadata();
    expect(m.format).toBe("jpeg");
    expect(m.exif).toBeUndefined();
  });

  it("brightens and darkens like the preview's CSS filters", async () => {
    const grey = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#646464" } }).png().toBuffer(); // 100
    expect((await pixel((await editPhoto(grey, { ...NONE, brightness: 150 })).bytes, 25, 25))[0]).toBeGreaterThan(140);
    expect((await pixel((await editPhoto(grey, { ...NONE, brightness: 50 })).bytes, 25, 25))[0]).toBeLessThan(60);
    // contrast 150 %: 100 → 128 + 1.5·(100 − 128) = 86
    expect((await pixel((await editPhoto(grey, { ...NONE, contrast: 150 })).bytes, 25, 25))[0]).toBeCloseTo(86, -1);
  });

  it("accepts only bounded values [A05-4]", () => {
    expect(editSchema.safeParse(NONE).success).toBe(true);
    expect(editSchema.safeParse({ ...NONE, rotate: 45 }).success).toBe(false);
    expect(editSchema.safeParse({ ...NONE, brightness: 400 }).success).toBe(false);
    expect(editSchema.safeParse({ ...NONE, crop: { x: 0.6, y: 0, w: 0.6, h: 1 } }).success).toBe(false);
    expect(editSchema.safeParse({ ...NONE, crop: { x: 0, y: 0, w: 0, h: 1 } }).success).toBe(false);
    expect(editSchema.safeParse({ ...NONE, extra: 1 }).success).toBe(false);
  });
});

describe("Edit photo through the app", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });
  const upload = (itemId: string, body: Buffer) => client.req("POST", `/api/items/${itemId}/photos`, { body, headers: { "content-type": "image/jpeg" } });
  const bytes = async (url: string) => Buffer.from(await (await fetch(app.base + url, { headers: { cookie: client.cookie } })).arrayBuffer());
  const files = () => fs.readdirSync(path.join(app.dataDir, "photos")).sort();

  it("edits from the original, keeps it, gives the photo a new id in the same place, and undoes", async () => {
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Card" })).data.item;
    const original = await photo();
    const a = (await upload(item.id, original)).data.id, b = (await upload(item.id, original)).data.id;
    expect((await client.get(`/api/photos/${b}/edit`)).data).toEqual({ edited: false, edit: null });

    const one = await client.post(`/api/photos/${b}/edit`, { ...NONE, crop: { x: 0, y: 0, w: 0.5, h: 1 } });
    expect(one.status).toBe(200);
    expect(one.data.id).not.toBe(b);
    expect(one.data.photos).toEqual([a, one.data.id]);
    expect((await client.get(`/api/items/${item.id}`)).data.item.photos).toEqual([a, one.data.id]);
    expect((await client.get(`/api/photos/${b}`)).status).toBe(404); // the old id is gone (browsers keep ids for good)
    expect((await sharp(await bytes(`/api/photos/${one.data.id}`)).metadata()).width).toBe(200);
    expect((await bytes(`/api/photos/${one.data.id}?original=1`)).equals(original)).toBe(true);
    expect(files()).toHaveLength(3);
    expect((await client.get(`/api/photos/${one.data.id}/edit`)).data).toEqual({ edited: true, edit: { ...NONE, crop: { x: 0, y: 0, w: 0.5, h: 1 } } });

    // editing again starts from the original (not from the cropped one), and the previous edit's file goes
    const two = await client.post(`/api/photos/${one.data.id}/edit`, { ...NONE, rotate: 90 });
    expect((await sharp(await bytes(`/api/photos/${two.data.id}`)).metadata()).height).toBe(400);
    expect(files()).toHaveLength(3);

    // undo: the original is shown again, under a new id, and only it is kept
    const back = await client.del(`/api/photos/${two.data.id}/edit`);
    expect(back.status).toBe(200);
    expect(back.data.photos).toEqual([a, back.data.id]);
    expect((await bytes(`/api/photos/${back.data.id}`)).equals(original)).toBe(true);
    expect((await client.get(`/api/photos/${back.data.id}/edit`)).data).toEqual({ edited: false, edit: null });
    expect(files()).toHaveLength(2);

    // removing an edited photo removes its original too
    const three = await client.post(`/api/photos/${back.data.id}/edit`, { ...NONE, saturation: 60 });
    expect(files()).toHaveLength(3);
    expect((await client.del(`/api/photos/${three.data.id}`)).status).toBe(200);
    expect(files()).toHaveLength(1);
  });

  it("refuses bad input, other people, no session, and unreadable photos", async () => {
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Card" })).data.item;
    const a = (await upload(item.id, await photo())).data.id;
    expect((await client.post(`/api/photos/${a}/edit`, { ...NONE, rotate: 45 })).status).toBe(400);
    expect((await client.post(`/api/photos/${a}/edit`, { ...NONE, crop: { x: 0.9, y: 0, w: 0.5, h: 1 } })).status).toBe(400);
    expect((await client.post(`/api/photos/${a}/edit`, "nonsense")).status).toBe(400);
    expect((await client.post("/api/photos/nope/edit", NONE)).status).toBe(404);
    const { client: other } = await addPerson(app, client, "someone");
    expect((await other.post(`/api/photos/${a}/edit`, { ...NONE, rotate: 90 })).status).toBe(404);
    expect((await other.get(`/api/photos/${a}/edit`)).status).toBe(404);
    expect((await other.del(`/api/photos/${a}/edit`)).status).toBe(404);
    expect((await other.get(`/api/photos/${a}?original=1`)).status).toBe(404);
    const anon = new Client(app.base);
    expect((await anon.post(`/api/photos/${a}/edit`, NONE)).status).toBe(401);
    expect((await anon.get(`/api/photos/${a}/edit`)).status).toBe(401);
    // CSRF: a state change from another site is refused
    const foreign = new Client(app.base, "https://evil.example");
    foreign.cookie = client.cookie;
    expect([401, 403]).toContain((await foreign.post(`/api/photos/${a}/edit`, { ...NONE, rotate: 90 })).status);
    // nothing to do: the photo stays as it is
    expect((await client.post(`/api/photos/${a}/edit`, NONE)).data.id).toBe(a);
    const broken = (await upload(item.id, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]))).data.id;
    const bad = await client.post(`/api/photos/${broken}/edit`, { ...NONE, rotate: 90 });
    expect(bad.status).toBe(422);
    expect((await client.get(`/api/items/${item.id}`)).data.item.photos).toEqual([a, broken]);
  });
});
