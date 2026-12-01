/** MyPictures on the client: types, API calls, the date a photo was taken (EXIF), and thumbnails. */
import { api, request } from "./api";

export interface Photo {
  id: string; mine: boolean; owner: string; takenAt: number | null; uploadedAt: number; width: number | null; height: number | null;
  caption: string; name: string; tags: string[]; year: string; hasThumb: boolean;
}
export interface TagCount { tag: string; count: number }
export interface Person { id: string; name: string }
export interface Link {
  id: string; title: string; password: boolean; allowDownload: boolean; expiresAt: number | null; createdAt: number;
  revoked: boolean; expired: boolean; views: number; photos: string[]; count: number;
}

/** The image types the app keeps (checked again on the server by their bytes). */
export const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const fileUrl = (id: string, size: "thumb" | "full" = "thumb") => `/api/photos/${encodeURIComponent(id)}/file${size === "thumb" ? "?size=thumb" : ""}`;
export const when = (p: Pick<Photo, "takenAt" | "uploadedAt">) => p.takenAt ?? p.uploadedAt;
export const photosChanged = () => window.dispatchEvent(new Event("photos-changed"));

export const listPhotos = (q: { scope?: "mine" | "shared"; tags?: string[] } = {}) => {
  const s = new URLSearchParams({ scope: q.scope ?? "mine", limit: "500" });
  if (q.tags?.length) s.set("tags", q.tags.join(","));
  return api<{ total: number; photos: Photo[]; tags: TagCount[] }>("GET", `/api/photos?${s}`);
};
export const listTags = () => api<{ tags: TagCount[] }>("GET", "/api/tags").then((r) => r.tags);
export const listPeople = () => api<{ people: Person[] }>("GET", "/api/people").then((r) => r.people);

/** "Holiday, Porto" → ["Holiday", "Porto"] (no "<", ">", at most 40 characters each). */
export const splitTags = (text: string) => [...new Set(text.split(",").map((t) => t.trim()).filter((t) => t && t.length <= 40 && !/[<>]/.test(t)))].slice(0, 20);

/**
 * DateTimeOriginal from a JPEG's EXIF (APP1), read from the first 128 KB. Only that one field is read;
 * the file goes up unchanged. Returns ms (local time as written by the camera, taken as UTC) or null.
 */
export async function exifDate(file: File): Promise<number | null> {
  if (file.type !== "image/jpeg") return null;
  const v = new DataView(await file.slice(0, 131072).arrayBuffer());
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
  let o = 2;
  while (o + 4 <= v.byteLength) {
    const marker = v.getUint16(o), len = v.getUint16(o + 2);
    if (marker === 0xffe1 && o + 10 <= v.byteLength && v.getUint32(o + 4) === 0x45786966) return readTiff(v, o + 10, Math.min(v.byteLength, o + 2 + len));
    if ((marker & 0xff00) !== 0xff00 || len < 2) return null;
    o += 2 + len;
  }
  return null;
}
function readTiff(v: DataView, start: number, end: number): number | null {
  if (start + 8 > end) return null;
  const le = v.getUint16(start) === 0x4949;
  const u16 = (p: number) => v.getUint16(p, le), u32 = (p: number) => v.getUint32(p, le);
  const entries = (ifd: number) => {
    const at = start + ifd; if (at + 2 > end) return [];
    const n = Math.min(u16(at), 200), out: { tag: number; count: number; value: number }[] = [];
    for (let i = 0; i < n && at + 2 + i * 12 + 12 <= end; i++) { const e = at + 2 + i * 12; out.push({ tag: u16(e), count: u32(e + 4), value: u32(e + 8) }); }
    return out;
  };
  const exif = entries(u32(start + 4)).find((e) => e.tag === 0x8769);
  const all = [...(exif ? entries(exif.value) : []), ...entries(u32(start + 4))];
  const d = all.find((e) => e.tag === 0x9003) ?? all.find((e) => e.tag === 0x0132);
  if (!d || d.count < 19 || start + d.value + 19 > end) return null;
  let s = ""; for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(start + d.value + i));
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const t = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!);
  return Number.isFinite(t) && t > Date.UTC(1900, 0, 1) ? t : null;
}

/** A 480-pixel JPEG for the grid, made in the browser. */
async function thumbnail(file: File): Promise<{ blob: Blob; width: number; height: number } | null> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bmp) return null;
  const scale = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const out = { width: bmp.width, height: bmp.height };
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.8));
  return blob ? { blob, ...out } : null;
}

/** Uploads the original file as it is, then its thumbnail. */
export async function uploadPhoto(file: File, tags: string[]): Promise<string> {
  if (!IMAGE_TYPES.has(file.type)) throw new Error("Only JPEG, PNG and WebP photos can be added.");
  if (file.size > 40 * 1024 * 1024) throw new Error("This photo is larger than 40 MB.");
  const [taken, thumb] = await Promise.all([exifDate(file).catch(() => null), thumbnail(file)]);
  const headers: Record<string, string> = {
    "content-type": file.type, "x-taken-at": String(taken ?? file.lastModified ?? ""), "x-file-name": encodeURIComponent(file.name.slice(0, 200)),
    "x-tags": tags.map(encodeURIComponent).join(","),
  };
  if (thumb) { headers["x-width"] = String(thumb.width); headers["x-height"] = String(thumb.height); }
  const res = await request("POST", "/api/photos", undefined, { headers, rawBody: file });
  const { id } = (await res.json()) as { id: string };
  if (thumb) await request("POST", `/api/photos/${encodeURIComponent(id)}/thumb`, undefined, { headers: { "content-type": "image/jpeg" }, rawBody: thumb.blob }).catch(() => undefined);
  return id;
}

/** Groups photos by month (newest first): [["2025-08", photos], …]. */
export function byMonth(photos: Photo[]): [string, Photo[]][] {
  const m = new Map<string, Photo[]>();
  for (const p of photos) { const d = new Date(when(p)); const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; m.set(k, [...(m.get(k) ?? []), p]); }
  return [...m.entries()];
}
