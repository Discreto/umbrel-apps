/** MyGallery on the client: types, API calls, the date a photo was taken (EXIF), and thumbnails. */
import { api, request } from "./api";

export interface Photo {
  id: string; mine: boolean; owner: string; takenAt: number | null; uploadedAt: number; width: number | null; height: number | null;
  caption: string; name: string; folderIds: string[]; year: string; hasThumb: boolean; edited: boolean; rev: string; edit: { rotate: 0 | 90 | 180 | 270; crop: { x: number; y: number; w: number; h: number } | null; origW?: number; origH?: number } | null; kind: "photo" | "video"; duration: number | null;
  favourite: boolean; archived: boolean; trashedAt: number | null;
}
export interface YearCount { year: string; count: number }
export interface Folder { id: string; parentId: string | null; name: string; count: number; /** with everything in its subfolders (each item once) */ total?: number; subfolders: number; covers: string[]; coverChosen?: boolean; sharedWith?: number }
export interface Person { id: string; name: string }
export interface Link {
  id: string; title: string; password: boolean; allowDownload: boolean; expiresAt: number | null; createdAt: number;
  revoked: boolean; expired: boolean; views: number; photos: string[]; count: number; folder?: string | null;
}

/** The image types the app keeps (checked again on the server by their bytes). */
export const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
/** Videos the app keeps (checked again on the server by their bytes). */
export const VIDEO_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);
export const MAX_VIDEO = 2 * 1024 ** 3;
/** "1:05", "12:30", "1:02:03". */
export const clockOf = (s: number | null) => { if (!s) return ""; const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = String(t % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
/** The photo or its thumbnail; `rev` changes when it's edited, so the browser doesn't show an old cached copy. */
export const fileUrl = (id: string, size: "thumb" | "full" = "thumb", rev = "") => `/api/photos/${encodeURIComponent(id)}/file?${size === "thumb" ? "size=thumb&" : ""}v=${encodeURIComponent(rev)}`;
export const when = (p: Pick<Photo, "takenAt" | "uploadedAt">) => p.takenAt ?? p.uploadedAt;
export const photosChanged = () => window.dispatchEvent(new Event("photos-changed"));

/** Yours (all, one folder, or "none": not in a folder), or shared with you; optionally one year. */
export type PhotoList = "favourites" | "archive" | "trash";
export const listPhotos = (q: { scope?: "mine" | "shared"; folder?: string; year?: string; list?: PhotoList; q?: string } = {}) => {
  const s = new URLSearchParams({ scope: q.scope ?? "mine", limit: "1000" });
  if (q.list) s.set("list", q.list);
  if (q.q) s.set("q", q.q);
  if (q.folder) s.set("folder", q.folder);
  if (q.year) s.set("year", q.year);
  return api<{ total: number; photos: Photo[]; years: YearCount[] }>("GET", `/api/photos?${s}`);
};
/** "On this day": your photos from this day in earlier years, by how many years ago (today in this device's time zone). */
export const listMemories = () => {
  const d = new Date();
  const s = new URLSearchParams({ day: `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, year: String(d.getFullYear()) });
  return api<{ memories: { yearsAgo: number; photos: Photo[] }[] }>("GET", `/api/photos/memories?${s}`);
};
/** Mark or unmark as favourites (yours or shared with you). */
export const setFavourite = (ids: string[], on: boolean) => api("POST", "/api/photos/favourite", { ids, on });
export const setArchived = (ids: string[], on: boolean) => api("POST", "/api/photos/archive", { ids, on });
export const listFolders = () => api<{ folders: Folder[]; notInFolder: number; total: number }>("GET", "/api/folders");
/** Up to 4 photos as a folder's cover, in order; [] goes back to its latest ones. */
export const setCover = (folderId: string, ids: string[]) => api("PUT", `/api/folders/${encodeURIComponent(folderId)}/cover`, { ids });
/** Your photos and videos into one more folder (`add`), or out of one. */
export const setInFolder = (ids: string[], folderId: string, add: boolean) => api("POST", "/api/photos/folders", { ids, folderId, add });
export const listPeople = () => api<{ people: Person[] }>("GET", "/api/people").then((r) => r.people);
/** "Trips / Porto": the names from the top down to this folder. */
export function pathOf(folders: Folder[], id: string | null): Folder[] {
  const out: Folder[] = [];
  for (let cur = id ? folders.find((f) => f.id === id) : undefined; cur && out.length < 8; cur = cur.parentId ? folders.find((f) => f.id === cur!.parentId) : undefined) out.unshift(cur);
  return out;
}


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
export async function uploadPhoto(file: File, folderId: string | null): Promise<string> {
  if (!IMAGE_TYPES.has(file.type)) throw new Error("Only JPEG, PNG and WebP photos can be added.");
  if (file.size > 40 * 1024 * 1024) throw new Error("This photo is larger than 40 MB.");
  const [taken, thumb] = await Promise.all([exifDate(file).catch(() => null), thumbnail(file)]);
  const headers: Record<string, string> = {
    "content-type": file.type, "x-taken-at": String(taken ?? file.lastModified ?? ""), "x-file-name": encodeURIComponent(file.name.slice(0, 200)),
    "x-folder": folderId ?? "",
  };
  if (thumb) { headers["x-width"] = String(thumb.width); headers["x-height"] = String(thumb.height); }
  const res = await request("POST", "/api/photos", undefined, { headers, rawBody: file });
  const { id } = (await res.json()) as { id: string };
  if (thumb) await request("POST", `/api/photos/${encodeURIComponent(id)}/thumb`, undefined, { headers: { "content-type": "image/jpeg" }, rawBody: thumb.blob }).catch(() => undefined);
  return id;
}

/** The first frame worth showing (at 1 s, or the middle of a short clip), its size and length; null when this browser can't play the format. */
async function videoInfo(file: File): Promise<{ blob: Blob | null; width: number; height: number; duration: number } | null> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.preload = "metadata"; v.playsInline = true; v.src = url;
  try {
    await new Promise<void>((ok, fail) => { v.onloadedmetadata = () => ok(); v.onerror = () => fail(new Error("unplayable")); setTimeout(() => fail(new Error("timeout")), 15_000); });
    const info = { width: v.videoWidth, height: v.videoHeight, duration: Number.isFinite(v.duration) ? v.duration : 0 };
    v.currentTime = Math.min(1, info.duration / 2);
    const frame = await new Promise<boolean>((ok) => { v.onseeked = () => ok(true); v.onerror = () => ok(false); setTimeout(() => ok(false), 10_000); });
    if (!frame || !info.width) return { blob: null, ...info };
    const scale = Math.min(1, 480 / Math.max(info.width, info.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(info.width * scale)); c.height = Math.max(1, Math.round(info.height * scale));
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    return { blob: await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.8)), ...info };
  } catch { return null; } finally { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); }
}

/** Uploads a video in pieces (so it also works through a Cloudflare tunnel), then its thumbnail. */
export async function uploadVideo(file: File, folderId: string | null, onProgress?: (fraction: number) => void): Promise<string> {
  if (!VIDEO_TYPES.has(file.type)) throw new Error("Only MP4, MOV and WebM videos can be added.");
  if (file.size > MAX_VIDEO) throw new Error("Videos can be 2 GB at most.");
  const info = await videoInfo(file);
  const start = await api<{ id: string; chunk: number }>("POST", "/api/videos", { size: file.size });
  try {
    for (let o = 0; o < file.size; o += start.chunk) {
      await request("PUT", `/api/videos/${encodeURIComponent(start.id)}?offset=${o}`, undefined, { headers: { "content-type": "application/octet-stream" }, rawBody: file.slice(o, o + start.chunk) });
      onProgress?.(Math.min(1, (o + start.chunk) / file.size));
    }
  } catch (e) { await request("DELETE", `/api/videos/${encodeURIComponent(start.id)}`).catch(() => undefined); throw e; }
  const meta: Record<string, string> = { "x-taken-at": String(file.lastModified || ""), "x-file-name": encodeURIComponent(file.name.slice(0, 200)), "x-folder": folderId ?? "" };
  if (info) { meta["x-width"] = String(info.width); meta["x-height"] = String(info.height); meta["x-duration"] = String(info.duration); }
  const { id } = await api<{ id: string }>("POST", `/api/videos/${encodeURIComponent(start.id)}/finish`, meta);
  if (info?.blob) await request("POST", `/api/photos/${encodeURIComponent(id)}/thumb`, undefined, { headers: { "content-type": "image/jpeg" }, rawBody: info.blob }).catch(() => undefined);
  return id;
}

/** Groups photos by month (newest first): [["2025-08", photos], …]. */
export function byMonth(photos: Photo[]): [string, Photo[]][] {
  const m = new Map<string, Photo[]>();
  for (const p of photos) { const d = new Date(when(p)); const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; m.set(k, [...(m.get(k) ?? []), p]); }
  return [...m.entries()];
}
