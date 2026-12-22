/**
 * "Cut out with Google" (1.22.0, the owner's choice of 19 Dec 2026, option A): Gemini finds the item in the photo
 * (its segmentation), and that outline guides the on-device cut-out (cutout.ts). The owner's Gemini key and model are
 * used; the photo is sent to Google, which the enhancer says before it is used. Never image generation: the photo's
 * own pixels are kept, only which of them belong to the item comes from Google.
 *
 * Gemini answers with a list of { box_2d, mask, label }: the box as [ymin, xmin, ymax, xmax] on a 0–1000 scale, the
 * mask either a polygon of [x, y] points on the same scale (Gemini 3.5) or a base64 PNG probability map of the box
 * (Gemini 2.5). Both are read. The answer is untrusted [L-01]: only numbers go into the SVG that draws a polygon,
 * a PNG is decoded by sharp with a pixel limit, and everything is capped [A06-3]. Anything unreadable gives null, and
 * the cut-out falls back to the on-device model alone.
 */
import sharp from "sharp";
import { apiKey } from "../apis.js";
import { readAi, type AiFetch } from "../ai.js";
import type { DB } from "../db.js";
import { GeminiRateLimit, geminiChat } from "../ai/gemini.js";
import { countGemini } from "../ai/usage.js";
import { HttpError } from "../security/http.js";
import { logInfo } from "../security/log.js";
import { GuideError, type Guide } from "./cutout.js";

sharp.cache(false);

/** What is sent: the photo at most this many pixels on its longer side, as JPEG. */
export const GOOGLE_SIDE = 1024;
const MAX_ITEMS = 8, MAX_POINTS = 4000, MAX_PNG_B64 = 4_000_000;

export const MASK_PROMPT = `Give the segmentation mask of the collectible item in this photo: the whole object and every part of it (for example its ribbon, cord, clasp, clip, card, wrapper or packaging), but not the table, cloth, hand, wall or other background.
Output a JSON list of segmentation masks where each entry contains the 2D bounding box in the key "box_2d", the segmentation mask in the key "mask", and the text label in the key "label".`;

type Pt = [number, number];
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const clamp = (v: number) => Math.max(0, Math.min(1000, v));

/** [[x, y], …] (or one level deeper, several polygons) as point lists on the 0–1000 scale; at most MAX_POINTS in all. */
export function polygonsOf(v: unknown): Pt[][] {
  const out: Pt[][] = [];
  let n = 0;
  const walk = (a: unknown, depth: number) => {
    if (!Array.isArray(a) || depth > 3 || n >= MAX_POINTS) return;
    if (a.length && a.every((p) => Array.isArray(p) && p.length === 2 && num(p[0]) !== null && num(p[1]) !== null)) {
      const pts = (a as [number, number][]).slice(0, MAX_POINTS - n).map(([x, y]) => [clamp(x), clamp(y)] as Pt);
      n += pts.length;
      if (pts.length >= 3) out.push(pts);
      return;
    }
    for (const x of a.slice(0, 50)) walk(x, depth + 1);
  };
  walk(v, 0);
  return out;
}

/** The list Gemini gave, from its JSON answer (```json fences and a wrapping object allowed); [] when unreadable. */
export function entriesOf(text: string): { box: [number, number, number, number] | null; mask: unknown }[] {
  let j: unknown;
  try { j = JSON.parse(text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "")); } catch { return []; }
  if (j && !Array.isArray(j) && typeof j === "object") j = Object.values(j as Record<string, unknown>).find(Array.isArray) ?? [j];
  if (!Array.isArray(j)) return [];
  return j.slice(0, MAX_ITEMS).flatMap((e) => {
    if (!e || typeof e !== "object") return [];
    const o = e as Record<string, unknown>;
    const b = Array.isArray(o.box_2d) && o.box_2d.length === 4 && o.box_2d.every((x) => num(x) !== null) ? (o.box_2d as number[]).map(clamp) as [number, number, number, number] : null;
    return o.mask === undefined && !b ? [] : [{ box: b, mask: o.mask }];
  });
}

/** One entry drawn at w×h, white on black (one byte a pixel), or null when it can't be read. */
async function drawEntry(e: { box: [number, number, number, number] | null; mask: unknown }, w: number, h: number): Promise<Buffer | null> {
  // a base64 PNG probability map of the box (Gemini 2.5)
  if (typeof e.mask === "string" && e.box) {
    const b64 = e.mask.replace(/^data:image\/png;base64,/, "");
    if (b64.length > MAX_PNG_B64 || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) return null;
    const [y0, x0, y1, x1] = e.box;
    const left = Math.round((x0 / 1000) * w), top = Math.round((y0 / 1000) * h);
    const bw = Math.round(((x1 - x0) / 1000) * w), bh = Math.round(((y1 - y0) / 1000) * h);
    if (bw < 2 || bh < 2 || left + bw > w || top + bh > h) return null;
    try {
      const m = await sharp(Buffer.from(b64, "base64"), { limitInputPixels: 4_000_000, failOn: "error" }).greyscale().resize(bw, bh, { fit: "fill" }).threshold(127).raw().toBuffer();
      const out = Buffer.alloc(w * h);
      for (let y = 0; y < bh; y++) m.copy(out, (top + y) * w + left, y * bw, y * bw + bw);
      return out;
    } catch { return null; }
  }
  // a polygon of [x, y] points (Gemini 3.5); only numbers reach the SVG
  const polys = polygonsOf(e.mask);
  if (!polys.length) return null;
  const shapes = polys.map((p) => `<polygon points="${p.map(([x, y]) => `${((x / 1000) * w).toFixed(1)},${((y / 1000) * h).toFixed(1)}`).join(" ")}" fill="#fff"/>`).join("");
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#000"/>${shapes}</svg>`);
  return sharp(svg, { density: 72 }).resize(w, h, { fit: "fill" }).extractChannel(0).raw().toBuffer();
}

/** Gemini's answer as one mask (0 or 255 a pixel) at w×h: every entry together. Null when nothing could be read. */
export async function maskFromAnswer(text: string, w: number, h: number): Promise<Buffer | null> {
  const entries = entriesOf(text);
  let out: Buffer | null = null;
  for (const e of entries) {
    const m = await drawEntry(e, w, h);
    if (!m) continue;
    if (!out) { out = Buffer.alloc(w * h); }
    for (let i = 0; i < out.length; i++) if (m[i]! >= 128) out[i] = 255;
  }
  return out;
}

/**
 * The on-device mask guided by Google's outline: inside the outline (shrunk by about 1 % of the photo) the item is
 * solid, so nothing of it is taken away; along the outline's edge the on-device model's soft edge is kept (never less
 * than Google's own edge inside the outline); outside (grown by the same margin) everything is background.
 */
export async function guided(local: Buffer, google: Buffer, w: number, h: number): Promise<Buffer> {
  const sigma = Math.max(1, Math.max(w, h) * 0.006);
  const soft = await sharp(google, { raw: { width: w, height: h, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer();
  const out = Buffer.alloc(w * h);
  for (let i = 0; i < out.length; i++) { const s = soft[i]!; out[i] = s >= 235 ? 255 : s >= 128 ? Math.max(local[i]!, s) : s >= 20 ? local[i]! : 0; }
  return out;
}

/**
 * The Guide for cutOut that asks the owner's Gemini (its key and model from Settings → AI). Counted in the local Gemini
 * usage like any other call; Google's errors become a GuideError with a plain reason, and the cut-out goes on without it.
 */
export function googleGuide(db: DB, settingsKey: Buffer, fetcher: AiFetch): Guide {
  return async ({ rgb, width, height }) => {
    const key = apiKey(db, settingsKey, "gemini");
    if (!key) throw new GuideError("Add your Gemini API key in Connections → APIs to cut out with Google.");
    const model = readAi(db, settingsKey).geminiModel;
    const jpeg = await sharp(rgb, { raw: { width, height, channels: 3 } }).resize(GOOGLE_SIDE, GOOGLE_SIDE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    let text: string;
    try { text = await geminiChat(key, model, { prompt: MASK_PROMPT, images: [{ mime: "image/jpeg", b64: jpeg.toString("base64") }], maxTokens: 8192 }, fetcher); }
    catch (e) {
      if (!(e instanceof GeminiRateLimit) && e instanceof HttpError && !["ai_unreachable", "ai_timeout", "ai_model_missing"].includes(e.code)) countGemini(db, false);
      logInfo("cutout_google", { model, outcome: e instanceof HttpError ? e.code : "failed" });
      throw new GuideError(e instanceof HttpError ? e.message : "Google couldn't be asked.");
    }
    countGemini(db, false);
    const mask = await maskFromAnswer(text, width, height);
    logInfo("cutout_google", { model, outcome: mask ? "outlined" : "no outline", answerChars: text.length });
    return mask;
  };
}
