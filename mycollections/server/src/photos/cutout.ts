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
import { guided } from "./gemini-mask.js";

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

/**
 * The owner's touch-up on the cut-out (1.20.9), when the model took away part of the item (or left some background):
 * "Keep more" (0–100) makes the pixels the model was unsure of solid, and brush strokes keep or remove areas by hand.
 * Points are fractions (0–1) of the whole photo, the brush's radius a fraction of its longer side; strokes apply in
 * order, so a later one paints over an earlier one. Capped so a request stays small and quick on a Raspberry Pi
 * [A05-4, A06-3].
 */
const point = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);
export const touchSchema = z.object({
  keepMore: z.number().int().min(0).max(100).default(0),
  // 1.22.0: `fill` = a tap that keeps (or removes) the area around pts[0] of about the same colour, not a stroke
  strokes: z.array(z.object({ mode: z.enum(["keep", "remove"]), r: z.number().min(0.002).max(0.1), pts: z.array(point).min(1).max(600), fill: z.boolean().optional() }).strict()
    .refine((x) => !x.fill || x.pts.length === 1, { message: "A tap has one point." })).max(60).default([]),
}).strict().refine((t) => t.strokes.reduce((n, x) => n + x.pts.length, 0) <= 3000, { message: "Too many brush points." });
export type Touch = z.infer<typeof touchSchema>;
export const NO_TOUCH: Touch = { keepMore: 0, strokes: [] };
export const touched = (t: Touch | undefined): t is Touch => !!t && (t.keepMore > 0 || t.strokes.length > 0);

/** The strokes of one kind as a white-on-black SVG at the photo's size; numbers only (validated), so no markup can get in. */
function strokesSvg(strokes: Touch["strokes"], w: number, h: number): Buffer {
  const long = Math.max(w, h);
  const lines = strokes.map((x) => {
    const pts = x.pts.map(([px, py]) => `${(px * w).toFixed(1)},${(py * h).toFixed(1)}`);
    if (pts.length === 1) pts.push(pts[0]!);
    return `<polyline points="${pts.join(" ")}" fill="none" stroke="#fff" stroke-width="${(x.r * 2 * long).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }).join("");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#000"/>${lines}</svg>`);
}

/** How far a colour may be from the tapped one (|ΔR| + |ΔG| + |ΔB|) and still be filled. */
export const FILL_TOLERANCE = 60;
/**
 * Tap to restore (1.22.0): from the tapped point, the connected pixels of about its colour that the cut-out took away
 * (Keep) or left (Remove) are made solid or clear. A tap on a pixel already as wanted does nothing.
 */
export function fillAt(rgba: Buffer, w: number, h: number, at: [number, number], mode: "keep" | "remove"): number {
  const sx = Math.min(w - 1, Math.floor(at[0] * w)), sy = Math.min(h - 1, Math.floor(at[1] * h)), s = sy * w + sx;
  const want = (i: number) => (mode === "keep" ? rgba[i * 4 + 3]! < 128 : rgba[i * 4 + 3]! >= 128);
  if (!want(s)) return 0;
  const r = rgba[s * 4]!, g = rgba[s * 4 + 1]!, b = rgba[s * 4 + 2]!;
  const seen = new Uint8Array(w * h), queue = new Int32Array(w * h);
  let head = 0, tail = 0, n = 0;
  queue[tail++] = s; seen[s] = 1;
  while (head < tail) {
    const i = queue[head++]!;
    rgba[i * 4 + 3] = mode === "keep" ? 255 : 0; n++;
    const x = i % w, y = (i - x) / w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j < 0 || seen[j]) continue;
      seen[j] = 1;
      if (want(j) && Math.abs(rgba[j * 4]! - r) + Math.abs(rgba[j * 4 + 1]! - g) + Math.abs(rgba[j * 4 + 2]! - b) <= FILL_TOLERANCE) queue[tail++] = j;
    }
  }
  return n;
}

/** The cut-out with the owner's touch-up applied: a new alpha channel, and the item's outline measured again. */
export async function touchUp(cut: Cutout, t: Touch): Promise<Cutout> {
  if (!touched(t)) return cut;
  const { width: w, height: h } = cut;
  const rgba = Buffer.from(cut.rgba);
  // keep more: alpha × (1 + keepMore / 20), so at 100 anything the model gave a sixth of a chance is solid
  if (t.keepMore > 0) { const g = 1 + t.keepMore / 20; for (let i = 3; i < rgba.length; i += 4) rgba[i] = Math.min(255, Math.round(rgba[i]! * g)); }
  // strokes in order, grouped by runs of the same kind (one SVG render per run); a tap is a run of its own
  const runs: Touch["strokes"][] = [];
  for (const x of t.strokes) { const last = runs.at(-1); if (last && !x.fill && !last[0]!.fill && last[0]!.mode === x.mode) last.push(x); else runs.push([x]); }
  for (const run of runs) {
    if (run[0]!.fill) { fillAt(rgba, w, h, run[0]!.pts[0]!, run[0]!.mode); continue; }
    const layer = await sharp(strokesSvg(run, w, h), { density: 72 }).resize(w, h, { fit: "fill" }).extractChannel(0).raw().toBuffer();
    const keep = run[0]!.mode === "keep";
    for (let i = 0; i < w * h; i++) { const v = layer[i]!; if (v) rgba[i * 4 + 3] = keep ? Math.max(rgba[i * 4 + 3]!, v) : Math.min(rgba[i * 4 + 3]!, 255 - v); }
  }
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3]! >= 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) throw new CutoutError("Nothing of the item is left. Undo a stroke, or use Keep.");
  return { ...cut, rgba, box: { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 } };
}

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
export interface Cutout { rgba: Buffer; width: number; height: number; luminance: number; box: { left: number; top: number; width: number; height: number };
  /** 1.22.0: who found the item: Google's outline with the on-device model, or the on-device model alone; and why not Google when asked */
  by: "google" | "local"; note?: string }
/** Google's outline of the item (gemini-mask.ts) at w×h, from the photo as cut out; null when there is none. */
export type Guide = (photo: { rgb: Buffer; width: number; height: number }) => Promise<Buffer | null>;
/** Why Google's outline wasn't used (shown to the owner). */
export class GuideError extends Error {}

export async function cutOut(input: Buffer, guide?: Guide): Promise<Cutout> {
  const opts = { limitInputPixels: LIMIT_PIXELS, failOn: "error" as const };
  const { data: rgb, info } = await sharp(input, opts).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let mask = await maskOf(rgb, w, h);
  let by: Cutout["by"] = "local", note: string | undefined;
  if (guide) {
    // Google's outline, when it gives a sensible one; else the on-device model alone, and the owner is told why
    try {
      const g = await guide({ rgb, width: w, height: h });
      let n = 0;
      if (g) for (const v of g) if (v >= 128) n++;
      if (!g) note = "Google didn't outline the item.";
      else if (n < w * h * 0.005 || n > w * h * 0.985) note = "Google's outline of the item wasn't usable.";
      else { mask = await guided(mask, g, w, h); by = "google"; }
    } catch (e) { note = e instanceof GuideError ? e.message : "Google couldn't be asked."; }
  }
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
  return { rgba: data, width: out.width, height: out.height, luminance: lum.length ? sum / lum.length : 128, box: { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }, by, ...(note ? { note } : {}) };
}

export class CutoutError extends Error {}

/** The cut-out item on its background: a JPEG on a colour, or a PNG when transparent; at most `side` pixels. */
export async function onBackground(cut: Cutout, bg: Background, side = MAX_SIDE, adj: Adjust = NO_ADJUST, crop = false): Promise<{ bytes: Buffer; mime: "image/jpeg" | "image/png"; colour: string | null; /** 1.20.9: the part of the photo shown, as fractions of it (for the touch-up brush) */ frame: { x: number; y: number; w: number; h: number } }> {
  // the background is picked from the item as cut out (its light before the owner's touch), so it doesn't jump
  const colour = colourOf(bg, cut.luminance);
  let frame = { rgba: cut.rgba, width: cut.width, height: cut.height };
  let shown = { x: 0, y: 0, w: 1, h: 1 };
  if (crop) {
    // cropped to the outline, then an even margin (9 % of the longer side) of nothing
    const b = cut.box, pad = Math.round(Math.max(b.width, b.height) * PAD);
    shown = { x: (b.left - pad) / cut.width, y: (b.top - pad) / cut.height, w: (b.width + 2 * pad) / cut.width, h: (b.height + 2 * pad) / cut.height };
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
  if (!colour) return { bytes: await img.png({ compressionLevel: 8 }).toBuffer(), mime: "image/png", colour, frame: shown };
  img = img.flatten({ background: colour });
  return { bytes: await img.jpeg({ quality: 90, mozjpeg: true }).toBuffer(), mime: "image/jpeg", colour, frame: shown };
}
