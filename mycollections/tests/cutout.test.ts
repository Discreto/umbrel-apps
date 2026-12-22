import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPerson, Client, setUp, startApp, type TestApp } from "./helpers.js";
import { autoBackground, backgroundSchema, colourOf, cutOut, loadModel, MODEL_PATH, onBackground, unloadModel, U2NETP_SHA256 } from "../server/src/photos/cutout.js";

/** A red disc on a white table: something the model can tell apart. */
const disc = (fill = "#c81e1e", bg = "#ffffff") => sharp({ create: { width: 800, height: 600, channels: 3, background: bg } })
  .composite([{ input: Buffer.from(`<svg width="800" height="600"><circle cx="400" cy="300" r="150" fill="${fill}"/></svg>`) }]).jpeg().toBuffer();

describe("cutting the item out (1.10.0)", () => {
  it("refuses a model file that doesn't match its checksum, and loads the real one", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-model-"));
    const bad = path.join(dir, "u2netp.onnx");
    fs.writeFileSync(bad, Buffer.from("not the model"));
    unloadModel();
    await expect(loadModel(bad)).rejects.toThrow("doesn't match its checksum");
    unloadModel();
    await expect(loadModel(MODEL_PATH, U2NETP_SHA256)).resolves.toBeTruthy();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("keeps the photo's size by default (1.20.4), crops to the item when asked, and makes the rest transparent", async () => {
    const cut = await cutOut(await disc());
    expect([cut.width, cut.height]).toEqual([800, 600]);                                       // the whole frame
    const kept = await sharp((await onBackground(cut, "auto")).bytes).metadata();
    expect([kept.width, kept.height]).toEqual([800, 600]);                                     // not zoomed in
    const cropped = await sharp((await onBackground(cut, "auto", 2000, undefined, true)).bytes).metadata();
    // the disc is 300 px across: with 9 % on each side, about 354 px
    expect(cropped.width!).toBeGreaterThan(320); expect(cropped.width!).toBeLessThan(400);
    expect(Math.abs(cropped.width! - cropped.height!)).toBeLessThan(12);
    const at = (x: number, y: number) => cut.rgba[(y * cut.width + x) * 4 + 3]!;
    expect(at(Math.floor(cut.width / 2), Math.floor(cut.height / 2))).toBeGreaterThan(200);   // the item
    expect(at(2, 2)).toBeLessThan(30);                                                         // the corner: background gone
    // a dark red item: a light background on Auto
    const out = await onBackground(cut, "auto");
    expect(out).toMatchObject({ mime: "image/jpeg", colour: "#F8FAFC" });
    const png = await onBackground(cut, "transparent", 200);
    expect(png.mime).toBe("image/png");
    expect(await sharp(png.bytes).metadata()).toMatchObject({ hasAlpha: true });
    expect(Math.max((await sharp(png.bytes).metadata()).width!, (await sharp(png.bytes).metadata()).height!)).toBeLessThanOrEqual(200);
    // the owner's touch (1.11.0): brighter is brighter in the middle of the item, the outline stays, the background colour doesn't move
    const mid = async (b: Buffer) => { const { data, info } = await sharp(b).raw().toBuffer({ resolveWithObject: true }); const i = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels; return data[i]! + data[i + 1]! + data[i + 2]!; };
    const plain = await onBackground(cut, "auto", 200), bright = await onBackground(cut, "auto", 200, { brightness: 40, contrast: 0, sharpness: 0 });
    expect(await mid(bright.bytes)).toBeGreaterThan(await mid(plain.bytes) + 60);
    expect(bright.colour).toBe(plain.colour);
    const flat = await onBackground(cut, "transparent", 200, { brightness: 0, contrast: -50, sharpness: 100 });
    expect(await sharp(flat.bytes).metadata()).toMatchObject({ hasAlpha: true });
  }, 30_000);

  it("picks a background that contrasts with the item, and only takes known values", () => {
    expect([autoBackground(220), autoBackground(40), autoBackground(130)]).toEqual(["#1E293B", "#F8FAFC", "#E2E8F0"]);
    expect([colourOf("darkslate", 0), colourOf("#abcdef", 0), colourOf("transparent", 0), colourOf("auto", 200)]).toEqual(["#1E293B", "#ABCDEF", null, "#1E293B"]);
    for (const ok of ["auto", "offwhite", "softgrey", "darkslate", "matteblack", "transparent", "#0f172a"]) expect(backgroundSchema.safeParse(ok).success).toBe(true);
    for (const bad of ["red", "#fff", "url(x)", "#12345g", "", "#1234567"]) expect(backgroundSchema.safeParse(bad).success).toBe(false);
  });
});

describe("Enhance photo with a cut-out (1.10.0)", () => {
  let app: TestApp, client: Client;
  beforeEach(async () => { app = await startApp(); ({ client } = await setUp(app)); });
  afterEach(async () => { await app.close(); });

  it("previews on any background, saves a copy next to the original, and refuses others and bad input", async () => {
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Pin" })).data.item;
    const ph = (await client.req("POST", `/api/items/${item.id}/photos`, { body: await disc(), headers: { "content-type": "image/jpeg" } })).data.id as string;
    const pre = await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto`, { headers: { cookie: client.cookie } });
    expect(pre.status).toBe(200);
    expect(pre.headers.get("content-type")).toBe("image/jpeg");
    expect(pre.headers.get("x-background")).toBe("#F8FAFC");
    expect(pre.headers.get("cache-control")).toBe("private, no-store");
    const t0 = Date.now();
    const again = await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=transparent`, { headers: { cookie: client.cookie } });
    expect(again.headers.get("content-type")).toBe("image/png");
    expect(Date.now() - t0).toBeLessThan(1500);                                              // the cut-out is kept: only the background changes
    // malformed, someone else's, signed out
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=javascript:x`, { headers: { cookie: client.cookie } })).status).toBe(400);
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto&x=1`, { headers: { cookie: client.cookie } })).status).toBe(400);
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto&brightness=51`, { headers: { cookie: client.cookie } })).status).toBe(400);
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto&sharpness=-1`, { headers: { cookie: client.cookie } })).status).toBe(400);
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto&contrast=abc`, { headers: { cookie: client.cookie } })).status).toBe(400);
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto&brightness=20&contrast=-10&sharpness=50`, { headers: { cookie: client.cookie } })).status).toBe(200);
    expect((await client.post(`/api/photos/${ph}/enhance`, { background: "auto", adjust: { brightness: 99 } })).status).toBe(400);
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto`)).status).toBe(401);
    const other = (await addPerson(app, client)).client;
    expect((await fetch(`${app.base}/api/photos/${ph}/enhance-preview?bg=auto`, { headers: { cookie: other.cookie } })).status).toBe(404);
    expect((await other.post(`/api/photos/${ph}/enhance`, { background: "auto" })).status).toBe(404);
    expect((await client.post(`/api/photos/${ph}/enhance`, { background: "<b>" })).status).toBe(400);
    // apply: a copy right after the original, which stays
    const saved = await client.post(`/api/photos/${ph}/enhance`, { background: "transparent" });
    expect(saved.status).toBe(201);
    expect(saved.data.photos).toEqual([ph, saved.data.id]);
    expect(saved.data.steps).toEqual({ cutout: true, by: "local", crop: false, background: "transparent" });
    const img = await fetch(`${app.base}/api/photos/${saved.data.id}`, { headers: { cookie: client.cookie } });
    expect(img.headers.get("content-type")).toBe("image/png");
    const touched = await client.post(`/api/photos/${ph}/enhance`, { background: "offwhite", adjust: { brightness: 10, contrast: 5, sharpness: 20 } });
    expect(touched.data.steps).toEqual({ cutout: true, by: "local", crop: false, background: "#F8FAFC", adjust: { brightness: 10, contrast: 5, sharpness: 20 } });
    // without a background: the tidy-up of before 1.10.0, as older pages ask for it
    const plain = await client.post(`/api/photos/${ph}/enhance`, {});
    expect(plain.status).toBe(201);
    expect(plain.data.steps).not.toHaveProperty("cutout");
  }, 60_000);

  it("says plainly when there is no item to cut out", async () => {
    const c = (await client.post("/api/collections", { name: "Pins" })).data.id;
    const item = (await client.post(`/api/collections/${c}/items`, { name: "Blank" })).data.item;
    const blank = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#808080" } }).jpeg().toBuffer();
    const ph = (await client.req("POST", `/api/items/${item.id}/photos`, { body: blank, headers: { "content-type": "image/jpeg" } })).data.id as string;
    const r = await client.post(`/api/photos/${ph}/enhance`, { background: "auto" });
    expect(r.status, JSON.stringify(r.data)).toBe(422);
    expect(JSON.stringify(r.data)).toContain("couldn't be told apart");
  }, 30_000);
});
