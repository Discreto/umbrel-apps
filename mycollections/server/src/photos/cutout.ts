/**
 * Background removal for "Enhance photo" (1.10.0, the owner's choice of 15 Dec 2026): the item is cut out of its
 * photo by U²-Net-p, a 4.7 MB segmentation model (Apache-2.0, the "u2netp" of rembg), run on this server's CPU
 * with ONNX Runtime's WebAssembly build (onnxruntime-web, Microsoft): nothing leaves the Umbrel, and it works on
 * the Alpine (musl) image where the native build wouldn't.
 *
 * The model ships inside the app image (models/u2netp.onnx) and is checked against its SHA-256 before it is
 * loaded [A08-1]: a changed file is refused, never run. One thread, loaded once, on first use.
 *
 * Then, with sharp: the photo keeps its own size and framing (1.20.4, the owner's choice; "Crop to the item" crops
 * it to the item's outline with an even margin of 9 %, as before), its light is evened out (levels
 * from the 1st to 99th percentile of the item only, a touch of contrast, a fine sharpen) and it is set on a
 * background: a colour that contrasts with the item (Auto), one of the swatches, any colour, or transparent (PNG).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { z } from "zod";

sharp.cache(false);

export const U2NETP_SHA256 = "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8";
/** server/dist/photos (or server/src/photos in development) → <app>/models */
export const MODEL_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../models/u2netp.onnx");

const SIDE = 320, MAX_SIDE = 2000, LIMIT_PIXELS = 50_000_000, PAD = 0.09;
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

/** The swatches (the owner's palette) and what Auto picks from. */
export const SWATCHES = { offwhite: "#F8FAFC", softgrey: "#E2E8F0", darkslate: "#1E293B", matteblack: "#0F172A" } as const;
/** "auto", a swatch, "transparent", or any "#RRGGBB" [A05-4]. */
export const backgroundSchema = z.union([z.enum(["auto", "transparent", ...Object.keys(SWATCHES) as (keyof typeof SWATCHES)[]]), z.string().regex(/^#[0-9A-Fa-f]{6}$/)]);
export type Background = z.infer<typeof backgroundSchema>;
/** The owner's touch on the cut-out (1.11.0): brightness and contrast −50 to +50, sharpness 0 to 100; 0 = as cut out. */
export const adjustSchema = z.object({
  brightness: z.coerce.number().int().min(-50).max(50).default(0),
  contrast: z.coerce.number().int().min(-50).max(50).default(0),
  sharpness: z.coerce.number().int().min(0).max(100).default(0),
}).strict();
export type Adjust = z.infer<typeof adjustSchema>;
export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, sharpness: 0 };

/** A light item gets a dark background, a dark one a light background, anything between soft grey (the owner's rule). */
export function autoBackground(luminance: number): string {
  if (luminance > 175) return SWATCHES.darkslate;
  if (luminance < 85) return SWATCHES.offwhite;
  return SWATCHES.softgrey;
}
export const colourOf = (bg: Background, luminance: number): string | null =>
  bg === "transparent" ? null : bg === "auto" ? autoBackground(luminance) : bg.startsWith("#") ? bg.toUpperCase() : SWATCHES[bg as keyof typeof SWATCHES];

type Session = { inputNames: readonly string[]; outputNames: readonly string[]; run(feeds: Record<string, unknown>): Promise<Record<string, { data: unknown }>> };
let session: Promise<{ s: Session; Tensor: new (type: "float32", data: Float32Array, dims: number[]) => unknown }> | null = null;

/** Read the model, check it, load it. Throws (and forgets the attempt, so a fixed file can load later) when it is missing or changed. */
export function loadModel(file = MODEL_PATH, sha256 = U2NETP_SHA256) {
  session ??= (async () => {
    const bytes = fs.readFileSync(file);
    const got = crypto.createHash("sha256").update(bytes).digest("hex");
    if (got !== sha256) throw new Error("The background-removal model doesn't match its checksum; it was not loaded.");
    const ort = await import("onnxruntime-web");
    ort.env.wasm.numThreads = 1;       // a small CPU, and the AI may be busy too
    ort.env.logLevel = "error";
    const s = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
    return { s: s as unknown as Session, Tensor: ort.Tensor as unknown as new (type: "float32", data: Float32Array, dims: number[]) => unknown };
  })().catch((e) => { session = null; throw e; });
  return session;
}
/** For tests: forget the loaded model. */
export const unloadModel = () => { session = null; };

/** The item's mask (0–255, one byte a pixel) at the photo's own size. */
export async function maskOf(rgb: Buffer, width: number, height: number): Promise<Buffer> {
  const { s, Tensor } = await loadModel();
  const small = await sharp(rgb, { raw: { width, height, channels: 3 } }).resize(SIDE, SIDE, { fit: "fill" }).raw().toBuffer();
  // as rembg does: scaled by the brightest value, then the ImageNet mean and deviation
  let max = 1;
  for (const v of small) if (v > max) max = v;
  const input = new Float32Array(3 * SIDE * SIDE);
  for (let i = 0; i < SIDE * SIDE; i++) for (let c = 0; c < 3; c++) input[c * SIDE * SIDE + i] = (small[i * 3 + c]! / max - MEAN[c]!) / STD[c]!;
  const out = await s.run({ [s.inputNames[0]!]: new Tensor("float32", input, [1, 3, SIDE, SIDE]) });
  const pred = out[s.outputNames[0]!]!.data as Float32Array;
  let lo = Infinity, hi = -Infinity;
  for (const v of pred) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;
  const m = Buffer.alloc(SIDE * SIDE);
  for (let i = 0; i < m.length; i++) m[i] = Math.round(((pred[i]! - lo) / span) * 255);
  return sharp(m, { raw: { width: SIDE, height: SIDE, channels: 1 } }).resize(width, height, { fit: "fill", kernel: "cubic" }).extractChannel(0).raw().toBuffer();
}

/** The item cut out at the photo's own size (light evened out, as RGBA), the item's outline in it, and how light it is. */
export interface Cutout { rgba: Buffer; width: number; height: number; luminance: number; box: { left: number; top: number; width: number; height: number } }

export async function cutOut(input: Buffer): Promise<Cutout> {
  const opts = { limitInputPixels: LIMIT_PIXELS, failOn: "error" as const };
  const { data: rgb, info } = await sharp(input, opts).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const mask = await maskOf(rgb, w, h);
  // the item's outline: pixels at least half sure
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]! >= 128) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (n < w * h * 0.005 || n > w * h * 0.985) throw new CutoutError("The item couldn't be told apart from its background.");
  // light: levels from the item's own 1st and 99th percentile of brightness (×1.35 at most), a touch of contrast
  const lum: number[] = [];
  for (let i = 0; i < w * h; i += 7) if (mask[i]! >= 128) lum.push(0.2126 * rgb[i * 3]! + 0.7152 * rgb[i * 3 + 1]! + 0.0722 * rgb[i * 3 + 2]!);
  lum.sort((a, b) => a - b);
  const lo = lum[Math.floor(lum.length * 0.01)] ?? 0, hi = lum[Math.floor(lum.length * 0.99)] ?? 255;
  const k = hi - lo > 20 ? Math.min(1.35, 255 / (hi - lo)) : 1;
  const c = 1.05, mul = k * c, add = -lo * (k - 1) * c + 128 * (1 - c);
  const rgba = Buffer.alloc(w * h * 4);
  let sum = 0;
  for (let i = 0; i < w * h; i++) {
    for (let ch = 0; ch < 3; ch++) rgba[i * 4 + ch] = Math.max(0, Math.min(255, Math.round(rgb[i * 3 + ch]! * mul + add)));
    rgba[i * 4 + 3] = mask[i]!;
  }
  for (const v of lum) sum += Math.max(0, Math.min(255, v * mul + add));
  // the whole frame, micro-sharpened; the outline is kept for "Crop to the item" (onBackground)
  const { data, info: out } = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).sharpen({ sigma: 0.6 }).raw().toBuffer({ resolveWithObject: true });
  return { rgba: data, width: out.width, height: out.height, luminance: lum.length ? sum / lum.length : 128, box: { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 } };
}

export class CutoutError extends Error {}

/** The cut-out item on its background: a JPEG on a colour, or a PNG when transparent; at most `side` pixels. */
export async function onBackground(cut: Cutout, bg: Background, side = MAX_SIDE, adj: Adjust = NO_ADJUST, crop = false): Promise<{ bytes: Buffer; mime: "image/jpeg" | "image/png"; colour: string | null }> {
  // the background is picked from the item as cut out (its light before the owner's touch), so it doesn't jump
  const colour = colourOf(bg, cut.luminance);
  let frame = { rgba: cut.rgba, width: cut.width, height: cut.height };
  if (crop) {
    // cropped to the outline, then an even margin (9 % of the longer side) of nothing
    const b = cut.box, pad = Math.round(Math.max(b.width, b.height) * PAD);
    const { data, info } = await sharp(cut.rgba, { raw: { width: cut.width, height: cut.height, channels: 4 } }).extract(b)
      .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).raw().toBuffer({ resolveWithObject: true });
    frame = { rgba: data, width: info.width, height: info.height };
  }
  let img = sharp(frame.rgba, { raw: { width: frame.width, height: frame.height, channels: 4 } });
  // brightness and contrast on the colour channels only (the item's outline, its alpha, stays as it is)
  if (adj.brightness || adj.contrast) {
    const k = 1 + adj.contrast / 100, add = 128 * (1 - k) + adj.brightness * 2.55;
    img = sharp(await img.linear([k, k, k, 1], [add, add, add, 0]).raw().toBuffer(), { raw: { width: frame.width, height: frame.height, channels: 4 } });
  }
  img = img.resize(side, side, { fit: "inside", withoutEnlargement: true });
  if (adj.sharpness) img = img.sharpen({ sigma: 0.5 + adj.sharpness / 50, m1: 1, m2: 2 });
  if (!colour) return { bytes: await img.png({ compressionLevel: 8 }).toBuffer(), mime: "image/png", colour };
  img = img.flatten({ background: colour });
  return { bytes: await img.jpeg({ quality: 90, mozjpeg: true }).toBuffer(), mime: "image/jpeg", colour };
}
