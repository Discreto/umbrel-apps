/**
 * Photos and videos: upload, list (yours or shared with you), by folder and year, move to a folder, caption, delete,
 * and share with other people of this app. Every route is behind the session and CSRF middleware (app.ts).
 * Access is checked per photo [A01-2]: the owner can do everything; someone it was shared with can only see
 * it. A photo neither yours nor shared with you is "not found" (no hint that it exists).
 * Files: JPEG, PNG or WebP photos (40 MB) and MP4, MOV or WebM videos (2 GB, streamed to disk), recognised by
 * their first bytes; thumbnails 1 MB JPEG. Random names under DATA_DIR/photos (0600), served only here with
 * their real type, nosniff and a sandboxing CSP; videos with byte ranges so the player can seek.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { idParam, parseBody } from "../validation.js";
import { readExif } from "../exif.js";
import { canAddTo, canSee, folderMap, inFolders, ownFoldersOf, sharedFolderIds, subtree } from "../access.js";

const idsSchema = z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).min(1).max(500);
const MAX_PHOTOS = 200_000;
/** How long something stays in the trash before it is deleted for good. */
export const TRASH_DAYS = 30;

export interface PhotoRow { id: string; owner_id: string; stored_name: string; thumb_name: string | null; mime: string; size: number; width: number | null; height: number | null; taken_at: number | null; uploaded_at: number; original_name: string; caption: string; kind: string; duration: number | null; edited_name: string | null; edit_json: string; archived_at: number | null; trashed_at: number | null }

/** The type from the first bytes; anything else is refused [A05-6]. */
export function imageType(b: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

/** MP4 / MOV (ISO base media: "ftyp" at byte 4, not an image brand like HEIC or AVIF) or WebM (EBML). */
export function videoType(b: Buffer): "video/mp4" | "video/quicktime" | "video/webm" | null {
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (b.length < 12 || b.subarray(4, 8).toString("latin1") !== "ftyp") return null;
  const brand = b.subarray(8, 12).toString("latin1");
  if (/^(heic|heix|hevc|heim|heis|mif1|msf1|avif|avis)$/.test(brand)) return null;
  return brand === "qt  " ? "video/quicktime" : "video/mp4";
}
export const MAX_VIDEO_BYTES = 2 * 1024 ** 3;

export function fileStore(dataDir: string) {
  const dir = path.join(dataDir, "photos");
  const file = (name: string) => { if (!/^[0-9a-f]{32}\.bin$/.test(name)) throw notFound(); return path.join(dir, name); };
  return {
    file,
    save(buf: Buffer): string {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const name = crypto.randomBytes(16).toString("hex") + ".bin";
      fs.writeFileSync(file(name), buf, { mode: 0o600, flag: "wx" });
      return name;
    },
    /** A new, empty file for a video being uploaded in pieces. */
    create(): string {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const name = crypto.randomBytes(16).toString("hex") + ".bin";
      fs.closeSync(fs.openSync(file(name), "wx", 0o600));
      return name;
    },
    remove(names: (string | null)[]) { for (const n of names) if (n) { try { fs.unlinkSync(file(n)); } catch { /* already gone */ } } },
  };
}

/** Sends one photo or video (or its thumbnail) with its real type, locked down; byte ranges for seeking. */
export function sendPhoto(res: Response, store: ReturnType<typeof fileStore>, p: PhotoRow, size: "thumb" | "full", download = false, original = false) {
  const thumb = size === "thumb" && p.thumb_name;
  // the cropped/rotated copy is what's shown; the untouched original on request
  const edited = !thumb && !original && p.edited_name;
  const name = thumb ? p.thumb_name! : edited ? p.edited_name! : p.stored_name;
  const type = thumb || edited ? "image/jpeg" : p.mime;
  const ext: Record<string, string> = { "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
  res.setHeader("Content-Type", type);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Cache-Control", "private, max-age=86400");
  if (download) res.setHeader("Content-Disposition", `attachment; filename="${p.kind === "video" ? "video" : "photo"}.${edited ? "jpg" : ext[p.mime] ?? "jpg"}"`);
  res.sendFile(store.file(name), { acceptRanges: true, lastModified: false, etag: false, cacheControl: false, dotfiles: "deny" }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
}

/** The year the photo was taken (or uploaded). */
const yearOf = (p: Pick<PhotoRow, "taken_at" | "uploaded_at">) => String(new Date(p.taken_at ?? p.uploaded_at).getUTCFullYear());

/** Files no photo or video points at (an upload cut off by a restart), older than a day, are removed. */
export function removeOrphans(db: DB, dataDir: string, now = Date.now()): number {
  const dir = path.join(dataDir, "photos");
  let names: string[];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  // an edited version is in use too (before 1.9.0 it was missed here and removed a day after it was saved)
  const used = new Set((db.prepare("SELECT stored_name, thumb_name, edited_name FROM photos").all() as { stored_name: string; thumb_name: string | null; edited_name: string | null }[]).flatMap((x) => [x.stored_name, x.thumb_name, x.edited_name]));
  let n = 0;
  for (const name of names) {
    if (!/^[0-9a-f]{32}\.bin$/.test(name) || used.has(name)) continue;
    try { if (fs.statSync(path.join(dir, name)).mtimeMs < now - 86400e3) { fs.unlinkSync(path.join(dir, name)); n++; } } catch { /* gone */ }
  }
  return n;
}

/** Deletes for good what has been in the trash longer than TRASH_DAYS (files too). */
export function emptyOldTrash(db: DB, dataDir: string, now = Date.now()): number {
  const old = db.prepare("SELECT id, stored_name, thumb_name, edited_name FROM photos WHERE trashed_at IS NOT NULL AND trashed_at < ?").all(now - TRASH_DAYS * 86400e3) as { id: string; stored_name: string; thumb_name: string | null; edited_name: string | null }[];
  if (!old.length) return 0;
  tx(db, () => { for (const p of old) db.prepare("DELETE FROM photos WHERE id = ?").run(p.id); });
  fileStore(dataDir).remove(old.flatMap((p) => [p.stored_name, p.thumb_name, p.edited_name]));
  return old.length;
}

/** Photos shared with you directly or through a shared folder, newest first (never your own). */
function sharedWithMe(db: DB, userId: string): PhotoRow[] {
  const folders = [...sharedFolderIds(db, userId)];
  const direct = db.prepare("SELECT p.* FROM photos p JOIN photo_access a ON a.photo_id = p.id WHERE a.user_id = ? AND p.owner_id <> ? AND p.trashed_at IS NULL").all(userId, userId) as unknown as PhotoRow[];
  const viaFolders = folders.length ? db.prepare(`SELECT * FROM photos WHERE owner_id <> ? AND ${inFolders(folders.length)}`).all(userId, ...folders) as unknown as PhotoRow[] : [];
  const all = new Map([...direct, ...viaFolders].map((p) => [p.id, p]));
  return [...all.values()].sort((a, b) => (b.taken_at ?? b.uploaded_at) - (a.taken_at ?? a.uploaded_at));
}

export function photosRouter(getDb: () => DB, dataDir: string, maxVideoBytes = MAX_VIDEO_BYTES): Router {
  const r = Router();
  const store = fileStore(dataDir);
  setTimeout(() => { try { removeOrphans(getDb(), dataDir); } catch { /* next start */ } }, 30_000).unref();
  const clearTrash = () => { try { emptyOldTrash(getDb(), dataDir); } catch { /* next hour */ } };
  setTimeout(clearTrash, 60_000).unref();
  setInterval(clearTrash, 60 * 60_000).unref();
  const uploadLimit = rateLimit("photo-upload", 2000, 60 * 60_000);
  const me = (res: Response) => String(res.locals.userId);
  /** The photo when you may see it (yours, or shared with you); otherwise 404. */
  const visible = (db: DB, id: string, userId: string) => {
    const p = db.prepare("SELECT * FROM photos WHERE id = ?").get(id) as PhotoRow | undefined;
    if (!p || !canSee(db, p, userId)) throw notFound();
    return p;
  };
  /** Only yours: anything else is 404 (and logged when it exists but isn't yours). */
  const owned = (req: Request, res: Response, db: DB, id: string) => {
    const p = db.prepare("SELECT * FROM photos WHERE id = ?").get(id) as PhotoRow | undefined;
    if (!p) throw notFound();
    if (p.owner_id !== me(res)) { logSecurityEvent(db, "permission_denied", ctx(req, res), { what: "photo", photoId: id }); throw notFound(); }
    return p;
  };
  /** `folderIds`: the folders it's in, only for your own (someone else's folders stay theirs). */
  const favouritesOf = (db: DB, userId: string) => new Set((db.prepare("SELECT photo_id FROM photo_favourites WHERE user_id = ?").all(userId) as { photo_id: string }[]).map((r) => r.photo_id));
  const view = (db: DB, p: PhotoRow, userId: string, ownerName: (id: string) => string, folderIds?: string[], favs?: Set<string>) => ({
    favourite: (favs ?? favouritesOf(db, userId)).has(p.id), archived: p.owner_id === userId && !!p.archived_at, trashedAt: p.owner_id === userId ? p.trashed_at : null,
    id: p.id, mine: p.owner_id === userId, owner: ownerName(p.owner_id), takenAt: p.taken_at, uploadedAt: p.uploaded_at, width: p.width, height: p.height,
    caption: p.caption, name: p.original_name, year: yearOf(p), folderIds: p.owner_id === userId ? folderIds ?? ownFoldersOf(db, p.id, userId) : [], hasThumb: !!p.thumb_name, kind: p.kind === "video" ? "video" : "photo", duration: p.duration, edited: !!p.edited_name, rev: (p.edited_name ?? p.stored_name).slice(0, 8) + (p.thumb_name ?? "").slice(0, 8), edit: p.owner_id === userId && p.edit_json ? JSON.parse(p.edit_json) : null,
  });

  /** What the browser tells about the file (date taken, size, name, folder), checked and capped. */
  const meta = (get: (k: string) => string | undefined) => {
    const takenRaw = Number(get("x-taken-at"));
    const taken = Number.isFinite(takenRaw) && takenRaw > Date.UTC(1900, 0, 1) && takenRaw < Date.now() + 86400e3 ? Math.round(takenRaw) : null;
    const dim = (h: string) => { const n = Number(get(h)); return Number.isInteger(n) && n > 0 && n < 100_000 ? n : null; };
    const durRaw = Number(get("x-duration"));
    let name = "";
    try { name = decodeURIComponent(get("x-file-name") ?? "").replace(/[<>\u0000-\u001f]/g, "").slice(0, 200); } catch { /* keep empty */ }
    const folder = String(get("x-folder") ?? "");
    return { taken, width: dim("x-width"), height: dim("x-height"), duration: Number.isFinite(durRaw) && durRaw > 0 && durRaw < 86400 ? Math.round(durRaw * 10) / 10 : null, name, folder };
  };
  /** True when the upload went into someone else's folder (shared with "can add"): logged as such. */
  const sharedFolder = (db: DB, res: Response, folder: string) => !!folder && !db.prepare("SELECT 1 FROM folders WHERE id = ? AND owner_id = ?").get(folder, me(res)) && canAddTo(db, me(res), folder);
  const room = (db: DB) => { if ((db.prepare("SELECT COUNT(*) AS n FROM photos").get() as { n: number }).n >= MAX_PHOTOS) throw new HttpError(409, "too_many", "That's the most photos and videos this app keeps."); };
  const insert = (db: DB, res: Response, stored: string, mime: string, size: number, kind: "photo" | "video", m: ReturnType<typeof meta>) => {
    const id = newId(), now = Date.now();
    try {
      tx(db, () => {
        // a folder of yours, or one shared with you with "can add" on; anything else (or none) leaves it outside folders
        const folder = m.folder && canAddTo(db, me(res), m.folder) ? m.folder : null;
        db.prepare("INSERT INTO photos (id, owner_id, stored_name, mime, size, width, height, taken_at, uploaded_at, original_name, kind, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(id, me(res), stored, mime, size, m.width, m.height, m.taken, now, m.name, kind, kind === "video" ? m.duration : null);
        if (folder) db.prepare("INSERT INTO photo_folders (photo_id, folder_id, added_at) VALUES (?, ?, ?)").run(id, folder, now);
      });
    } catch (e) { store.remove([stored]); throw e; }
    return id;
  };

  r.post("/photos", uploadLimit, (req, res) => {
    const db = getDb();
    room(db);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(415, "unsupported_type", "Send the photo as JPEG, PNG or WebP.");
    const buf = req.body as Buffer;
    const mime = imageType(buf);
    if (!mime) { logSecurityEvent(db, "photo_rejected", ctx(req, res)); throw new HttpError(415, "unsupported_type", "Only JPEG, PNG and WebP photos can be added."); }
    const stored = store.save(buf);
    const m = meta((k) => req.header(k));
    const id = insert(db, res, stored, mime, buf.length, "photo", m);
    logSecurityEvent(db, "photo_added", ctx(req, res), { photoId: id, bytes: buf.length, ...(sharedFolder(db, res, m.folder) ? { sharedFolder: m.folder } : {}) });
    res.status(201).json({ id });
  });
  // ---- videos: sent in pieces of at most 32 MB (Cloudflare tunnels refuse requests over 100 MB)
  const uploads = new Map<string, { owner: string; name: string; size: number; received: number; touched: number }>();
  const sweep = () => { const old = Date.now() - 60 * 60_000; for (const [k, u] of uploads) if (u.touched < old) { store.remove([u.name]); uploads.delete(k); } };
  const upload = (res: Response, id: string) => { const u = uploads.get(id); if (!u || u.owner !== me(res)) throw notFound(); return u; };
  r.post("/videos", uploadLimit, (req, res) => {
    const db = getDb();
    room(db);
    sweep();
    const { size } = parseBody(z.object({ size: z.number().int().min(12) }).strict(), req.body);
    if (size > maxVideoBytes) throw new HttpError(413, "too_large", "Videos can be 2 GB at most.");
    if ([...uploads.values()].filter((u) => u.owner === me(res)).length >= 3) throw new HttpError(429, "too_many_uploads", "Three videos are uploading already. Wait for one to finish.");
    const id = newId();
    uploads.set(id, { owner: me(res), name: store.create(), size, received: 0, touched: Date.now() });
    res.status(201).json({ id, chunk: 32 * 1024 * 1024 });
  });
  /** One piece, at the offset where the last one ended. */
  r.put("/videos/:id", uploadLimit, (req, res) => {
    const u = upload(res, idParam(req, "id"));
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, "bad_request", "Send the next piece of the video.");
    const offset = Number(req.query.offset);
    if (offset !== u.received) throw new HttpError(409, "wrong_offset", "Pieces must arrive in order.");
    if (u.received + req.body.length > u.size) throw new HttpError(413, "too_large", "That's more than the video's size.");
    try { fs.appendFileSync(store.file(u.name), req.body); } catch { throw new HttpError(507, "disk_full", "The video couldn't be saved. Is the disk full?"); }
    u.received += req.body.length; u.touched = Date.now();
    res.json({ received: u.received });
  });
  /** All pieces are in: check what it is, and add it. */
  r.post("/videos/:id/finish", (req, res) => {
    const db = getDb();
    const id = idParam(req, "id");
    const u = upload(res, id);
    if (u.received !== u.size) throw new HttpError(409, "incomplete", "The video isn't complete yet.");
    const b = parseBody(z.record(z.string().max(20), z.string().max(2000)), req.body);
    uploads.delete(id);
    const fd = fs.openSync(store.file(u.name), "r");
    const head = Buffer.alloc(64);
    try { fs.readSync(fd, head, 0, 64, 0); } finally { fs.closeSync(fd); }
    const mime = videoType(head);
    if (!mime) { store.remove([u.name]); logSecurityEvent(db, "photo_rejected", ctx(req, res), { what: "video" }); throw new HttpError(415, "unsupported_type", "Only MP4, MOV and WebM videos can be added."); }
    const m = meta((k) => b[k]);
    const photoId = insert(db, res, u.name, mime, u.size, "video", m);
    logSecurityEvent(db, "photo_added", ctx(req, res), { photoId, bytes: u.size, kind: "video", ...(sharedFolder(db, res, m.folder) ? { sharedFolder: m.folder } : {}) });
    res.status(201).json({ id: photoId });
  });
  r.delete("/videos/:id", (req, res) => {
    const id = idParam(req, "id");
    const u = upload(res, id);
    uploads.delete(id); store.remove([u.name]);
    res.json({ ok: true });
  });

  /** The browser makes the thumbnail (it can read every format it shows); only the owner can set it. */
  /**
   * Crop and rotate: the browser sends the edited picture (JPEG) with what was done; it's shown from then on,
   * the original stays untouched and comes back with DELETE. Owner only.
   */
  const editSchema = z.object({ rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
    crop: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.01).max(1), h: z.number().min(0.01).max(1) }).nullable(),
    origW: z.number().int().min(1).max(100_000).optional(), origH: z.number().int().min(1).max(100_000).optional() }).strict();
  r.post("/photos/:id/edited", uploadLimit, (req, res) => {
    const db = getDb();
    const p = owned(req, res, db, idParam(req, "id"));
    if (p.kind === "video") throw new HttpError(400, "bad_request", "Videos can't be cropped or rotated here.");
    if (!Buffer.isBuffer(req.body) || imageType(req.body) !== "image/jpeg") throw new HttpError(415, "unsupported_type", "Send the edited photo as JPEG.");
    let raw: unknown;
    try { raw = JSON.parse(decodeURIComponent(req.header("x-edit") ?? "")); } catch { throw new HttpError(400, "bad_request", "Say how the photo was edited."); }
    const edit = parseBody(editSchema, raw);
    if (edit.crop && (edit.crop.x + edit.crop.w > 1.0001 || edit.crop.y + edit.crop.h > 1.0001)) throw new HttpError(400, "bad_request", "The crop goes outside the photo.");
    const dim = (h: string) => { const n = Number(req.header(h)); return Number.isInteger(n) && n > 0 && n < 100_000 ? n : null; };
    const stored = store.save(req.body);
    db.prepare("UPDATE photos SET edited_name = ?, edit_json = ?, width = COALESCE(?, width), height = COALESCE(?, height) WHERE id = ?").run(stored, JSON.stringify(edit), dim("x-width"), dim("x-height"), p.id);
    store.remove([p.edited_name]);
    res.json({ ok: true });
  });
  r.delete("/photos/:id/edited", (req, res) => {
    const db = getDb();
    const p = owned(req, res, db, idParam(req, "id"));
    const dims = p.edit_json ? (JSON.parse(p.edit_json) as { origW?: number; origH?: number }) : {};
    db.prepare("UPDATE photos SET edited_name = NULL, edit_json = '', width = COALESCE(?, width), height = COALESCE(?, height) WHERE id = ?").run(dims.origW ?? null, dims.origH ?? null, p.id);
    store.remove([p.edited_name]);
    res.json({ ok: true });
  });
  r.post("/photos/:id/thumb", uploadLimit, (req, res) => {
    const db = getDb();
    const p = owned(req, res, db, idParam(req, "id"));
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(415, "unsupported_type", "Send the thumbnail as JPEG.");
    const buf = req.body as Buffer;
    if (imageType(buf) !== "image/jpeg") throw new HttpError(415, "unsupported_type", "The thumbnail must be a JPEG.");
    const stored = store.save(buf);
    db.prepare("UPDATE photos SET thumb_name = ? WHERE id = ?").run(stored, p.id);
    store.remove([p.thumb_name]);
    res.json({ ok: true });
  });

  /**
   * Yours ("mine") or shared with you ("shared"), newest first, paged. Of yours: one folder ("folder=<id>"),
   * those in no folder ("folder=none"), or all (the timeline: not what you archived); and one year ("year=2024").
   * Or a list: "list=favourites" (yours and shared ones you marked), "list=archive", "list=trash" (yours, last
   * deleted first). "q=" keeps those whose name, caption, tags or folder contain it. Also the years there are.
   */
  r.get("/photos", (req, res) => {
    const db = getDb();
    const userId = me(res);
    const scope = req.query.scope === "shared" ? "shared" : "mine";
    const list = ["favourites", "archive", "trash"].includes(String(req.query.list)) ? String(req.query.list) : "";
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 200)), offset = Math.max(0, Number(req.query.offset) || 0);
    const favs = favouritesOf(db, userId);
    let rows = (list === "trash" ? db.prepare("SELECT * FROM photos WHERE owner_id = ? AND trashed_at IS NOT NULL ORDER BY trashed_at DESC").all(userId)
      : list === "favourites" ? (db.prepare("SELECT p.* FROM photo_favourites v JOIN photos p ON p.id = v.photo_id WHERE v.user_id = ? AND p.trashed_at IS NULL ORDER BY COALESCE(p.taken_at, p.uploaded_at) DESC").all(userId) as unknown as PhotoRow[]).filter((p) => canSee(db, p, userId))
      : list === "archive" ? db.prepare("SELECT * FROM photos WHERE owner_id = ? AND archived_at IS NOT NULL AND trashed_at IS NULL ORDER BY COALESCE(taken_at, uploaded_at) DESC").all(userId)
      : scope === "mine" ? db.prepare("SELECT * FROM photos WHERE owner_id = ? AND trashed_at IS NULL ORDER BY COALESCE(taken_at, uploaded_at) DESC").all(userId)
      : sharedWithMe(db, userId)) as unknown as PhotoRow[];
    const folder = list ? "" : String(req.query.folder ?? "");
    const mineIn = scope === "mine" ? folderMap(db, userId) : new Map<string, string[]>();
    const newestFirst = (l: PhotoRow[]) => l.sort((a, b) => (b.taken_at ?? b.uploaded_at) - (a.taken_at ?? a.uploaded_at));
    // a folder shared with you: everything in it and below it, also what you (or others) added to it
    if (scope === "shared" && folder) {
      if (!sharedFolderIds(db, userId).has(folder)) throw notFound();
      const inside = subtree(db, folder);
      rows = newestFirst(db.prepare(`SELECT * FROM photos WHERE ${inFolders(inside.length)}`).all(...inside) as unknown as PhotoRow[]);
    }
    if (scope === "mine" && !list && !folder) rows = rows.filter((p) => !p.archived_at);
    if (scope === "mine" && folder === "none") rows = rows.filter((p) => !mineIn.has(p.id));
    else if (scope === "mine" && folder) {
      if (!db.prepare("SELECT 1 FROM folders WHERE id = ? AND owner_id = ?").get(folder, userId)) throw notFound();
      // yours, and what people you let add to it put there
      rows = newestFirst(db.prepare(`SELECT * FROM photos WHERE ${inFolders(1)}`).all(folder) as unknown as PhotoRow[]);
    }
    const q = String(req.query.q ?? "").trim().toLocaleLowerCase().slice(0, 100);
    if (q) {
      const tags = new Map<string, string>();
      for (const t of db.prepare("SELECT photo_id, tag FROM photo_tags").all() as { photo_id: string; tag: string }[]) tags.set(t.photo_id, `${tags.get(t.photo_id) ?? ""} ${t.tag}`);
      const folderNames = new Map((db.prepare("SELECT id, name FROM folders WHERE owner_id = ?").all(userId) as { id: string; name: string }[]).map((f) => [f.id, f.name]));
      rows = rows.filter((p) => [p.original_name, p.caption, tags.get(p.id) ?? "", ...(mineIn.get(p.id) ?? []).map((f) => folderNames.get(f) ?? "")].join(" ").toLocaleLowerCase().includes(q));
    }
    const years = new Map<string, number>();
    for (const p of rows) years.set(yearOf(p), (years.get(yearOf(p)) ?? 0) + 1);
    const year = String(req.query.year ?? "");
    if (/^\d{4}$/.test(year)) rows = rows.filter((p) => yearOf(p) === year);
    const names = new Map((db.prepare("SELECT id, username FROM users").all() as { id: string; username: string }[]).map((u) => [u.id, u.username]));
    res.json({
      total: rows.length,
      photos: rows.slice(offset, offset + limit).map((p) => view(db, p, userId, (id) => names.get(id) ?? "", mineIn.get(p.id) ?? [], favs)),
      years: [...years.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([y, count]) => ({ year: y, count })),
    });
  });
  /**
   * "On this day": your photos and videos (not archived) taken on this day and month in earlier years, grouped by
   * how many years ago. `day=MM-DD` is the viewer's today (their time zone); `year` their current year.
   */
  r.get("/photos/memories", (req, res) => {
    const db = getDb();
    const userId = me(res);
    // checked by value, not by a pattern: "MM-DD" with a real month and day, and a four-digit year
    const raw = String(req.query.day ?? "").slice(0, 5), [mm, dd] = [Number(raw.slice(0, 2)), Number(raw.slice(3, 5))];
    const day = raw.length === 5 && raw[2] === "-" && Number.isInteger(mm) && Number.isInteger(dd) && mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31
      ? `${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}` : new Date().toISOString().slice(5, 10);
    const y = Number(req.query.year);
    const thisYear = Number.isInteger(y) && y >= 1900 && y <= 9999 ? y : new Date().getUTCFullYear();
    const rows = db.prepare("SELECT * FROM photos WHERE owner_id = ? AND trashed_at IS NULL AND archived_at IS NULL AND taken_at IS NOT NULL AND strftime('%m-%d', taken_at / 1000, 'unixepoch') = ? ORDER BY taken_at")
      .all(userId, day) as unknown as PhotoRow[];
    const favs = favouritesOf(db, userId), mineIn = folderMap(db, userId);
    const names = new Map((db.prepare("SELECT id, username FROM users").all() as { id: string; username: string }[]).map((u) => [u.id, u.username]));
    const groups = new Map<number, PhotoRow[]>();
    for (const p of rows) { const ago = thisYear - new Date(p.taken_at!).getUTCFullYear(); if (ago > 0 && ago <= 100) groups.set(ago, [...(groups.get(ago) ?? []), p]); }
    res.json({ memories: [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([yearsAgo, ps]) => ({ yearsAgo, photos: ps.slice(0, 200).map((p) => view(db, p, userId, (id) => names.get(id) ?? "", mineIn.get(p.id) ?? [], favs)) })) });
  });
  r.get("/photos/:id", (req, res) => {
    const db = getDb();
    const p = visible(db, idParam(req, "id"), me(res));
    const names = new Map((db.prepare("SELECT id, username FROM users").all() as { id: string; username: string }[]).map((u) => [u.id, u.username]));
    const sharedWith = p.owner_id === me(res) ? (db.prepare("SELECT u.id, u.username FROM photo_access a JOIN users u ON u.id = a.user_id WHERE a.photo_id = ?").all(p.id) as { id: string; username: string }[]) : [];
    res.json({ photo: view(db, p, me(res), (id) => names.get(id) ?? ""), sharedWith });
  });
  /** File and camera details (EXIF) of one photo or video you may see. */
  r.get("/photos/:id/details", (req, res) => {
    const db = getDb();
    const p = visible(db, idParam(req, "id"), me(res));
    let exif = null;
    if (p.mime === "image/jpeg") {
      const fd = fs.openSync(store.file(p.stored_name), "r");
      try { const head = Buffer.alloc(Math.min(p.size, 256 * 1024)); fs.readSync(fd, head, 0, head.length, 0); exif = readExif(head); } finally { fs.closeSync(fd); }
    }
    res.json({ size: p.size, mime: p.mime, name: p.original_name, width: p.width, height: p.height, duration: p.duration, takenAt: p.taken_at, uploadedAt: p.uploaded_at, exif });
  });
  r.get("/photos/:id/file", (req, res) => {
    const db = getDb();
    const p = visible(db, idParam(req, "id"), me(res));
    sendPhoto(res, store, p, req.query.size === "thumb" ? "thumb" : "full", req.query.download === "1", req.query.original === "1");
  });
  r.patch("/photos/:id", (req, res) => {
    const db = getDb();
    const p = owned(req, res, db, idParam(req, "id"));
    const b = parseBody(z.object({ caption: z.string().trim().max(500).regex(/^[^<>\u0000-\u0008\u000b-\u001f]*$/, "Use plain text.").optional(),
      takenAt: z.number().int().min(Date.UTC(1900, 0, 1)).max(Date.now() + 86400e3).nullable().optional() }).strict(), req.body);
    db.prepare("UPDATE photos SET caption = ?, taken_at = ? WHERE id = ?").run(b.caption ?? p.caption, b.takenAt !== undefined ? b.takenAt : p.taken_at, p.id);
    res.json({ ok: true });
  });
  /** Move many of your photos and videos into one of your folders, out of all others (or out of every folder: null). */
  r.post("/photos/move", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: idsSchema, folderId: z.string().max(64).nullable() }).strict(), req.body);
    if (b.folderId && !db.prepare("SELECT 1 FROM folders WHERE id = ? AND owner_id = ?").get(b.folderId, me(res))) throw notFound();
    const photos = b.ids.map((id) => owned(req, res, db, id));
    const now = Date.now();
    tx(db, () => {
      for (const p of photos) {
        db.prepare("DELETE FROM photo_folders WHERE photo_id = ? AND folder_id IS NOT ?").run(p.id, b.folderId);
        if (b.folderId) db.prepare("INSERT OR IGNORE INTO photo_folders (photo_id, folder_id, added_at) VALUES (?, ?, ?)").run(p.id, b.folderId, now);
      }
    });
    res.json({ ok: true, moved: photos.length });
  });
  /**
   * Add many of your photos and videos to one of your folders (they stay in their other folders), or take them out
   * of it. Taking out also works for what someone else added to your folder (it stays theirs, outside it).
   */
  r.post("/photos/folders", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: idsSchema, folderId: z.string().max(64), add: z.boolean() }).strict(), req.body);
    if (!db.prepare("SELECT 1 FROM folders WHERE id = ? AND owner_id = ?").get(b.folderId, me(res))) throw notFound();
    const inThisFolder = (id: string) => !b.add && !!db.prepare("SELECT 1 FROM photo_folders WHERE photo_id = ? AND folder_id = ?").get(id, b.folderId);
    const photos = b.ids.map((id) => (inThisFolder(id) ? { id } : owned(req, res, db, id)));
    const now = Date.now();
    tx(db, () => {
      for (const p of photos) {
        if (b.add) db.prepare("INSERT OR IGNORE INTO photo_folders (photo_id, folder_id, added_at) VALUES (?, ?, ?)").run(p.id, b.folderId, now);
        else db.prepare("DELETE FROM photo_folders WHERE photo_id = ? AND folder_id = ?").run(p.id, b.folderId);
      }
    });
    res.json({ ok: true, changed: photos.length });
  });
  /** Mark or unmark favourites: yours, or anything shared with you (each person has their own). */
  r.post("/photos/favourite", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: idsSchema, on: z.boolean() }).strict(), req.body);
    const photos = b.ids.map((id) => visible(db, id, me(res)));
    tx(db, () => {
      for (const p of photos) {
        if (b.on) db.prepare("INSERT OR IGNORE INTO photo_favourites (user_id, photo_id, added_at) VALUES (?, ?, ?)").run(me(res), p.id, Date.now());
        else db.prepare("DELETE FROM photo_favourites WHERE user_id = ? AND photo_id = ?").run(me(res), p.id);
      }
    });
    res.json({ ok: true });
  });
  /** Archive yours (off the timeline; still in folders, shares and links) or bring them back. */
  r.post("/photos/archive", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: idsSchema, on: z.boolean() }).strict(), req.body);
    const photos = b.ids.map((id) => owned(req, res, db, id));
    tx(db, () => { for (const p of photos) db.prepare("UPDATE photos SET archived_at = ? WHERE id = ?").run(b.on ? p.archived_at ?? Date.now() : null, p.id); });
    res.json({ ok: true });
  });
  /**
   * Delete yours: into the trash (hidden from everyone else, deleted for good after TRASH_DAYS), or, with
   * `forever`, for good now (only what is already in the trash).
   */
  r.post("/photos/delete", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: idsSchema, forever: z.boolean().optional() }).strict(), req.body);
    const photos = b.ids.map((id) => owned(req, res, db, id));
    if (b.forever) {
      if (photos.some((p) => !p.trashed_at)) throw new HttpError(400, "bad_request", "Move it to the trash first.");
      tx(db, () => { for (const p of photos) db.prepare("DELETE FROM photos WHERE id = ?").run(p.id); });
      store.remove(photos.flatMap((p) => [p.stored_name, p.thumb_name, p.edited_name]));
    } else tx(db, () => { for (const p of photos) db.prepare("UPDATE photos SET trashed_at = ? WHERE id = ?").run(p.trashed_at ?? Date.now(), p.id); });
    logSecurityEvent(db, "delete", ctx(req, res), { what: "photos", count: photos.length, forever: !!b.forever });
    res.json({ ok: true, deleted: photos.length });
  });
  r.post("/photos/restore", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: idsSchema }).strict(), req.body);
    const photos = b.ids.map((id) => owned(req, res, db, id));
    tx(db, () => { for (const p of photos) db.prepare("UPDATE photos SET trashed_at = NULL WHERE id = ?").run(p.id); });
    res.json({ ok: true, restored: photos.length });
  });
  /** Everything in your trash, deleted for good now. */
  r.post("/photos/empty-trash", (req, res) => {
    const db = getDb();
    const photos = db.prepare("SELECT * FROM photos WHERE owner_id = ? AND trashed_at IS NOT NULL").all(me(res)) as unknown as PhotoRow[];
    tx(db, () => { for (const p of photos) db.prepare("DELETE FROM photos WHERE id = ?").run(p.id); });
    store.remove(photos.flatMap((p) => [p.stored_name, p.thumb_name, p.edited_name]));
    logSecurityEvent(db, "delete", ctx(req, res), { what: "trash", count: photos.length, forever: true });
    res.json({ ok: true, deleted: photos.length });
  });

  // ---- sharing with people on this app
  /** Everyone you can share with: the other accounts here (name only). */
  r.get("/people", (_req, res) => {
    res.json({ people: (getDb().prepare("SELECT id, username FROM users WHERE id <> ? AND status = 'active' ORDER BY username").all(me(res)) as { id: string; username: string }[]).map((u) => ({ id: u.id, name: u.username })) });
  });
  r.post("/photos/share", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: idsSchema, people: z.array(z.string().max(64)).min(1).max(50), share: z.boolean() }).strict(), req.body);
    const photos = b.ids.map((id) => owned(req, res, db, id));
    const people = b.people.map((pid) => { const u = db.prepare("SELECT id FROM users WHERE id = ?").get(pid) as { id: string } | undefined; if (!u || u.id === me(res)) throw notFound(); return u.id; });
    tx(db, () => {
      for (const p of photos) for (const u of people) {
        if (b.share) db.prepare("INSERT OR IGNORE INTO photo_access (photo_id, user_id, shared_at) VALUES (?, ?, ?)").run(p.id, u, Date.now());
        else db.prepare("DELETE FROM photo_access WHERE photo_id = ? AND user_id = ?").run(p.id, u);
      }
    });
    logSecurityEvent(db, "photos_shared", ctx(req, res), { photos: photos.length, people: people.length, share: b.share });
    res.json({ ok: true });
  });

  return r;
}
