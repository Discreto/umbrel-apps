/**
 * "Enhance photo": an automatic tidy-up of an item's photo (the owner's choice, 9 Dec 2026). Runs locally
 * with sharp (libvips) in a second or two on a CPU; no AI and nothing leaves the server. The original is never
 * changed: the result is saved as a new photo next to it.
 *
 *   1 straighten  the item's outline is found against the background (the colour of the photo's edges); when
 *                 its smallest enclosing rectangle is tilted by 1°–15°, the photo is turned back by that much
 *   2 crop        only with "Crop to the item": to the item, with a small even margin of the background colour.
 *                 Without it (the default since 1.20.4) the photo keeps its size and framing: a straightened photo is
 *                 cut back to its own size around its centre
 *   3 colour      white balance from the background: a nearly grey background is made neutral (±15 % per channel)
 *   4 light       brightness stretched between its 1st and 99th percentile, the same on every channel (×1.35 at most)
 *   5 sharpen     a mild unsharp mask
 * The result is a JPEG of at most 2,000 pixels on the long side (like uploads), without metadata.
 * Inputs are the app's own stored photos (already checked as JPEG/PNG/WebP); sharp's pixel limit still applies.
 */
import sharp from "sharp";

sharp.cache(false);
sharp.concurrency(1); // a Raspberry Pi / small laptop: one thread for this, the AI may be busy too

const MAX_SIDE = 2000, SAMPLE = 256, LIMIT_PIXELS = 50_000_000;

type RGB = [number, number, number];

/** The background colour: the median of the photo's outermost pixels. */
function borderColour(px: Buffer, w: number, h: number): RGB {
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  const add = (x: number, y: number) => { const i = (y * w + x) * 3; rs.push(px[i]!); gs.push(px[i + 1]!); bs.push(px[i + 2]!); };
  for (let x = 0; x < w; x++) { add(x, 0); add(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { add(0, y); add(w - 1, y); }
  const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1]!;
  return [med(rs), med(gs), med(bs)];
}

/** Pixels that differ clearly from the background: the item. */
function foreground(px: Buffer, w: number, h: number, bg: RGB): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    const d = Math.abs(px[i]! - bg[0]) + Math.abs(px[i + 1]! - bg[1]) + Math.abs(px[i + 2]! - bg[2]);
    if (d > 60) pts.push({ x, y });
  }
  return pts;
}

/** Convex hull (monotone chain). */
function hull(points: { x: number; y: number }[]): { x: number; y: number }[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: typeof p = [], upper: typeof p = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * The tilt (degrees, −45…45) of the smallest rectangle around the item: each hull edge's direction is tried,
 * the one giving the smallest area wins. 0 when there's no clear item.
 */
export function tiltOf(points: { x: number; y: number }[]): number {
  const h = hull(points);
  if (h.length < 3) return 0;
  let best = { area: Infinity, angle: 0 };
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!, b = h[(i + 1) % h.length]!;
    const t = Math.atan2(b.y - a.y, b.x - a.x);
    const c = Math.cos(t), s = Math.sin(t);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of h) { const u = p.x * c + p.y * s, v = -p.x * s + p.y * c; minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v); }
    const area = (maxU - minU) * (maxV - minV);
    if (area < best.area) best = { area, angle: t };
  }
  let deg = (best.angle * 180) / Math.PI;
  deg = ((deg % 90) + 90) % 90; // the rectangle's sides are 90° apart
  return deg > 45 ? deg - 90 : deg;
}

export interface EnhanceResult { bytes: Buffer; mime: "image/jpeg"; steps: { rotated: number; cropped: boolean } }

export async function enhancePhoto(input: Buffer, crop = false): Promise<EnhanceResult> {
  const opts = { limitInputPixels: LIMIT_PIXELS, failOn: "error" as const };
  // a small copy to look at: background, item outline, tilt
  const small = await sharp(input, opts).rotate().resize(SAMPLE, SAMPLE, { fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: sw, height: sh } = small.info;
  const bg = borderColour(small.data, sw, sh);
  const fg = foreground(small.data, sw, sh, bg);
  const share = fg.length / (sw * sh);
  const tilt = share > 0.02 && share < 0.9 ? tiltOf(fg) : 0;
  const rotated = Math.abs(tilt) >= 1 && Math.abs(tilt) <= 15 ? Math.round(-tilt * 10) / 10 : 0;
  const background = { r: bg[0], g: bg[1], b: bg[2] };

  // 1 straighten
  let img = sharp(input, opts).rotate().removeAlpha();
  const own = await sharp(await img.clone().png().toBuffer(), opts).metadata();
  if (rotated) {
    img = sharp(await img.rotate(rotated, { background }).png().toBuffer(), opts);
    // the same size as the photo (1.20.4): turning enlarges the canvas, so its centre is kept
    if (!crop && own.width && own.height) {
      const m = await img.metadata();
      img = sharp(await img.extract({ left: Math.floor(((m.width ?? own.width) - own.width) / 2), top: Math.floor(((m.height ?? own.height) - own.height) / 2), width: own.width, height: own.height }).png().toBuffer(), opts);
    }
  }
  // 2 crop to the item (trim the background), then an even margin of 5 % back
  let buf = await img.png().toBuffer();
  let cropped = false;
  if (crop) try {
    const t = await sharp(buf, opts).trim({ background, threshold: 30 }).png().toBuffer({ resolveWithObject: true });
    const m = await sharp(buf, opts).metadata();
    if (t.info.width >= 32 && t.info.height >= 32 && (t.info.width < (m.width ?? 0) * 0.97 || t.info.height < (m.height ?? 0) * 0.97)) {
      const pad = Math.round(Math.max(t.info.width, t.info.height) * 0.05);
      buf = await sharp(t.data, opts).extend({ top: pad, bottom: pad, left: pad, right: pad, background }).png().toBuffer();
      cropped = true;
    }
  } catch { /* nothing to trim (an even photo): keep it whole */ }
  // 3 white balance from the background: a background that is nearly grey (paper, a table, a wall) is made
  //   neutral, each channel at most ±15 %; a coloured background is left alone (it's probably meant to be)
  const [r, g, b] = bg;
  const grey = (r + g + b) / 3;
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  const gains = grey > 60 && spread < 60 ? bg.map((c) => Math.min(1.15, Math.max(0.87, grey / Math.max(1, c)))) : [1, 1, 1];
  // 4 light: the same stretch on all three channels (colours keep their hue), from the 1st and 99th
  //   percentile of brightness, at most ×1.35
  const lum = await sharp(buf, opts).resize(SAMPLE, SAMPLE, { fit: "inside" }).greyscale().raw().toBuffer();
  const sorted = Uint8Array.from(lum).sort();
  const lo = sorted[Math.floor(sorted.length * 0.01)]!, hi = sorted[Math.floor(sorted.length * 0.99)]!;
  const k = hi - lo > 20 ? Math.min(1.35, 255 / (hi - lo)) : 1;
  const mul = gains.map((x) => x * k), add = gains.map(() => -lo * (k - 1));
  // 5 sharpen; at most 2,000 px; JPEG without metadata
  const bytes = await sharp(buf, opts)
    .linear(mul, add)
    .sharpen({ sigma: 0.8 })
    .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  return { bytes, mime: "image/jpeg", steps: { rotated, cropped } };
}
