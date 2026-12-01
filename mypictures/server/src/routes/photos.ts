/**
 * Photos: upload, list (yours or shared with you), filter by tags and year, tag in bulk, caption, delete,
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

export const TAG_RE = /^[^<>\u0000-\u001f,]{1,40}$/;
const tagSchema = z.string().trim().regex(TAG_RE, "Tags: 1-40 characters, no commas or < >.");
const idsSchema = z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).min(1).max(500);
const MAX_PHOTOS = 200_000;

export interface PhotoRow { id: string; owner_id: string; stored_name: string; thumb_name: string | null; mime: string; size: number; width: number | null; height: number | null; taken_at: number | null; uploaded_at: number; original_name: string; caption: string; kind: string; duration: number | null }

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
export function sendPhoto(res: Response, store: ReturnType<typeof fileStore>, p: PhotoRow, size: "thumb" | "full", download = false) {
  const thumb = size === "thumb" && p.thumb_name;
  const name = thumb ? p.thumb_name! : p.stored_name;
  const type = thumb ? "image/jpeg" : p.mime;
  const ext: Record<string, string> = { "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
  res.setHeader("Content-Type", type);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Cache-Control", "private, max-age=86400");
  if (download) res.setHeader("Content-Disposition", `attachment; filename="${p.kind === "video" ? "video" : "photo"}.${ext[p.mime] ?? "jpg"}"`);
  res.sendFile(store.file(name), { acceptRanges: true, lastModified: false, etag: false, cacheControl: false, dotfiles: "deny" }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
}

const tagsOf = (db: DB, id: string) => (db.prepare("SELECT tag FROM photo_tags WHERE photo_id = ? ORDER BY tag").all(id) as { tag: string }[]).map((t) => t.tag);
/** Automatic tag: the year the photo was taken (or uploaded). */
const yearOf = (p: Pick<PhotoRow, "taken_at" | "uploaded_at">) => String(new Date(p.taken_at ?? p.uploaded_at).getUTCFullYear());

/** Files no photo or video points at (an upload cut off by a restart), older than a day, are removed. */
export function removeOrphans(db: DB, dataDir: string, now = Date.now()): number {
  const dir = path.join(dataDir, "photos");
  let names: string[];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  const used = new Set((db.prepare("SELECT stored_name, thumb_name FROM photos").all() as { stored_name: string; thumb_name: string | null }[]).flatMap((x) => [x.stored_name, x.thumb_name]));
  let n = 0;
  for (const name of names) {
    if (!/^[0-9a-f]{32}\.bin$/.test(name) || used.has(name)) continue;
    try { if (fs.statSync(path.join(dir, name)).mtimeMs < now - 86400e3) { fs.unlinkSync(path.join(dir, name)); n++; } } catch { /* gone */ }
  }
  return n;
}

export function photosRouter(getDb: () => DB, dataDir: string, maxVideoBytes = MAX_VIDEO_BYTES): Router {
  const r = Router();
  const store = fileStore(dataDir);
  setTimeout(() => { try { removeOrphans(getDb(), dataDir); } catch { /* next start */ } }, 30_000).unref();
  const uploadLimit = rateLimit("photo-upload", 2000, 60 * 60_000);
  const me = (res: Response) => String(res.locals.userId);
  /** The photo when you may see it (yours, or shared with you); otherwise 404. */
  const visible = (db: DB, id: string, userId: string) => {
    const p = db.prepare(`SELECT p.* FROM photos p WHERE p.id = ? AND (p.owner_id = ? OR EXISTS (SELECT 1 FROM photo_access a WHERE a.photo_id = p.id AND a.user_id = ?))`).get(id, userId, userId) as PhotoRow | undefined;
    if (!p) throw notFound();
    return p;
  };
  /** Only yours: anything else is 404 (and logged when it exists but isn't yours). */
  const owned = (req: Request, res: Response, db: DB, id: string) => {
    const p = db.prepare("SELECT * FROM photos WHERE id = ?").get(id) as PhotoRow | undefined;
    if (!p) throw notFound();
    if (p.owner_id !== me(res)) { logSecurityEvent(db, "permission_denied", ctx(req, res), { what: "photo", photoId: id }); throw notFound(); }
    return p;
  };
  const view = (db: DB, p: PhotoRow, userId: string, ownerName: (id: string) => string) => ({
    id: p.id, mine: p.owner_id === userId, owner: ownerName(p.owner_id), takenAt: p.taken_at, uploadedAt: p.uploaded_at, width: p.width, height: p.height,
    caption: p.caption, name: p.original_name, tags: tagsOf(db, p.id), year: yearOf(p), hasThumb: !!p.thumb_name, kind: p.kind === "video" ? "video" : "photo", duration: p.duration,
  });

  /** What the browser tells about the file (date taken, size, name, tags), checked and capped. */
  const meta = (get: (k: string) => string | undefined) => {
    const takenRaw = Number(get("x-taken-at"));
    const taken = Number.isFinite(takenRaw) && takenRaw > Date.UTC(1900, 0, 1) && takenRaw < Date.now() + 86400e3 ? Math.round(takenRaw) : null;
    const dim = (h: string) => { const n = Number(get(h)); return Number.isInteger(n) && n > 0 && n < 100_000 ? n : null; };
    const durRaw = Number(get("x-duration"));
    let name = "";
    try { name = decodeURIComponent(get("x-file-name") ?? "").replace(/[<>\u0000-\u001f]/g, "").slice(0, 200); } catch { /* keep empty */ }
    const tags = String(get("x-tags") ?? "").split(",").map((t) => { try { return decodeURIComponent(t).trim(); } catch { return ""; } }).filter((t) => TAG_RE.test(t)).slice(0, 20);
    return { taken, width: dim("x-width"), height: dim("x-height"), duration: Number.isFinite(durRaw) && durRaw > 0 && durRaw < 86400 ? Math.round(durRaw * 10) / 10 : null, name, tags };
  };
  const room = (db: DB) => { if ((db.prepare("SELECT COUNT(*) AS n FROM photos").get() as { n: number }).n >= MAX_PHOTOS) throw new HttpError(409, "too_many", "That's the most photos and videos this app keeps."); };
  const insert = (db: DB, res: Response, stored: string, mime: string, size: number, kind: "photo" | "video", m: ReturnType<typeof meta>) => {
    const id = newId(), now = Date.now();
    try {
      tx(db, () => {
        db.prepare("INSERT INTO photos (id, owner_id, stored_name, mime, size, width, height, taken_at, uploaded_at, original_name, kind, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(id, me(res), stored, mime, size, m.width, m.height, m.taken, now, m.name, kind, kind === "video" ? m.duration : null);
        for (const t of new Set([yearOf({ taken_at: m.taken, uploaded_at: now }), ...m.tags])) db.prepare("INSERT OR IGNORE INTO photo_tags (photo_id, tag) VALUES (?, ?)").run(id, t);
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
    const id = insert(db, res, stored, mime, buf.length, "photo", meta((k) => req.header(k)));
    logSecurityEvent(db, "photo_added", ctx(req, res), { photoId: id, bytes: buf.length });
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
    const photoId = insert(db, res, u.name, mime, u.size, "video", meta((k) => b[k]));
    logSecurityEvent(db, "photo_added", ctx(req, res), { photoId, bytes: u.size, kind: "video" });
    res.status(201).json({ id: photoId });
  });
  r.delete("/videos/:id", (req, res) => {
    const id = idParam(req, "id");
    const u = upload(res, id);
    uploads.delete(id); store.remove([u.name]);
    res.json({ ok: true });
  });

  /** The browser makes the thumbnail (it can read every format it shows); only the owner can set it. */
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

  /** Yours ("mine") or shared with you ("shared"), newest first, filtered by tags (all of them) and paged. */
  r.get("/photos", (req, res) => {
    const db = getDb();
    const userId = me(res);
    const scope = req.query.scope === "shared" ? "shared" : "mine";
    const want = String(req.query.tags ?? "").split(",").map((t) => t.trim()).filter((t) => TAG_RE.test(t)).slice(0, 10);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200)), offset = Math.max(0, Number(req.query.offset) || 0);
    const base = scope === "mine"
      ? db.prepare("SELECT * FROM photos WHERE owner_id = ? ORDER BY COALESCE(taken_at, uploaded_at) DESC").all(userId)
      : db.prepare("SELECT p.* FROM photos p JOIN photo_access a ON a.photo_id = p.id WHERE a.user_id = ? ORDER BY COALESCE(p.taken_at, p.uploaded_at) DESC").all(userId);
    let rows = base as unknown as PhotoRow[];
    const tagMap = new Map<string, string[]>();
    for (const t of db.prepare(scope === "mine" ? "SELECT t.photo_id, t.tag FROM photo_tags t JOIN photos p ON p.id = t.photo_id WHERE p.owner_id = ?"
      : "SELECT t.photo_id, t.tag FROM photo_tags t JOIN photo_access a ON a.photo_id = t.photo_id WHERE a.user_id = ?").all(userId) as { photo_id: string; tag: string }[])
      tagMap.set(t.photo_id, [...(tagMap.get(t.photo_id) ?? []), t.tag]);
    const lower = want.map((w) => w.toLowerCase());
    if (lower.length) rows = rows.filter((p) => { const have = (tagMap.get(p.id) ?? []).map((x) => x.toLowerCase()); return lower.every((w) => have.includes(w)); });
    // the tags of what's shown now, to narrow further
    const counts = new Map<string, number>();
    for (const p of rows) for (const t of tagMap.get(p.id) ?? []) if (!lower.includes(t.toLowerCase())) counts.set(t, (counts.get(t) ?? 0) + 1);
    const names = new Map((db.prepare("SELECT id, username FROM users").all() as { id: string; username: string }[]).map((u) => [u.id, u.username]));
    res.json({
      total: rows.length,
      photos: rows.slice(offset, offset + limit).map((p) => ({ ...view(db, p, userId, (id) => names.get(id) ?? ""), tags: (tagMap.get(p.id) ?? []).sort() })),
      tags: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 60).map(([tag, count]) => ({ tag, count })),
    });
  });
  /** Every tag of yours with how many photos have it. */
  r.get("/tags", (_req, res) => {
    const rows = getDb().prepare("SELECT t.tag, COUNT(*) AS n FROM photo_tags t JOIN photos p ON p.id = t.photo_id WHERE p.owner_id = ? GROUP BY t.tag COLLATE NOCASE ORDER BY n DESC LIMIT 1000").all(me(res)) as { tag: string; n: number }[];
    res.json({ tags: rows.map((x) => ({ tag: x.tag, count: x.n })) });
  });
  r.get("/photos/:id", (req, res) => {
    const db = getDb();
    const p = visible(db, idParam(req, "id"), me(res));
    const names = new Map((db.prepare("SELECT id, username FROM users").all() as { id: string; username: string }[]).map((u) => [u.id, u.username]));
    const sharedWith = p.owner_id === me(res) ? (db.prepare("SELECT u.id, u.username FROM photo_access a JOIN users u ON u.id = a.user_id WHERE a.photo_id = ?").all(p.id) as { id: string; username: string }[]) : [];
    res.json({ photo: view(db, p, me(res), (id) => names.get(id) ?? ""), sharedWith });
  });
  r.get("/photos/:id/file", (req, res) => {
    const db = getDb();
    const p = visible(db, idParam(req, "id"), me(res));
    sendPhoto(res, store, p, req.query.size === "thumb" ? "thumb" : "full", req.query.download === "1");
  });
  r.patch("/photos/:id", (req, res) => {
    const db = getDb();
    const p = owned(req, res, db, idParam(req, "id"));
    const b = parseBody(z.object({ caption: z.string().trim().max(500).regex(/^[^<>\u0000-\u0008\u000b-\u001f]*$/, "Use plain text.").optional(),
      takenAt: z.number().int().min(Date.UTC(1900, 0, 1)).max(Date.now() + 86400e3).nullable().optional() }).strict(), req.body);
    db.prepare("UPDATE photos SET caption = ?, taken_at = ? WHERE id = ?").run(b.caption ?? p.caption, b.takenAt !== undefined ? b.takenAt : p.taken_at, p.id);
    res.json({ ok: true });
  });
  /** Add and remove tags on many of your photos at once. */
  r.post("/photos/tags", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: idsSchema, add: z.array(tagSchema).max(20).default([]), remove: z.array(tagSchema).max(20).default([]) }).strict(), req.body);
    const photos = b.ids.map((id) => owned(req, res, db, id));
    tx(db, () => {
      for (const p of photos) {
        for (const t of b.add) db.prepare("INSERT OR IGNORE INTO photo_tags (photo_id, tag) VALUES (?, ?)").run(p.id, t);
        for (const t of b.remove) db.prepare("DELETE FROM photo_tags WHERE photo_id = ? AND tag = ?").run(p.id, t);
      }
    });
    res.json({ ok: true, changed: photos.length });
  });
  r.post("/photos/delete", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: idsSchema }).strict(), req.body);
    const photos = b.ids.map((id) => owned(req, res, db, id));
    tx(db, () => { for (const p of photos) db.prepare("DELETE FROM photos WHERE id = ?").run(p.id); });
    store.remove(photos.flatMap((p) => [p.stored_name, p.thumb_name]));
    logSecurityEvent(db, "delete", ctx(req, res), { what: "photos", count: photos.length });
    res.json({ ok: true, deleted: photos.length });
  });

  // ---- sharing with people on this app
  /** Everyone you can share with: the other accounts here (name only). */
  r.get("/people", (_req, res) => {
    res.json({ people: (getDb().prepare("SELECT id, username FROM users WHERE id <> ? ORDER BY username").all(me(res)) as { id: string; username: string }[]).map((u) => ({ id: u.id, name: u.username })) });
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
