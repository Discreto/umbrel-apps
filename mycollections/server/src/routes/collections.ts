/**
 * Collections, their items, item photos, the wishlist and statistics. Every route is behind the session and
 * CSRF middleware (app.ts); ids are validated; text is plain, length-capped and stored as data only.
 * Photos: JPEG, PNG or WebP checked by their first bytes, at most 12 MB and 12 per item, stored under
 * DATA_DIR/photos with random names (0600), served only through GET /api/photos/:id with their real type.
 */
import crypto from "node:crypto";
import { describeTiming, recordAiRun } from "../ai/timing.js";
import fs from "node:fs";
import path from "node:path";
import { Router, type Request } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { describePhoto, type AiFetch } from "../ai.js";
import { newId } from "../security/crypto.js";
import { badRequest, ctx, HttpError, notFound } from "../security/http.js";
import { logError, logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { requireRecentAuth } from "../security/auth.js";
import { idParam, parseBody } from "../validation.js";

const plain = (max: number) => z.string().trim().max(max).refine((s) => ![...s].some((c) => (c < " " && c !== "\n") || c === "<" || c === ">"), "Use plain text.");
export const HOW = ["", "bought", "gift", "traded", "found", "made", "other"] as const;
export const CONDITION = ["", "new", "mint", "very good", "good", "fair", "poor"] as const;
const MAX_PHOTOS = 12;
/** The list's order: one fixed query per choice (nothing from the request goes into SQL). */
const SORTS: Record<string, string> = {
  newest: "SELECT * FROM items WHERE collection_id = ? AND wishlist = ? ORDER BY created_at DESC LIMIT 5000",
  oldest: "SELECT * FROM items WHERE collection_id = ? AND wishlist = ? ORDER BY created_at LIMIT 5000",
  name: "SELECT * FROM items WHERE collection_id = ? AND wishlist = ? ORDER BY name COLLATE NOCASE LIMIT 5000",
  acquired: "SELECT * FROM items WHERE collection_id = ? AND wishlist = ? ORDER BY acquired_on DESC, created_at DESC LIMIT 5000",
};
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;

const collectionInput = z.object({ name: plain(80).pipe(z.string().min(1, "Give the collection a name.")), description: plain(500).default("") }).strict();
const itemInput = z.object({
  name: plain(120).pipe(z.string().min(1, "Give the item a name.")),
  description: plain(2000).default(""),
  tags: z.array(plain(40).pipe(z.string().min(1))).max(20).default([]),
  acquiredOn: z.string().regex(/^(\d{4}(-\d{2}(-\d{2})?)?)?$/, "Use a year, a month (2025-08) or a date.").default(""),
  how: z.enum(HOW).default(""),
  priceCents: z.number().int().min(0).max(1_000_000_000).nullable().default(null),
  condition: z.enum(CONDITION).default(""),
  keptAt: plain(120).default(""),
  notes: plain(2000).default(""),
  wishlist: z.boolean().default(false),
}).strict();

interface CollectionRow { id: string; name: string; description: string; position: number; created_at: number; updated_at: number }
interface ItemRow { id: string; collection_id: string; name: string; description: string; tags: string; acquired_on: string; how: string; price_cents: number | null; condition: string; kept_at: string; notes: string; wishlist: number; created_at: number; updated_at: number }
interface PhotoRow { id: string; item_id: string; stored_name: string; mime: string; size: number; position: number; created_at: number }

const tagsOf = (t: string): string[] => { try { const v = JSON.parse(t); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } };
const itemView = (i: ItemRow, photos: string[]) => ({
  id: i.id, collectionId: i.collection_id, name: i.name, description: i.description, tags: tagsOf(i.tags), acquiredOn: i.acquired_on, how: i.how,
  priceCents: i.price_cents, condition: i.condition, keptAt: i.kept_at, notes: i.notes, wishlist: i.wishlist === 1, photos, createdAt: i.created_at, updatedAt: i.updated_at,
});

/** The type from the first bytes; anything else is refused [A05-6]. */
export function imageType(b: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export function collectionsRouter(getDb: () => DB, dataDir: string, settingsKey: Buffer, aiFetch?: AiFetch): Router {
  const r = Router();
  const photoDir = path.join(dataDir, "photos");
  const photoPath = (name: string) => {
    if (!/^[0-9a-f]{32}\.bin$/.test(name)) throw notFound();
    return path.join(photoDir, name);
  };
  const removeFiles = (names: string[]) => { for (const n of names) { try { fs.unlinkSync(photoPath(n)); } catch { /* already gone */ } } };
  const photoLimit = rateLimit("photo-upload", 200, 60 * 60_000);
  const aiLimit = rateLimit("ai-describe", 30, 60 * 60_000);

  const getCollection = (db: DB, id: string) => { const c = db.prepare("SELECT * FROM collections WHERE id = ?").get(id) as CollectionRow | undefined; if (!c) throw notFound(); return c; };
  const getItem = (db: DB, id: string) => { const i = db.prepare("SELECT * FROM items WHERE id = ?").get(id) as ItemRow | undefined; if (!i) throw notFound(); return i; };
  const photosOf = (db: DB, itemId: string) => (db.prepare("SELECT id FROM photos WHERE item_id = ? ORDER BY position, created_at").all(itemId) as { id: string }[]).map((p) => p.id);
  const many = (db: DB, rows: ItemRow[]) => {
    const q = db.prepare("SELECT id FROM photos WHERE item_id = ? ORDER BY position, created_at");
    return rows.map((i) => itemView(i, (q.all(i.id) as { id: string }[]).map((p) => p.id)));
  };

  // ---- collections
  r.get("/collections", (_req, res) => {
    const db = getDb();
    const rows = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM items i WHERE i.collection_id = c.id AND i.wishlist = 0) AS owned,
        (SELECT COUNT(*) FROM items i WHERE i.collection_id = c.id AND i.wishlist = 1) AS wished,
        (SELECT COALESCE(SUM(price_cents), 0) FROM items i WHERE i.collection_id = c.id AND i.wishlist = 0) AS spent
      FROM collections c ORDER BY c.position, c.created_at`).all() as unknown as (CollectionRow & { owned: number; wished: number; spent: number })[];
    const covers = db.prepare(`SELECT p.id FROM photos p JOIN items i ON i.id = p.item_id WHERE i.collection_id = ? AND i.wishlist = 0 AND p.position = 0 ORDER BY i.created_at DESC LIMIT 3`);
    res.json({ collections: rows.map((c) => ({ id: c.id, name: c.name, description: c.description, owned: c.owned, wished: c.wished, spentCents: c.spent, covers: (covers.all(c.id) as { id: string }[]).map((x) => x.id) })) });
  });
  r.post("/collections", (req, res) => {
    const db = getDb();
    const b = parseBody(collectionInput, req.body);
    if ((db.prepare("SELECT COUNT(*) AS n FROM collections").get() as { n: number }).n >= 200) throw new HttpError(409, "too_many", "That's a lot of collections already (200).");
    const id = newId(), now = Date.now();
    const pos = (db.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM collections").get() as { p: number }).p;
    db.prepare("INSERT INTO collections (id, name, description, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, b.name, b.description, pos, now, now);
    logSecurityEvent(db, "collection_added", ctx(req, res), { collectionId: id });
    res.status(201).json({ id });
  });
  r.patch("/collections/:id", (req, res) => {
    const db = getDb();
    const c = getCollection(db, idParam(req, "id"));
    const b = parseBody(collectionInput.partial().strict(), req.body);
    db.prepare("UPDATE collections SET name = ?, description = ?, updated_at = ? WHERE id = ?").run(b.name ?? c.name, b.description ?? c.description, Date.now(), c.id);
    res.json({ ok: true });
  });
  /** Deleting a collection deletes its items and photos: confirm with your password. */
  r.delete("/collections/:id", requireRecentAuth, (req, res) => {
    const db = getDb();
    const c = getCollection(db, idParam(req, "id"));
    const names = (db.prepare("SELECT p.stored_name FROM photos p JOIN items i ON i.id = p.item_id WHERE i.collection_id = ?").all(c.id) as { stored_name: string }[]).map((x) => x.stored_name);
    db.prepare("DELETE FROM collections WHERE id = ?").run(c.id);
    removeFiles(names);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "collection", collectionId: c.id, photos: names.length });
    res.json({ ok: true });
  });
  r.put("/collections-order", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: z.array(z.string().max(64)).max(200) }).strict(), req.body);
    tx(db, () => b.ids.forEach((id, i) => db.prepare("UPDATE collections SET position = ? WHERE id = ?").run(i, id)));
    res.json({ ok: true });
  });

  // ---- items
  r.get("/collections/:id/items", (req, res) => {
    const db = getDb();
    const c = getCollection(db, idParam(req, "id"));
    const wish = req.query.wishlist === "1" ? 1 : 0;
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase().slice(0, 80) : "";
    const tag = typeof req.query.tag === "string" ? req.query.tag.slice(0, 40) : "";
    const sql = SORTS[String(req.query.sort)] ?? SORTS.newest!;
    let rows = db.prepare(sql).all(c.id, wish) as unknown as ItemRow[];
    if (q) rows = rows.filter((i) => `${i.name} ${i.description} ${i.notes} ${i.tags}`.toLowerCase().includes(q));
    if (tag) rows = rows.filter((i) => tagsOf(i.tags).includes(tag));
    const tags = new Map<string, number>();
    for (const i of db.prepare("SELECT tags FROM items WHERE collection_id = ?").all(c.id) as { tags: string }[]) for (const t of tagsOf(i.tags)) tags.set(t, (tags.get(t) ?? 0) + 1);
    res.json({ collection: { id: c.id, name: c.name, description: c.description }, items: many(db, rows), tags: [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([t, n]) => ({ tag: t, count: n })) });
  });
  r.post("/collections/:id/items", (req, res) => {
    const db = getDb();
    const c = getCollection(db, idParam(req, "id"));
    const b = parseBody(itemInput, req.body);
    if ((db.prepare("SELECT COUNT(*) AS n FROM items").get() as { n: number }).n >= 50_000) throw new HttpError(409, "too_many", "That's the most items this app keeps (50,000).");
    const id = newId(), now = Date.now();
    db.prepare(`INSERT INTO items (id, collection_id, name, description, tags, acquired_on, how, price_cents, condition, kept_at, notes, wishlist, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, c.id, b.name, b.description, JSON.stringify([...new Set(b.tags)]), b.acquiredOn, b.how, b.priceCents, b.condition, b.keptAt, b.notes, b.wishlist ? 1 : 0, now, now);
    logSecurityEvent(db, "item_added", ctx(req, res), { itemId: id });
    res.status(201).json({ item: itemView(getItem(db, id), []) });
  });
  r.get("/items/:id", (req, res) => {
    const db = getDb();
    const i = getItem(db, idParam(req, "id"));
    res.json({ item: itemView(i, photosOf(db, i.id)), collection: { id: i.collection_id, name: getCollection(db, i.collection_id).name } });
  });
  r.patch("/items/:id", (req, res) => {
    const db = getDb();
    const i = getItem(db, idParam(req, "id"));
    const b = parseBody(itemInput.partial().extend({ collectionId: z.string().max(64).optional() }).strict(), req.body);
    const coll = b.collectionId ? getCollection(db, b.collectionId).id : i.collection_id;
    db.prepare(`UPDATE items SET collection_id = ?, name = ?, description = ?, tags = ?, acquired_on = ?, how = ?, price_cents = ?, condition = ?, kept_at = ?, notes = ?, wishlist = ?, updated_at = ? WHERE id = ?`).run(
      coll, b.name ?? i.name, b.description ?? i.description, b.tags ? JSON.stringify([...new Set(b.tags)]) : i.tags, b.acquiredOn ?? i.acquired_on, b.how ?? i.how,
      b.priceCents !== undefined ? b.priceCents : i.price_cents, b.condition ?? i.condition, b.keptAt ?? i.kept_at, b.notes ?? i.notes,
      b.wishlist !== undefined ? (b.wishlist ? 1 : 0) : i.wishlist, Date.now(), i.id);
    res.json({ item: itemView(getItem(db, i.id), photosOf(db, i.id)) });
  });
  r.delete("/items/:id", (req, res) => {
    const db = getDb();
    const i = getItem(db, idParam(req, "id"));
    const names = (db.prepare("SELECT stored_name FROM photos WHERE item_id = ?").all(i.id) as { stored_name: string }[]).map((x) => x.stored_name);
    db.prepare("DELETE FROM items WHERE id = ?").run(i.id);
    removeFiles(names);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "item", itemId: i.id });
    res.json({ ok: true });
  });

  // ---- photos
  r.post("/items/:id/photos", photoLimit, (req: Request, res) => {
    const db = getDb();
    const i = getItem(db, idParam(req, "id"));
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(415, "unsupported_type", "Send the photo as JPEG, PNG or WebP.");
    const buf = req.body as Buffer;
    if (buf.length > MAX_PHOTO_BYTES) throw new HttpError(413, "too_large", "The photo is too large (12 MB at most).");
    const mime = imageType(buf);
    if (!mime) { logSecurityEvent(db, "photo_rejected", ctx(req, res), { itemId: i.id }); throw new HttpError(415, "unsupported_type", "Only JPEG, PNG and WebP photos can be added."); }
    const count = (db.prepare("SELECT COUNT(*) AS n FROM photos WHERE item_id = ?").get(i.id) as { n: number }).n;
    if (count >= MAX_PHOTOS) throw new HttpError(409, "too_many", `An item has at most ${MAX_PHOTOS} photos.`);
    fs.mkdirSync(photoDir, { recursive: true, mode: 0o700 });
    const name = crypto.randomBytes(16).toString("hex") + ".bin";
    fs.writeFileSync(photoPath(name), buf, { mode: 0o600, flag: "wx" });
    const id = newId();
    try { db.prepare("INSERT INTO photos (id, item_id, stored_name, mime, size, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, i.id, name, mime, buf.length, count, Date.now()); }
    catch (e) { removeFiles([name]); throw e; }
    db.prepare("UPDATE items SET updated_at = ? WHERE id = ?").run(Date.now(), i.id);
    logSecurityEvent(db, "photo_added", ctx(req, res), { itemId: i.id, bytes: buf.length });
    res.status(201).json({ id });
  });
  r.get("/photos/:id", (req, res) => {
    const db = getDb();
    const p = db.prepare("SELECT * FROM photos WHERE id = ?").get(idParam(req, "id")) as PhotoRow | undefined;
    if (!p) throw notFound();
    res.setHeader("Content-Type", p.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable"); // a photo id never changes content
    fs.createReadStream(photoPath(p.stored_name)).on("error", () => res.destroy()).pipe(res);
  });
  r.delete("/photos/:id", (req, res) => {
    const db = getDb();
    const p = db.prepare("SELECT * FROM photos WHERE id = ?").get(idParam(req, "id")) as PhotoRow | undefined;
    if (!p) throw notFound();
    tx(db, () => {
      db.prepare("DELETE FROM photos WHERE id = ?").run(p.id);
      const rest = db.prepare("SELECT id FROM photos WHERE item_id = ? ORDER BY position, created_at").all(p.item_id) as { id: string }[];
      rest.forEach((x, n) => db.prepare("UPDATE photos SET position = ? WHERE id = ?").run(n, x.id));
    });
    removeFiles([p.stored_name]);
    res.json({ ok: true });
  });
  /** The first photo is the item's cover. */
  r.put("/items/:id/photos-order", (req, res) => {
    const db = getDb();
    const i = getItem(db, idParam(req, "id"));
    const b = parseBody(z.object({ ids: z.array(z.string().max(64)).max(MAX_PHOTOS) }).strict(), req.body);
    tx(db, () => b.ids.forEach((id, n) => db.prepare("UPDATE photos SET position = ? WHERE id = ? AND item_id = ?").run(n, id, i.id)));
    res.json({ photos: photosOf(db, i.id) });
  });

  /** "Suggest a description" from one photo, by the AI chosen in Settings. Nothing is saved until you use it. */
  /**
   * "Suggest from the photo" runs in the background: a local model can take minutes, longer than a request
   * may stay open (the app's own limit, and Cloudflare's 100 s through a tunnel), which showed as a bare 502.
   * POST starts it and answers 202 with a job id; GET /describe-jobs/:id tells how it went. Jobs live in
   * memory for 30 minutes; at most 2 run at once (Raspberry Pi CPU).
   */
  const jobs = new Map<string, { status: "running" | "done" | "failed"; result?: unknown; error?: { status: number; code: string; message: string }; at: number; expected: number | null }>();
  const sweep = () => { const old = Date.now() - 30 * 60_000; for (const [k, j] of jobs) if (j.at < old) jobs.delete(k); };
  r.post("/photos/:id/describe", aiLimit, (req, res) => {
    const db = getDb();
    const p = db.prepare("SELECT * FROM photos WHERE id = ?").get(idParam(req, "id")) as PhotoRow | undefined;
    if (!p) throw notFound();
    const b = parseBody(z.object({ lang: z.enum(["en", "pt"]).default("en") }).strict(), req.body ?? {});
    const i = getItem(db, p.item_id), c = getCollection(db, i.collection_id);
    sweep();
    if ([...jobs.values()].filter((j) => j.status === "running").length >= 2) throw new HttpError(429, "ai_busy", "The AI is still working on other photos. Try again in a moment.");
    const bytes = fs.readFileSync(photoPath(p.stored_name));
    const id = newId();
    const timing = describeTiming(db);
    const job: { status: "running" | "done" | "failed"; result?: unknown; error?: { status: number; code: string; message: string }; at: number; expected: number | null } = { status: "running", at: Date.now(), expected: timing.expected };
    jobs.set(id, job);
    const where = ctx(req, res);
    describePhoto(db, settingsKey, { bytes, mime: p.mime }, c.name, b.lang, aiFetch).then((out) => {
      recordAiRun(db, timing.key, Date.now() - job.at);
      job.status = "done"; job.result = out; job.at = Date.now();
      logSecurityEvent(db, "ai_description", where, { itemId: i.id, provider: out.provider, model: out.model });
    }, (e) => {
      job.status = "failed"; job.at = Date.now();
      job.error = e instanceof HttpError ? { status: e.status, code: e.code, message: e.publicMessage } : { status: 500, code: "ai_error", message: "The AI couldn't describe the photo." };
      if (!(e instanceof HttpError)) logError("ai_describe_failed", e);
    });
    res.status(202).json({ job: id, expected: timing.expected });
  });
  r.get("/describe-jobs/:id", (req, res) => {
    const j = jobs.get(idParam(req, "id"));
    if (!j) throw notFound();
    if (j.status === "failed") { res.json({ status: "failed", error: j.error!.message, code: j.error!.code }); return; }
    res.json(j.status === "done" ? { status: "done", ...(j.result as object) } : { status: "running", seconds: Math.round((Date.now() - j.at) / 1000), expected: j.expected });
  });

  // ---- across collections
  r.get("/wishlist", (_req, res) => {
    const db = getDb();
    const rows = db.prepare("SELECT * FROM items WHERE wishlist = 1 ORDER BY created_at DESC LIMIT 2000").all() as unknown as ItemRow[];
    const names = new Map((db.prepare("SELECT id, name FROM collections").all() as { id: string; name: string }[]).map((c) => [c.id, c.name]));
    res.json({ items: many(db, rows).map((x) => ({ ...x, collectionName: names.get(x.collectionId) ?? "" })) });
  });
  r.get("/search", (req, res) => {
    const db = getDb();
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase().slice(0, 80) : "";
    if (!q) throw badRequest("Type something to search for.");
    const rows = (db.prepare("SELECT * FROM items ORDER BY created_at DESC LIMIT 20000").all() as unknown as ItemRow[])
      .filter((i) => `${i.name} ${i.description} ${i.notes} ${i.tags}`.toLowerCase().includes(q)).slice(0, 200);
    res.json({ items: many(db, rows) });
  });
  r.get("/stats", (_req, res) => {
    const db = getDb();
    const per = db.prepare(`SELECT c.id, c.name, COUNT(i.id) AS owned, COALESCE(SUM(i.price_cents), 0) AS spent FROM collections c
      LEFT JOIN items i ON i.collection_id = c.id AND i.wishlist = 0 GROUP BY c.id ORDER BY owned DESC`).all() as { id: string; name: string; owned: number; spent: number }[];
    const years = db.prepare(`SELECT substr(acquired_on, 1, 4) AS year, COUNT(*) AS n, COALESCE(SUM(price_cents), 0) AS spent FROM items
      WHERE wishlist = 0 AND acquired_on <> '' GROUP BY year ORDER BY year`).all() as { year: string; n: number; spent: number }[];
    const how = db.prepare("SELECT how, COUNT(*) AS n FROM items WHERE wishlist = 0 GROUP BY how ORDER BY n DESC").all() as { how: string; n: number }[];
    const totals = db.prepare("SELECT SUM(wishlist = 0) AS owned, SUM(wishlist = 1) AS wished, COALESCE(SUM(CASE WHEN wishlist = 0 THEN price_cents END), 0) AS spent FROM items").get() as { owned: number | null; wished: number | null; spent: number };
    const photos = (db.prepare("SELECT COUNT(*) AS n FROM photos").get() as { n: number }).n;
    res.json({ owned: totals.owned ?? 0, wished: totals.wished ?? 0, spentCents: totals.spent, photos,
      perCollection: per.map((x) => ({ id: x.id, name: x.name, owned: x.owned, spentCents: x.spent })), perYear: years.map((y) => ({ year: y.year, owned: y.n, spentCents: y.spent })), how });
  });

  return r;
}
