/**
 * Share links: a set of your photos anyone with the link can see, optionally behind a password, with an
 * expiry, and revocable. The link token (192 bits, CSPRNG) is shown once; only its SHA-256 is stored, so a
 * copy of the database doesn't hand out working links [A07-6].
 *
 * Owner side (signed in): create / list / revoke.
 * Public side (no session, /api/public/links/<token>/...): see the photos. With a password, POST .../unlock
 * first (rate-limited per IP and per link); it returns an access key: an HMAC of the link id and an expiry,
 * so it can't be forged, lasts 12 hours and dies with the link [A08-3].
 */
import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { deriveKey, newId, randomToken, sha256, safeEqual } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { hashPassword, verifyPassword } from "../security/passwords.js";
import { rateLimit, RateLimiter } from "../security/ratelimit.js";
import { idParam, parseBody } from "../validation.js";
import { fileStore, sendPhoto, type PhotoRow } from "./photos.js";
import { inFolders, subtree } from "../access.js";

interface LinkRow { id: string; token_hash: string; owner_id: string; title: string; password_hash: string | null; allow_download: number; expires_at: number | null; created_at: number; revoked_at: number | null; views: number; folder_id: string | null }
const ACCESS_MS = 12 * 60 * 60_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;

/** What a link shows: its chosen photos, or everything in its folder (and below) right now. */
function linkPhotos(db: DB, l: Pick<LinkRow, "id" | "folder_id">): PhotoRow[] {
  if (l.folder_id) {
    const ids = subtree(db, l.folder_id);
    return db.prepare(`SELECT * FROM photos WHERE ${inFolders(ids.length)} ORDER BY COALESCE(taken_at, uploaded_at) DESC LIMIT 5000`).all(...ids) as unknown as PhotoRow[];
  }
  return db.prepare("SELECT p.* FROM share_link_photos s JOIN photos p ON p.id = s.photo_id WHERE s.link_id = ? AND p.trashed_at IS NULL ORDER BY s.position").all(l.id) as unknown as PhotoRow[];
}

export function linksRouter(getDb: () => DB): Router {
  const r = Router();
  const me = (res: Response) => String(res.locals.userId);

  r.post("/links", rateLimit("links-add", 100, 60 * 60_000), async (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      ids: z.array(z.string().max(64)).max(500).default([]),
      folderId: z.string().max(64).optional(),
      title: z.string().trim().max(120).regex(/^[^<>\u0000-\u001f]*$/, "Use plain text.").default(""),
      expiresDays: z.number().int().min(0).max(3650).default(30),
      password: z.string().max(512).optional(),
      allowDownload: z.boolean().default(false),
    }).strict(), req.body);
    // a folder link shows whatever is in the folder (and below) when it's opened
    if (b.folderId) {
      const f = db.prepare("SELECT owner_id FROM folders WHERE id = ?").get(b.folderId) as { owner_id: string } | undefined;
      if (!f || f.owner_id !== me(res)) throw notFound();
    } else if (!b.ids.length) throw new HttpError(400, "bad_request", "Choose photos or a folder to share.");
    const photos = b.folderId ? [] : b.ids.map((id) => {
      const p = db.prepare("SELECT id, owner_id, trashed_at FROM photos WHERE id = ?").get(id) as { id: string; owner_id: string; trashed_at: number | null } | undefined;
      if (!p || p.owner_id !== me(res) || p.trashed_at) throw notFound();
      return p.id;
    });
    const pw = b.password?.trim() ? b.password : null;
    if (pw && [...pw].length < 6) throw new HttpError(400, "bad_request", "Use at least 6 characters for the link password.");
    const passwordHash = pw ? await hashPassword(pw) : null;
    const token = randomToken(24);
    const id = newId(), now = Date.now();
    tx(db, () => {
      db.prepare("INSERT INTO share_links (id, token_hash, owner_id, title, password_hash, allow_download, expires_at, created_at, folder_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, sha256(token), me(res), b.title, passwordHash, b.allowDownload ? 1 : 0, b.expiresDays ? now + b.expiresDays * 86400e3 : null, now, b.folderId ?? null);
      photos.forEach((pid, n) => db.prepare("INSERT OR IGNORE INTO share_link_photos (link_id, photo_id, position) VALUES (?, ?, ?)").run(id, pid, n));
    });
    logSecurityEvent(db, "link_created", ctx(req, res), { linkId: id, photos: photos.length, folder: !!b.folderId, password: !!pw, expiresDays: b.expiresDays });
    res.status(201).json({ id, token });
  });

  r.get("/links", (_req, res) => {
    const db = getDb();
    const rows = db.prepare("SELECT * FROM share_links WHERE owner_id = ? ORDER BY created_at DESC LIMIT 500").all(me(res)) as unknown as LinkRow[];
    res.json({
      links: rows.map((l) => ({
        id: l.id, title: l.title, password: !!l.password_hash, allowDownload: !!l.allow_download, expiresAt: l.expires_at, createdAt: l.created_at,
        revoked: !!l.revoked_at, expired: !!l.expires_at && l.expires_at < Date.now(), views: l.views,
        ...(() => { const ps = linkPhotos(db, l); return { photos: ps.slice(0, 4).map((x) => x.id), count: ps.length }; })(),
        folder: l.folder_id ? (db.prepare("SELECT name FROM folders WHERE id = ?").get(l.folder_id) as { name: string } | undefined)?.name ?? null : null,
      })),
    });
  });

  /** Revokes the link (kept in the list, marked revoked). A second DELETE removes it from the list. */
  r.delete("/links/:id", (req, res) => {
    const db = getDb();
    const l = db.prepare("SELECT * FROM share_links WHERE id = ?").get(idParam(req, "id")) as LinkRow | undefined;
    if (!l) throw notFound();
    if (l.owner_id !== me(res)) { logSecurityEvent(db, "permission_denied", ctx(req, res), { what: "link", linkId: l.id }); throw notFound(); }
    if (l.revoked_at) db.prepare("DELETE FROM share_links WHERE id = ?").run(l.id);
    else db.prepare("UPDATE share_links SET revoked_at = ? WHERE id = ?").run(Date.now(), l.id);
    logSecurityEvent(db, "link_revoked", ctx(req, res), { linkId: l.id, removed: !!l.revoked_at });
    res.json({ ok: true });
  });

  return r;
}

export function publicLinksRouter(getDb: () => DB, dataDir: string, settingsKey: Buffer): Router {
  const r = Router();
  const store = fileStore(dataDir);
  const accessKey = deriveKey(settingsKey, "mypictures-link-access");
  const unlockPerLink = new RateLimiter(10, 15 * 60_000);
  const viewLimit = rateLimit("link-view", 3000, 60 * 60_000);
  const sign = (linkId: string, exp: number) => crypto.createHmac("sha256", accessKey).update(`${linkId}.${exp}`).digest("base64url");

  /** The live link for a token; revoked, expired, unknown and malformed all look the same: 404. */
  const live = (db: DB, token: string) => {
    if (!TOKEN_RE.test(token)) throw notFound();
    const l = db.prepare("SELECT * FROM share_links WHERE token_hash = ?").get(sha256(token)) as LinkRow | undefined;
    if (!l || l.revoked_at || (l.expires_at && l.expires_at < Date.now())) throw notFound();
    return l;
  };
  /** A link with a password needs a valid access key (from /unlock) in the "a" query value. */
  const unlocked = (l: LinkRow, a: unknown) => {
    if (!l.password_hash) return true;
    if (typeof a !== "string" || a.length > 200) return false;
    const [exp, mac] = a.split(".", 2);
    const e = Number(exp);
    return Number.isFinite(e) && e > Date.now() && !!mac && safeEqual(mac, sign(l.id, e));
  };

  r.get("/public/links/:token", viewLimit, (req, res) => {
    const db = getDb();
    const l = live(db, String(req.params.token));
    const owner = (db.prepare("SELECT username FROM users WHERE id = ?").get(l.owner_id) as { username: string } | undefined)?.username ?? "";
    if (!unlocked(l, req.query.a)) { res.json({ title: l.title, owner, locked: true }); return; }
    if (!req.query.a) { db.prepare("UPDATE share_links SET views = views + 1 WHERE id = ?").run(l.id); logSecurityEvent(db, "link_opened", ctx(req, res), { linkId: l.id }); }
    const photos = linkPhotos(db, l);
    res.json({ title: l.title, owner, locked: false, allowDownload: !!l.allow_download, expiresAt: l.expires_at,
      photos: photos.map((p) => ({ id: p.id, width: p.width, height: p.height, takenAt: p.taken_at ?? p.uploaded_at, caption: p.caption, kind: p.kind === "video" ? "video" : "photo", duration: p.duration, hasThumb: !!p.thumb_name })) });
  });

  r.post("/public/links/:token/unlock", rateLimit("link-unlock", 20, 15 * 60_000), async (req: Request, res: Response) => {
    const db = getDb();
    const l = live(db, String(req.params.token));
    const b = parseBody(z.object({ password: z.string().min(1).max(512) }).strict(), req.body);
    if (!l.password_hash) { res.json({ access: "" }); return; }
    if (unlockPerLink.take(l.id) > 0) throw new HttpError(429, "rate_limited", "Too many tries. Please wait a few minutes.");
    if (!(await verifyPassword(b.password, l.password_hash))) {
      logSecurityEvent(db, "link_unlock_failed", ctx(req, res), { linkId: l.id });
      throw new HttpError(401, "wrong_password", "That password isn't right.");
    }
    const exp = Date.now() + ACCESS_MS;
    db.prepare("UPDATE share_links SET views = views + 1 WHERE id = ?").run(l.id);
    logSecurityEvent(db, "link_opened", ctx(req, res), { linkId: l.id });
    res.json({ access: `${exp}.${sign(l.id, exp)}` });
  });

  r.get("/public/links/:token/photos/:photoId", viewLimit, (req, res) => {
    const db = getDb();
    const l = live(db, String(req.params.token));
    if (!unlocked(l, req.query.a)) throw notFound();
    const photoId = idParam(req, "photoId");
    const p = l.folder_id ? linkPhotos(db, l).find((x) => x.id === photoId)
      : db.prepare("SELECT p.* FROM share_link_photos s JOIN photos p ON p.id = s.photo_id WHERE s.link_id = ? AND p.id = ? AND p.trashed_at IS NULL").get(l.id, photoId) as PhotoRow | undefined;
    if (!p) throw notFound();
    const download = req.query.download === "1";
    if (download && !l.allow_download) throw notFound();
    sendPhoto(res, store, p, req.query.size === "thumb" ? "thumb" : "full", download);
  });

  return r;
}
