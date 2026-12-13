/**
 * "Edit photo" (the owner's ask, 13 Dec 2026, like the editor in MyGallery): turn in 90° steps, crop, and adjust
 * brightness, contrast and saturation. The browser only shows a preview and sends *what* to do; the picture is
 * made here with sharp, always from the untouched original, so editing again or undoing never loses quality.
 * The result is a JPEG of at most 2,000 pixels on the long side (like uploads), without metadata.
 *
 * Order (the same as the preview's): turn → crop (fractions of the turned picture) → brightness → contrast →
 * saturation. Brightness and contrast follow CSS's brightness()/contrast() filters, so the saved picture looks like
 * the preview: v' = c·(b·v) + 128·(1 − c); saturation is sharp's modulate (close to CSS saturate()).
 */
import sharp from "sharp";
import { z } from "zod";

sharp.cache(false);

const MAX_SIDE = 2000, LIMIT_PIXELS = 50_000_000;
const part = z.number().finite().min(0).max(1);
const level = z.number().int().min(50).max(150);

/** What the browser may ask for [A05-4]: every value bounded, nothing else accepted. */
export const editSchema = z.object({
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  crop: z.object({ x: part, y: part, w: part.min(0.02), h: part.min(0.02) }).strict()
    .refine((c) => c.x + c.w <= 1.0001 && c.y + c.h <= 1.0001, "The crop must stay inside the photo.").nullable(),
  brightness: level.default(100),
  contrast: level.default(100),
  saturation: level.default(100),
}).strict();
export type PhotoEdit = z.infer<typeof editSchema>;

/** True when the edit changes nothing (then the original is simply shown again). */
export const isNoEdit = (e: PhotoEdit) => e.rotate === 0 && !e.crop && e.brightness === 100 && e.contrast === 100 && e.saturation === 100;

export async function editPhoto(original: Buffer, e: PhotoEdit): Promise<{ bytes: Buffer; mime: "image/jpeg"; width: number; height: number }> {
  // 1 turn: first upright from the camera's orientation tag (as the browser shows it), then by the chosen steps
  const turned = await sharp(original, { limitInputPixels: LIMIT_PIXELS }).autoOrient().rotate(e.rotate).toBuffer({ resolveWithObject: true });
  const W = turned.info.width, H = turned.info.height;
  let img = sharp(turned.data, { limitInputPixels: LIMIT_PIXELS });
  // 2 crop, in whole pixels, at least one, never past the edge
  if (e.crop) {
    const left = Math.min(W - 1, Math.max(0, Math.round(e.crop.x * W))), top = Math.min(H - 1, Math.max(0, Math.round(e.crop.y * H)));
    const width = Math.max(1, Math.min(W - left, Math.round(e.crop.w * W))), height = Math.max(1, Math.min(H - top, Math.round(e.crop.h * H)));
    img = img.extract({ left, top, width, height });
  }
  // 3 light and colour
  const b = e.brightness / 100, c = e.contrast / 100, s = e.saturation / 100;
  if (b !== 1 || c !== 1) img = img.linear(c * b, 128 * (1 - c));
  if (s !== 1) img = img.modulate({ saturation: s });
  const out = await img.resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90, mozjpeg: false }).toBuffer({ resolveWithObject: true });
  return { bytes: out.data, mime: "image/jpeg", width: out.info.width, height: out.info.height };
}
