/**
 * Collections, their items, item photos, the wishlist and statistics. Every route is behind the session and
 * CSRF middleware (app.ts); ids are validated; text is plain, length-capped and stored as data only.
 * Photos: JPEG, PNG or WebP checked by their first bytes, at most 12 MB and 12 per item, stored under
 * DATA_DIR/photos with random names (0600), served only through GET /api/photos/:id with their real type.
 */
import type { PictureFetch } from "../ai/research/pictures.js";
import crypto from "node:crypto";
import { describeTiming, recordAiRun } from "../ai/timing.js";
import fs from "node:fs";
import path from "node:path";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { getSetting, tx, type DB } from "../db.js";
import { cleanReport, describeItem, MAX_AI_PHOTOS, type AiFetch } from "../ai.js";
import { newTicket, queuePosition } from "../ai/queue.js";
import { longFetch } from "../ai/long-fetch.js";
import { enhancePhoto } from "../photos/enhance.js";
import { adjustSchema, backgroundSchema, cutOut, CutoutError, onBackground, touchSchema, touchUp, type Cutout } from "../photos/cutout.js";
import { editPhoto, editSchema, isNoEdit } from "../photos/edit.js";
import { photoFiles } from "../photos/files.js";
import { googleGuide } from "../photos/gemini-mask.js";
import type { PageFetch } from "../ai/research/page.js";
import type { Progress, Reading, Stage } from "../ai/research/pipeline.js";
import { liveExpected } from "../ai/progress.js";
import { newId } from "../security/crypto.js";
import { badRequest, ctx, HttpError, notFound } from "../security/http.js";
import { logError, logInfo, logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { requireRecentAuth } from "../security/auth.js";
import { MAX_SERIES_NO, readLogo, renameSeries, saveSeries, seriesInput, seriesOf } from "../series.js";
import { idParam, parseBody } from "../validation.js";

/** A link the page may show: http(s) only, no credentials, nothing that isn't printable [A05-3]. */
export const webAddress = (s: string) => { if (/[\s<>"']/.test(s)) return false; try { const u = new URL(s); return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password; } catch { return false; } };
const plain = (max: number) => z.string().trim().max(max).refine((s) => ![...s].some((c) => (c < " " && c !== "\n") || c === "<" || c === ">"), "Use plain text.");
export const HOW = ["", "bought", "gift", "traded", "found", "made", "event", "other"] as const;
/** An item's specifications (1.8.0): which ones a form shows depends on the kind of collection (web: specsFor). */
export const SPEC_KEYS = ["material", "hardware", "denomination", "status", "perforation", "metal", "mintMark", "colours", "attachment", "width", "packaging", "contents"] as const;
/** Kinds of collection (1.30.0; web: lib/kinds.ts); "" = by its name. */
export const COLLECTION_KINDS = ["", "lanyard", "pin", "sugar", "stamp", "coin", "other"] as const;
export const CONDITION = ["", "new", "mint", "very good", "good", "fair", "poor"] as const;
/** How hard an item is to find, from everywhere to one of a kind. */
export const RARITY = ["", "common", "uncommon", "rare", "very rare", "extremely rare", "unknown", "scarce", "unique"] as const;
/** Columns any collection's table can show (name and photo always show); a collection's own fields are "f:<id>". The item's Description column was removed in 1.20.5 (saved choices drop it; the text stays stored). */
export const BUILTIN_COLUMNS = ["category", "area", "quantity", "country", "year", "maker", "series", "catalogue", "condition", "rarity", "acquiredOn", "how", "price", "value", "keptAt", "notes"] as const;
const DEFAULT_COLUMNS = ["category", "quantity", "condition", "acquiredOn", "price", "value"];
const MAX_FIELDS = 12;
const FIELD_ID = /^[0-9a-f]{8}$/;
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
  description: plain(4000).default(""),
  /** no longer shown (1.2.2): still accepted and kept, so older pages and exports don't lose them */
  tags: z.array(plain(40).pipe(z.string().min(1))).max(20).default([]),
  /** what kind of object it is, e.g. "lanyard" (the AI's category) */
  category: plain(60).default(""),
  /** the area it belongs to, e.g. "Football clubs" (1.30.0) */
  area: plain(60).default(""),
  /** how many of the same item you have */
  quantity: z.number().int().min(1).max(100_000).default(1),
  acquiredOn: z.string().regex(/^(\d{4}(-\d{2}(-\d{2})?)?)?$/, "Use a year, a month (2025-08) or a date.").default(""),
  how: z.enum(HOW).default(""),
  priceCents: z.number().int().min(0).max(1_000_000_000).nullable().default(null),
  condition: z.enum(CONDITION).default(""),
  keptAt: plain(120).default(""),
  notes: plain(2000).default(""),
  wishlist: z.boolean().default(false),
  rarity: z.enum(RARITY).default(""),
  valueCents: z.number().int().min(0).max(1_000_000_000).nullable().default(null),
  /** where it comes from (1.5.0): "1998" or "c. 1990s", who made or issued it, its series, its catalogue number and link */
  year: plain(30).default(""),
  maker: plain(120).default(""),
  series: plain(120).default(""),
  /** its number in the series (1.28.0) */
  seriesNo: z.number().int().min(1).max(MAX_SERIES_NO).nullable().default(null),
  catalogueRef: plain(80).default(""),
  catalogueUrl: z.string().trim().max(500).refine((s) => !s || webAddress(s), "Use a web address that starts with https:// or http://.").default(""),
  /** the country or region it comes from (1.8.0) */
  country: plain(60).default(""),
  /** its specifications (1.8.0): only the known keys, short plain texts */
  specs: z.object(Object.fromEntries(SPEC_KEYS.map((k) => [k, plain(80).optional()])) as Record<(typeof SPEC_KEYS)[number], z.ZodOptional<ReturnType<typeof plain>>>).strict().default({}),
  /** the collection's own fields: { fieldId: value } */
  extra: z.record(z.string().regex(FIELD_ID), plain(200)).default({}),
  /** the AI's report, as shown with the suggestion (cleaned again here: plain text, no HTML) */
  aiReport: z.string().max(25_000).transform(cleanReport).default(""),
}).strict();

/**
 * Editing an item: the same fields, all optional and WITHOUT the defaults (with them, a field left out of the
 * request would be reset to its default instead of kept).
 */
const itemPatch = z.object(Object.fromEntries(Object.entries(itemInput.shape).map(([k, v]) => [k, (v instanceof z.ZodDefault ? (v.unwrap() as z.ZodType) : v).optional()])))
  .extend({ collectionId: z.string().max(64).optional() }).strict() as unknown as z.ZodType<Partial<z.infer<typeof itemInput>> & { collectionId?: string }>;

interface CollectionRow { kind: string; id: string; name: string; description: string; position: number; created_at: number; updated_at: number; columns: string; fields: string }
interface ItemRow { area: string; country: string; specs: string; id: string; collection_id: string; name: string; description: string; tags: string; category: string; quantity: number; acquired_on: string; how: string; price_cents: number | null; condition: string; kept_at: string; notes: string; wishlist: number; created_at: number; updated_at: number; rarity: string; value_cents: number | null; extra: string; ai_report: string; year: string; maker: string; series: string; series_no: number | null; catalogue_ref: string; catalogue_url: string }
type FieldDef = { id: string; name: string };
interface PhotoRow { id: string; item_id: string; stored_name: string; mime: string; size: number; position: number; created_at: number; original_name: string | null; original_mime: string | null; edit_json: string }

const tagsOf = (t: string): string[] => { try { const v = JSON.parse(t); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } };
const jsonOr = <T,>(s: string, fallback: T): T => { try { return JSON.parse(s) as T; } catch { return fallback; } };
/** A collection's own fields, defensively read. */
export const fieldsOf = (c: Pick<CollectionRow, "fields">): FieldDef[] => {
  const v = jsonOr<unknown>(c.fields, []);
  return Array.isArray(v) ? v.filter((f): f is FieldDef => !!f && typeof f.id === "string" && FIELD_ID.test(f.id) && typeof f.name === "string").slice(0, MAX_FIELDS) : [];
};
/** The table's columns in order: the saved choice (unknown ones dropped) or the default. */
export const columnsOf = (c: Pick<CollectionRow, "columns" | "fields">): string[] => {
  if (!c.columns) return DEFAULT_COLUMNS;
  const ok = new Set<string>([...BUILTIN_COLUMNS, ...fieldsOf(c).map((f) => `f:${f.id}`)]);
  const v = jsonOr<unknown>(c.columns, null);
  // the Tags column of before 1.2.2 shows the category in its place
  return Array.isArray(v) ? [...new Set(v.map((x) => (x === "tags" ? "category" : x)).filter((x): x is string => typeof x === "string" && ok.has(x)))] : DEFAULT_COLUMNS;
};
const extraOf = (s: string): Record<string, string> => {
  const v = jsonOr<unknown>(s, {});
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => FIELD_ID.test(e[0]) && typeof e[1] === "string"));
};
/** Only values for fields the collection has, and no empty ones. */
const cleanExtra = (c: Pick<CollectionRow, "fields">, extra: Record<string, string>) => {
  const ids = new Set(fieldsOf(c).map((f) => f.id));
  return Object.fromEntries(Object.entries(extra).filter(([k, v]) => ids.has(k) && v.trim()).map(([k, v]) => [k, v.trim()]));
};
const collectionView = (c: CollectionRow) => ({ id: c.id, name: c.name, description: c.description, kind: c.kind ?? "", fields: fieldsOf(c), columns: columnsOf(c) });
const itemView = (i: ItemRow, photos: string[]) => ({
  id: i.id, collectionId: i.collection_id, name: i.name, description: i.description, category: i.category ?? "", area: i.area ?? "", quantity: i.quantity ?? 1, tags: tagsOf(i.tags), acquiredOn: i.acquired_on, how: i.how,
  priceCents: i.price_cents, condition: i.condition, keptAt: i.kept_at, notes: i.notes, wishlist: i.wishlist === 1, photos, createdAt: i.created_at, updatedAt: i.updated_at,
  rarity: i.rarity ?? "", valueCents: i.value_cents ?? null, extra: extraOf(i.extra ?? "{}"), aiReport: i.ai_report ?? "",
  year: i.year ?? "", maker: i.maker ?? "", series: i.series ?? "", seriesNo: i.series_no ?? null, catalogueRef: i.catalogue_ref ?? "", catalogueUrl: i.catalogue_url ?? "",
  country: i.country ?? "", specs: specsOf(i.specs ?? "{}"),
});
/** Specifications, defensively read: only the known keys with non-empty text. */
const specsOf = (s: string): Partial<Record<(typeof SPEC_KEYS)[number], string>> => {
  const v = jsonOr<Record<string, unknown>>(s, {});
  return Object.fromEntries(SPEC_KEYS.filter((k) => typeof v?.[k] === "string" && (v[k] as string).trim()).map((k) => [k, (v[k] as string).trim()]));
};
const specsJson = (s: Partial<Record<string, string | undefined>>) => JSON.stringify(Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, v!.trim()])));

/** The type from the first bytes; anything else is refused [A05-6]. */
export function imageType(b: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export function collectionsRouter(getDb: () => DB, dataDir: string, settingsKey: Buffer, aiFetch?: AiFetch, pageFetch?: PageFetch, pictureFetch?: PictureFetch): Router {
  const r = Router();
  const photoDir = path.join(dataDir, "photos");
  const photoPath = (name: string) => {
    if (!/^[0-9a-f]{32}\.bin$/.test(name)) throw notFound();
    return path.join(photoDir, name);
  };
  const removeFiles = (names: string[]) => { for (const n of names) { try { fs.unlinkSync(photoPath(n)); } catch { /* already gone */ } } };
  const photoLimit = rateLimit("photo-upload", 200, 60 * 60_000);
  const aiLimit = rateLimit("ai-describe", 30, 60 * 60_000);
  const enhanceLimit = rateLimit("photo-enhance", 60, 60 * 60_000);

  /** Everyone has their own collections (and so items and photos): every query is scoped to the signed-in person;
   *  someone else's is 404 [A01-2]. */
  const me = (res: Response) => res.locals.userId as string;
  const getCollection = (db: DB, res: Response, id: string) => { const c = db.prepare("SELECT * FROM collections WHERE id = ? AND owner_id = ?").get(id, me(res)) as CollectionRow | undefined; if (!c) throw notFound(); return c; };
  const getItem = (db: DB, res: Response, id: string) => { const i = db.prepare("SELECT i.* FROM items i JOIN collections c ON c.id = i.collection_id WHERE i.id = ? AND c.owner_id = ?").get(id, me(res)) as ItemRow | undefined; if (!i) throw notFound(); return i; };
  const getPhoto = (db: DB, res: Response, id: string) => {
    const p = db.prepare("SELECT p.* FROM photos p JOIN items i ON i.id = p.item_id JOIN collections c ON c.id = i.collection_id WHERE p.id = ? AND c.owner_id = ?").get(id, me(res)) as PhotoRow | undefined;
    if (!p) throw notFound();
    return p;
  };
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
      FROM collections c WHERE c.owner_id = ? ORDER BY c.position, c.created_at`).all(me(res)) as unknown as (CollectionRow & { owned: number; wished: number; spent: number })[];
    const covers = db.prepare(`SELECT p.id FROM photos p JOIN items i ON i.id = p.item_id WHERE i.collection_id = ? AND i.wishlist = 0 AND p.position = 0 ORDER BY i.created_at DESC LIMIT 3`);
    res.json({ collections: rows.map((c) => ({ id: c.id, name: c.name, description: c.description, kind: c.kind, owned: c.owned, wished: c.wished, spentCents: c.spent, covers: (covers.all(c.id) as { id: string }[]).map((x) => x.id) })) });
  });
  r.post("/collections", (req, res) => {
    const db = getDb();
    const b = parseBody(collectionInput, req.body);
    if ((db.prepare("SELECT COUNT(*) AS n FROM collections WHERE owner_id = ?").get(me(res)) as { n: number }).n >= 200) throw new HttpError(409, "too_many", "That's a lot of collections already (200).");
    const id = newId(), now = Date.now();
    const pos = (db.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM collections WHERE owner_id = ?").get(me(res)) as { p: number }).p;
    db.prepare("INSERT INTO collections (id, owner_id, name, description, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, me(res), b.name, b.description, pos, now, now);
    logSecurityEvent(db, "collection_added", ctx(req, res), { collectionId: id });
    res.status(201).json({ id });
  });
  r.patch("/collections/:id", (req, res) => {
    const db = getDb();
    const c = getCollection(db, res, idParam(req, "id"));
    const b = parseBody(collectionInput.partial().extend({ kind: z.enum(COLLECTION_KINDS).optional(), columns: z.array(z.string().max(12)).max(30).optional() }).strict(), req.body);
    let columns = c.columns;
    if (b.columns) {
      const ok = new Set<string>([...BUILTIN_COLUMNS, ...fieldsOf(c).map((f) => `f:${f.id}`)]);
      const bad = b.columns.find((x) => !ok.has(x));
      if (bad !== undefined) throw badRequest("That column isn't in this collection.");
      columns = JSON.stringify([...new Set(b.columns)]);
    }
    db.prepare("UPDATE collections SET name = ?, description = ?, kind = ?, columns = ?, updated_at = ? WHERE id = ?").run(b.name ?? c.name, b.description ?? c.description, b.kind ?? c.kind, columns, Date.now(), c.id);
    res.json({ collection: collectionView(getCollection(db, res, c.id)) });
  });

  // ---- a collection's own fields (e.g. "Country", "Year"): shown in the item form, and as table columns if chosen
  const fieldName = plain(40).pipe(z.string().min(1, "Give the field a name."));
  r.post("/collections/:id/fields", (req, res) => {
    const db = getDb();
    const c = getCollection(db, res, idParam(req, "id"));
    const b = parseBody(z.object({ name: fieldName }).strict(), req.body);
    const fields = fieldsOf(c);
    if (fields.length >= MAX_FIELDS) throw new HttpError(409, "too_many", `A collection has at most ${MAX_FIELDS} fields of its own.`);
    if (fields.some((f) => f.name.toLowerCase() === b.name.toLowerCase())) throw badRequest("This collection already has a field with that name.");
    const id = crypto.randomBytes(4).toString("hex");
    db.prepare("UPDATE collections SET fields = ?, columns = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify([...fields, { id, name: b.name }]), JSON.stringify([...columnsOf(c), `f:${id}`]), Date.now(), c.id);
    logSecurityEvent(db, "collection_field_added", ctx(req, res), { collectionId: c.id, fieldId: id });
    res.status(201).json({ collection: collectionView(getCollection(db, res, c.id)) });
  });
  const fieldParam = (req: Request) => { const f = String(req.params.fieldId ?? ""); if (!FIELD_ID.test(f)) throw notFound(); return f; };
  r.patch("/collections/:id/fields/:fieldId", (req, res) => {
    const db = getDb();
    const c = getCollection(db, res, idParam(req, "id"));
    const fid = fieldParam(req);
    const b = parseBody(z.object({ name: fieldName }).strict(), req.body);
    const fields = fieldsOf(c);
    if (!fields.some((f) => f.id === fid)) throw notFound();
    if (fields.some((f) => f.id !== fid && f.name.toLowerCase() === b.name.toLowerCase())) throw badRequest("This collection already has a field with that name.");
    db.prepare("UPDATE collections SET fields = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(fields.map((f) => (f.id === fid ? { id: f.id, name: b.name } : f))), Date.now(), c.id);
    res.json({ collection: collectionView(getCollection(db, res, c.id)) });
  });
  /** Removing a field removes its values from every item of the collection too. */
  r.delete("/collections/:id/fields/:fieldId", (req, res) => {
    const db = getDb();
    const c = getCollection(db, res, idParam(req, "id"));
    const fid = fieldParam(req);
    if (!fieldsOf(c).some((f) => f.id === fid)) throw notFound();
    tx(db, () => {
      db.prepare("UPDATE collections SET fields = ?, columns = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(fieldsOf(c).filter((f) => f.id !== fid)), JSON.stringify(columnsOf(c).filter((x) => x !== `f:${fid}`)), Date.now(), c.id);
      for (const i of db.prepare("SELECT id, extra FROM items WHERE collection_id = ?").all(c.id) as { id: string; extra: string }[]) {
        const e = extraOf(i.extra);
        if (fid in e) { delete e[fid]; db.prepare("UPDATE items SET extra = ? WHERE id = ?").run(JSON.stringify(e), i.id); }
      }
    });
    logSecurityEvent(db, "delete", ctx(req, res), { what: "collection_field", collectionId: c.id, fieldId: fid });
    res.json({ collection: collectionView(getCollection(db, res, c.id)) });
  });
  // ---- what a catalogue says about one of its series (1.28.0)
  const seriesBody = seriesInput(plain), seriesLimit = rateLimit("series-details", 300, 60 * 60_000);
  r.put("/collections/:id/series", seriesLimit, async (req, res) => {
    const db = getDb();
    const c = getCollection(db, res, idParam(req, "id"));
    const { logo, rename, ...b } = parseBody(seriesBody, req.body);
    const picture = logo === undefined ? undefined : logo === null ? { logo: "", colour: "" } : await readLogo(logo, imageType);
    const info = tx(db, () => { if (rename) renameSeries(db, c.id, b, rename); return saveSeries(db, c.id, { ...b, ...rename }, picture); });
    logSecurityEvent(db, "series_details_saved", ctx(req, res), { collectionId: c.id, logo: logo === undefined ? "kept" : logo ? "changed" : "removed", renamed: !!rename });
    res.json({ series: info });
  });
  /** Deleting a collection deletes its items and photos: confirm with your password. */
  r.delete("/collections/:id", requireRecentAuth, (req, res) => {
    const db = getDb();
    const c = getCollection(db, res, idParam(req, "id"));
    const names = photoFiles(db.prepare("SELECT p.stored_name, p.original_name FROM photos p JOIN items i ON i.id = p.item_id WHERE i.collection_id = ?").all(c.id) as { stored_name: string; original_name: string | null }[]);
    db.prepare("DELETE FROM collections WHERE id = ?").run(c.id);
    removeFiles(names);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "collection", collectionId: c.id, photos: names.length });
    res.json({ ok: true });
  });
  r.put("/collections-order", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ ids: z.array(z.string().max(64)).max(200) }).strict(), req.body);
    tx(db, () => b.ids.forEach((id, i) => db.prepare("UPDATE collections SET position = ? WHERE id = ? AND owner_id = ?").run(i, id, me(res))));
    res.json({ ok: true });
  });

  // ---- items
  r.get("/collections/:id/items", (req, res) => {
    const db = getDb();
    const c = getCollection(db, res, idParam(req, "id"));
    const wish = req.query.wishlist === "1" ? 1 : 0;
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase().slice(0, 80) : "";
    const tag = typeof req.query.tag === "string" ? req.query.tag.slice(0, 40) : "";
    const sql = SORTS[String(req.query.sort)] ?? SORTS.newest!;
    let rows = db.prepare(sql).all(c.id, wish) as unknown as ItemRow[];
    if (q) rows = rows.filter((i) => `${i.name} ${i.category} ${i.area} ${i.description} ${i.notes} ${i.tags} ${i.year} ${i.maker} ${i.series} ${i.catalogue_ref}`.toLowerCase().includes(q));
    if (tag) rows = rows.filter((i) => tagsOf(i.tags).includes(tag));
    const tags = new Map<string, number>();
    for (const i of db.prepare("SELECT tags FROM items WHERE collection_id = ?").all(c.id) as { tags: string }[]) for (const t of tagsOf(i.tags)) tags.set(t, (tags.get(t) ?? 0) + 1);
    res.json({ collection: collectionView(c), series: seriesOf(db, c.id), items: many(db, rows), tags: [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([t, n]) => ({ tag: t, count: n })) });
  });
  r.post("/collections/:id/items", (req, res) => {
    const db = getDb();
    const c = getCollection(db, res, idParam(req, "id"));
    const b = parseBody(itemInput, req.body);
    if ((db.prepare("SELECT COUNT(*) AS n FROM items i JOIN collections c ON c.id = i.collection_id WHERE c.owner_id = ?").get(me(res)) as { n: number }).n >= 50_000) throw new HttpError(409, "too_many", "That's the most items this app keeps (50,000).");
    const id = newId(), now = Date.now();
    db.prepare(`INSERT INTO items (id, collection_id, name, description, tags, acquired_on, how, price_cents, condition, kept_at, notes, wishlist, created_at, updated_at, rarity, value_cents, extra, ai_report, category, quantity, year, maker, series, catalogue_ref, catalogue_url, country, specs, series_no, area)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, c.id, b.name, b.description, JSON.stringify([...new Set(b.tags)]), b.acquiredOn, b.how, b.priceCents, b.condition, b.keptAt, b.notes, b.wishlist ? 1 : 0, now, now,
      b.rarity, b.valueCents, JSON.stringify(cleanExtra(c, b.extra)), b.aiReport, b.category, b.quantity, b.year, b.maker, b.series, b.catalogueRef, b.catalogueUrl, b.country, specsJson(b.specs), b.seriesNo, b.area);
    logSecurityEvent(db, "item_added", ctx(req, res), { itemId: id });
    res.status(201).json({ item: itemView(getItem(db, res, id), []) });
  });
  r.get("/items/:id", (req, res) => {
    const db = getDb();
    const i = getItem(db, res, idParam(req, "id"));
    res.json({ item: itemView(i, photosOf(db, i.id)), collection: { id: i.collection_id, name: getCollection(db, res, i.collection_id).name } });
  });
  r.patch("/items/:id", (req, res) => {
    const db = getDb();
    const i = getItem(db, res, idParam(req, "id"));
    const b = parseBody(itemPatch, req.body);
    const target = getCollection(db, res, b.collectionId ?? i.collection_id);
    // values only for fields the (new) collection has: moving to another collection drops the others
    const extra = cleanExtra(target, b.extra ?? extraOf(i.extra));
    db.prepare(`UPDATE items SET collection_id = ?, name = ?, description = ?, tags = ?, acquired_on = ?, how = ?, price_cents = ?, condition = ?, kept_at = ?, notes = ?, wishlist = ?, updated_at = ?,
        rarity = ?, value_cents = ?, extra = ?, ai_report = ?, category = ?, quantity = ?, year = ?, maker = ?, series = ?, catalogue_ref = ?, catalogue_url = ?, country = ?, specs = ?, series_no = ?, area = ? WHERE id = ?`).run(
      target.id, b.name ?? i.name, b.description ?? i.description, b.tags ? JSON.stringify([...new Set(b.tags)]) : i.tags, b.acquiredOn ?? i.acquired_on, b.how ?? i.how,
      b.priceCents !== undefined ? b.priceCents : i.price_cents, b.condition ?? i.condition, b.keptAt ?? i.kept_at, b.notes ?? i.notes,
      b.wishlist !== undefined ? (b.wishlist ? 1 : 0) : i.wishlist, Date.now(), b.rarity ?? i.rarity, b.valueCents !== undefined ? b.valueCents : i.value_cents, JSON.stringify(extra), b.aiReport ?? i.ai_report, b.category ?? i.category, b.quantity ?? i.quantity,
      b.year ?? i.year, b.maker ?? i.maker, b.series ?? i.series, b.catalogueRef ?? i.catalogue_ref, b.catalogueUrl ?? i.catalogue_url, b.country ?? i.country, b.specs ? specsJson(b.specs) : i.specs, b.seriesNo !== undefined ? b.seriesNo : i.series_no, b.area ?? i.area, i.id);
    res.json({ item: itemView(getItem(db, res, i.id), photosOf(db, i.id)) });
  });
  r.delete("/items/:id", (req, res) => {
    const db = getDb();
    const i = getItem(db, res, idParam(req, "id"));
    const names = photoFiles(db.prepare("SELECT stored_name, original_name FROM photos WHERE item_id = ?").all(i.id) as { stored_name: string; original_name: string | null }[]);
    db.prepare("DELETE FROM items WHERE id = ?").run(i.id);
    removeFiles(names);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "item", itemId: i.id });
    res.json({ ok: true });
  });

  // ---- photos
  r.post("/items/:id/photos", photoLimit, (req: Request, res) => {
    const db = getDb();
    const i = getItem(db, res, idParam(req, "id"));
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
    const p = getPhoto(db, res, idParam(req, "id"));
    // ?original=1: the untouched original of an edited photo (the editor starts from it)
    const original = req.query.original === "1" && !!p.original_name;
    res.setHeader("Content-Type", original ? p.original_mime ?? p.mime : p.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    // a photo id never changes content: editing a photo gives it a new id
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    fs.createReadStream(photoPath(original ? p.original_name! : p.stored_name)).on("error", () => res.destroy()).pipe(res);
  });
  r.delete("/photos/:id", (req, res) => {
    const db = getDb();
    const p = getPhoto(db, res, idParam(req, "id"));
    tx(db, () => {
      db.prepare("DELETE FROM photos WHERE id = ?").run(p.id);
      const rest = db.prepare("SELECT id FROM photos WHERE item_id = ? ORDER BY position, created_at").all(p.item_id) as { id: string }[];
      rest.forEach((x, n) => db.prepare("UPDATE photos SET position = ? WHERE id = ?").run(n, x.id));
    });
    removeFiles(photoFiles([p]));
    logSecurityEvent(db, "delete", ctx(req, res), { what: "photo", itemId: p.item_id });
    res.json({ ok: true });
  });
  /**
   * "Enhance photo": an automatic tidy-up (photos/enhance.ts), or since 1.10.0 the item cut out of its background
   * and set on a new one (photos/cutout.ts). Saved as a new photo right after the original, which stays as it was.
   * One cut-out at a time (a small CPU); the last few are kept in memory, so trying another background is instant.
   */
  const cutouts = new Map<string, Promise<Cutout>>();
  let cutting = 0;
  // 1.22.0: "google" = Gemini outlines the item and the on-device model follows it (the photo goes to Google)
  const cutWith = z.enum(["local", "google"]).default("local");
  const cutoutOf = (p: PhotoRow, by: "local" | "google" = "local"): Promise<Cutout> => {
    const key = `${p.id}:${p.stored_name}:${by}`;
    const have = cutouts.get(key);
    if (have) { cutouts.delete(key); cutouts.set(key, have); return have; }      // most recently used last
    if (cutting) throw new HttpError(429, "busy", "Another photo is being enhanced. Try again in a moment.");
    cutting++;
    const job = cutOut(fs.readFileSync(photoPath(p.stored_name)), by === "google" ? googleGuide(getDb(), settingsKey, aiFetch ?? longFetch) : undefined).finally(() => { cutting--; });
    job.catch(() => cutouts.delete(key));
    cutouts.set(key, job);
    while (cutouts.size > 3) cutouts.delete(cutouts.keys().next().value!);
    return job;
  };
  const cutoutFailed = (e: unknown): never => {
    if (e instanceof HttpError) throw e;
    if (e instanceof CutoutError) throw new HttpError(422, "enhance_failed", "The item couldn't be told apart from its background. Try “No cut-out”, or a photo on a plain surface.");
    logError("photo_cutout_failed", e);
    throw new HttpError(422, "enhance_failed", "This photo couldn't be enhanced.");
  };
  /** A preview of the enhanced photo on a background (900 px at most); nothing is saved. */
  const previewLimit = rateLimit("photo-enhance-preview", 600, 60 * 60_000);
  const sendPreview = async (req: Request, res: Response, q: { bg: z.infer<typeof backgroundSchema>; brightness: number; contrast: number; sharpness: number; crop: boolean; touch?: z.infer<typeof touchSchema>; with?: "local" | "google" }) => {
    const db = getDb();
    const p = getPhoto(db, res, idParam(req, "id"));
    let out: Awaited<ReturnType<typeof onBackground>>, cut: Cutout;
    // colour and touch changes reuse the cut-out kept in memory: the model (and Google) run once per photo
    try { cut = await cutoutOf(p, q.with); out = await onBackground(await touchUp(cut, q.touch ?? { keepMore: 0, strokes: [] }), q.bg, 900, { brightness: q.brightness, contrast: q.contrast, sharpness: q.sharpness }, q.crop); } catch (e) { return cutoutFailed(e); }
    res.setHeader("X-Cutout", cut.by);
    if (cut.note) res.setHeader("X-Cutout-Note", encodeURIComponent(cut.note));
    res.setHeader("Content-Type", out.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Cache-Control", "private, no-store");
    if (out.colour) res.setHeader("X-Background", out.colour);
    res.setHeader("X-Frame", [out.frame.x, out.frame.y, out.frame.w, out.frame.h].map((v) => v.toFixed(5)).join(","));
    res.end(out.bytes);
  };
  r.get("/photos/:id/enhance-preview", previewLimit, async (req, res) => {
    const q = parseBody(adjustSchema.extend({ bg: backgroundSchema.default("auto"), crop: z.enum(["0", "1"]).default("0"), with: cutWith }).strict(), req.query ?? {});
    await sendPreview(req, res, { ...q, crop: q.crop === "1" });
  });
  // 1.20.9: with the owner's touch-up (brush strokes don't fit in an address), the same preview by POST
  r.post("/photos/:id/enhance-preview", previewLimit, async (req, res) => {
    const q = parseBody(adjustSchema.extend({ bg: backgroundSchema.default("auto"), crop: z.boolean().default(false), touch: touchSchema.optional(), with: cutWith }).strict(), req.body ?? {});
    await sendPreview(req, res, q);
  });
  let enhancing = false;
  r.post("/photos/:id/enhance", enhanceLimit, async (req, res) => {
    const db = getDb();
    const p = getPhoto(db, res, idParam(req, "id"));
    // background: "off" (or none, as before 1.10.0) = the tidy-up without a cut-out
    const b = parseBody(z.object({ background: z.union([z.literal("off"), backgroundSchema]).default("off"), adjust: adjustSchema.optional(), /** 1.20.4: off keeps the photo's size */ crop: z.boolean().default(false), /** 1.20.9 */ touch: touchSchema.optional(), /** 1.22.0 */ with: cutWith }).strict(), req.body ?? {});
    if ((db.prepare("SELECT COUNT(*) AS n FROM photos WHERE item_id = ?").get(p.item_id) as { n: number }).n >= MAX_PHOTOS) throw new HttpError(409, "too_many", `An item has at most ${MAX_PHOTOS} photos. Remove one first.`);
    let out: { bytes: Buffer; mime: "image/jpeg" | "image/png"; steps: Record<string, unknown> };
    if (b.background !== "off") {
      try { const cut = await cutoutOf(p, b.with); const o = await onBackground(await touchUp(cut, b.touch ?? { keepMore: 0, strokes: [] }), b.background, undefined, b.adjust, b.crop); out = { bytes: o.bytes, mime: o.mime, steps: { cutout: true, by: cut.by, crop: b.crop, background: o.colour ?? "transparent", ...(b.adjust ? { adjust: b.adjust } : {}), ...(b.touch ? { touch: { keepMore: b.touch.keepMore, strokes: b.touch.strokes.length } } : {}) } }; }
      catch (e) { return cutoutFailed(e); }
    } else {
      if (enhancing) throw new HttpError(429, "busy", "Another photo is being enhanced. Try again in a moment.");
      enhancing = true;
      try { out = await enhancePhoto(fs.readFileSync(photoPath(p.stored_name)), b.crop); }
      catch (e) { logError("photo_enhance_failed", e); throw new HttpError(422, "enhance_failed", "This photo couldn't be enhanced."); }
      finally { enhancing = false; }
    }
    if (out.bytes.length > MAX_PHOTO_BYTES) throw new HttpError(413, "too_large", "The enhanced photo would be too large.");
    fs.mkdirSync(photoDir, { recursive: true, mode: 0o700 });
    const name = crypto.randomBytes(16).toString("hex") + ".bin";
    fs.writeFileSync(photoPath(name), out.bytes, { mode: 0o600, flag: "wx" });
    const id = newId();
    try {
      tx(db, () => {
        const count = (db.prepare("SELECT COUNT(*) AS n FROM photos WHERE item_id = ?").get(p.item_id) as { n: number }).n;
        if (count >= MAX_PHOTOS) throw new HttpError(409, "too_many", `An item has at most ${MAX_PHOTOS} photos. Remove one first.`);
        // right after the original: the ones after it move one place on
        const order = photosOf(db, p.item_id);
        const at = order.indexOf(p.id) + 1;
        order.splice(at, 0, id);
        db.prepare("INSERT INTO photos (id, item_id, stored_name, mime, size, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, p.item_id, name, out.mime, out.bytes.length, at, Date.now());
        order.forEach((x, n) => db.prepare("UPDATE photos SET position = ? WHERE id = ?").run(n, x));
        db.prepare("UPDATE items SET updated_at = ? WHERE id = ?").run(Date.now(), p.item_id);
      });
    } catch (e) { removeFiles([name]); throw e; }
    logSecurityEvent(db, "photo_added", ctx(req, res), { itemId: p.item_id, bytes: out.bytes.length, enhanced: true });
    res.status(201).json({ id, photos: photosOf(db, p.item_id), steps: out.steps });
  });

  /**
   * "Edit photo" (photos/edit.ts): turn, crop, light and colour, made from the untouched original, which is kept
   * so the photo can be edited again or put back. The edited photo takes the original's place in the order and
   * gets a new id (a photo id never changes content, so browsers may keep it for good). One at a time (a small CPU).
   */
  const editLimit = rateLimit("photo-edit", 120, 60 * 60_000);
  let editing = false;
  const editOf = (p: PhotoRow) => { if (!p.edit_json) return null; try { return editSchema.parse(JSON.parse(p.edit_json)); } catch { return null; } };
  /** Gives the photo a new id and its new file (or its original back); the old files go once that's saved. */
  const replacePhoto = (db: DB, p: PhotoRow, next: { stored: string; mime: string; size: number; original: string | null; originalMime: string | null; edit: string }) => {
    const id = newId();
    tx(db, () => {
      db.prepare("UPDATE photos SET id = ?, stored_name = ?, mime = ?, size = ?, original_name = ?, original_mime = ?, edit_json = ? WHERE id = ?")
        .run(id, next.stored, next.mime, next.size, next.original, next.originalMime, next.edit, p.id);
      db.prepare("UPDATE items SET updated_at = ? WHERE id = ?").run(Date.now(), p.item_id);
    });
    return id;
  };
  r.get("/photos/:id/edit", (req, res) => {
    const p = getPhoto(getDb(), res, idParam(req, "id"));
    res.json({ edited: !!p.original_name, edit: editOf(p) });
  });
  r.post("/photos/:id/edit", editLimit, async (req, res) => {
    const db = getDb();
    const p = getPhoto(db, res, idParam(req, "id"));
    const edit = parseBody(editSchema, req.body);
    const originalName = p.original_name ?? p.stored_name, originalMime = p.original_mime ?? p.mime;
    if (editing) throw new HttpError(429, "busy", "Another photo is being edited. Try again in a moment.");
    if (isNoEdit(edit)) {
      // nothing changed from the original: the same as "Undo edits"
      if (!p.original_name) { res.json({ id: p.id, photos: photosOf(db, p.item_id) }); return; }
      const id = replacePhoto(db, p, { stored: p.original_name, mime: originalMime, size: fs.statSync(photoPath(p.original_name)).size, original: null, originalMime: null, edit: "" });
      removeFiles([p.stored_name]);
      logSecurityEvent(db, "photo_edited", ctx(req, res), { itemId: p.item_id, undone: true });
      res.json({ id, photos: photosOf(db, p.item_id) });
      return;
    }
    editing = true;
    let out: Awaited<ReturnType<typeof editPhoto>>;
    try { out = await editPhoto(fs.readFileSync(photoPath(originalName)), edit); }
    catch (e) { logError("photo_edit_failed", e); throw new HttpError(422, "edit_failed", "This photo couldn't be edited."); }
    finally { editing = false; }
    if (out.bytes.length > MAX_PHOTO_BYTES) throw new HttpError(413, "too_large", "The edited photo would be too large.");
    fs.mkdirSync(photoDir, { recursive: true, mode: 0o700 });
    const name = crypto.randomBytes(16).toString("hex") + ".bin";
    fs.writeFileSync(photoPath(name), out.bytes, { mode: 0o600, flag: "wx" });
    let id: string;
    try {
      // the photo may have been removed or edited meanwhile: only replace what was read
      const now = getPhoto(db, res, p.id);
      if (now.stored_name !== p.stored_name) throw new HttpError(409, "changed", "The photo changed meanwhile. Reopen the item and try again.");
      id = replacePhoto(db, p, { stored: name, mime: out.mime, size: out.bytes.length, original: originalName, originalMime, edit: JSON.stringify(edit) });
    } catch (e) { removeFiles([name]); throw e; }
    if (p.original_name) removeFiles([p.stored_name]); // the previous edit (the original stays)
    logSecurityEvent(db, "photo_edited", ctx(req, res), { itemId: p.item_id, bytes: out.bytes.length });
    res.json({ id, photos: photosOf(db, p.item_id) });
  });
  /** "Undo edits": the untouched original is shown again. */
  r.delete("/photos/:id/edit", editLimit, (req, res) => {
    const db = getDb();
    const p = getPhoto(db, res, idParam(req, "id"));
    if (!p.original_name) { res.json({ id: p.id, photos: photosOf(db, p.item_id) }); return; }
    const id = replacePhoto(db, p, { stored: p.original_name, mime: p.original_mime ?? p.mime, size: fs.statSync(photoPath(p.original_name)).size, original: null, originalMime: null, edit: "" });
    removeFiles([p.stored_name]);
    logSecurityEvent(db, "photo_edited", ctx(req, res), { itemId: p.item_id, undone: true });
    res.json({ id, photos: photosOf(db, p.item_id) });
  });

  /** The first photo is the item's cover. */
  r.put("/items/:id/photos-order", (req, res) => {
    const db = getDb();
    const i = getItem(db, res, idParam(req, "id"));
    const b = parseBody(z.object({ ids: z.array(z.string().max(64)).max(MAX_PHOTOS) }).strict(), req.body);
    // the new order names each of the item's photos exactly once (no gaps, no duplicates, nobody else's)
    const have = photosOf(db, i.id);
    if (b.ids.length !== have.length || new Set(b.ids).size !== b.ids.length || b.ids.some((x) => !have.includes(x))) throw badRequest("The photos changed meanwhile. Reopen the item and try again.");
    tx(db, () => b.ids.forEach((id, n) => db.prepare("UPDATE photos SET position = ? WHERE id = ? AND item_id = ?").run(n, id, i.id)));
    res.json({ photos: photosOf(db, i.id) });
  });

  /** "Suggest a description" from one photo, by the AI chosen in Settings. Nothing is saved until you use it. */
  /**
   * "Suggest from the photo" runs in the background: a local model can take minutes, longer than a request
   * may stay open (the app's own limit, and Cloudflare's 100 s through a tunnel), which showed as a bare 502.
   * POST starts it and answers 202 with a job id; GET /describe-jobs/:id tells how it went. Runs go one at a
   * time, in order (one CPU, and Ollama answers one request at a time anyway): a waiting run says how many are
   * ahead of it. Jobs live in memory: a finished one for 30 minutes, a running or waiting one for up to 3 hours
   * (Ollama may also be busy with other apps). At most 6 in line, and asking again for an item whose job hasn't
   * finished joins that job instead of queueing the photos a second time.
   * Once it runs, its calls to Ollama may still wait in the shared AI Queue behind other apps (ai/queue.ts):
   * GET then also tells how many requests are ahead there, and from which apps.
   */
  type Job = { owner: string; item: string; status: "running" | "done" | "failed"; stage: Stage | "queued"; result?: unknown; error?: { status: number; code: string; message: string }; at: number; started: number; expected: number | null; ticket: string;
    /** live progress: model calls done of the total, when the run itself began and when the last call ended */ progress?: Progress & { began: number; lastAt: number };
    /** "Confirm what the AI read" (1.11.0): the reading waiting for the owner, and how to go on */ reading?: Reading; answer?: (r: Reading | null) => void };
  /** how long a run waits for the owner to confirm the reading before it goes on as read */
  const CONFIRM_WAIT = 15 * 60_000;
  const jobs = new Map<string, Job>();
  const line: { id: string; run: () => Promise<void> }[] = [];   // waiting and running, in order; the first runs
  let busy = false;
  const next = () => {
    if (busy || !line.length) return;
    busy = true;
    const first = line[0]!;
    void first.run().finally(() => { line.shift(); busy = false; next(); });
  };
  const ahead = (id: string) => Math.max(0, line.findIndex((x) => x.id === id));
  const sweep = () => {
    const now = Date.now();
    for (const [k, j] of jobs) if (j.status === "running" ? j.started < now - 3 * 3600_000 : j.at < now - 30 * 60_000) jobs.delete(k);
  };
  r.post("/photos/:id/describe", aiLimit, (req, res) => {
    const db = getDb();
    const p = getPhoto(db, res, idParam(req, "id"));
    const b = parseBody(z.object({ lang: z.enum(["en", "pt"]).default("en"), hint: plain(200).default(""),
      known: z.object({ category: plain(60).default(""), country: plain(60).default(""), year: plain(30).default("") }).strict().default({ category: "", country: "", year: "" }) }).strict(), req.body ?? {});
    const i = getItem(db, res, p.item_id), c = getCollection(db, res, i.collection_id);
    sweep();
    // the same item again while its job runs or waits (a second press, or the window closed and opened): join
    // that job instead of sending the photos to the model a second time ("Try again" after it finished starts anew)
    const same = [...jobs.entries()].find(([, j]) => j.status === "running" && j.owner === me(res) && j.item === i.id);
    if (same) { res.status(202).json({ job: same[0], expected: same[1].expected, ahead: ahead(same[0]) }); return; }
    if (line.length >= 6) throw new HttpError(429, "ai_busy", "Six photos are already waiting for the AI. Try again when one has finished.");
    // the chosen photo first, then the item's others: different sides of the same item help the identification
    const others = db.prepare("SELECT * FROM photos WHERE item_id = ? AND id <> ? ORDER BY position, created_at LIMIT ?").all(p.item_id, p.id, MAX_AI_PHOTOS - 1) as unknown as PhotoRow[];
    const pics = [p, ...others].map((x) => ({ bytes: fs.readFileSync(photoPath(x.stored_name)), mime: x.mime }));
    const id = newId();
    const timing = describeTiming(db);
    const job: Job = { owner: me(res), item: i.id, status: "running", stage: "queued", at: Date.now(), started: Date.now(), expected: timing.expected, ticket: newTicket() };
    jobs.set(id, job);
    const where = ctx(req, res);
    // the collection's series names, so a suggestion reuses the one already in use ("Amadora BD", not "Amadora BD 34th")
    const knownSeries = (db.prepare("SELECT series, COUNT(*) AS n FROM items WHERE collection_id = ? AND series <> '' GROUP BY series ORDER BY n DESC LIMIT 100").all(c.id) as { series: string }[]).map((x) => x.series);
    line.push({ id, run: () => {
      const began = Date.now();
      job.stage = "looking";
      // the owner checks what the photo model read before the search, when turned on in Settings → AI (1.11.0)
      const confirm = getSetting(db, "confirm_reading")?.value === "1" ? (r: Reading) => new Promise<Reading | null>((done) => {
        const timer = setTimeout(() => { delete job.reading; delete job.answer; done(null); }, CONFIRM_WAIT);
        job.reading = r;
        job.answer = (x) => { clearTimeout(timer); delete job.reading; delete job.answer; done(x); };
      }) : undefined;
      return describeItem(db, settingsKey, pics, c.name, { ai: aiFetch ?? longFetch, page: pageFetch, picture: pictureFetch, ticket: job.ticket, knownSeries, lang: b.lang, owner: { hint: b.hint, ...b.known }, confirm, onStage: (s, p) => {
        job.stage = s;
        if (p) job.progress = { ...p, began, lastAt: p.done !== job.progress?.done ? Date.now() : job.progress?.lastAt ?? began };
      } }).then((out) => {
        recordAiRun(db, timing.key, Date.now() - began);   // its own run, not the wait in line
        // the run's trace goes to the log only (1.11.0): what was read, searched, matched, kept and dropped
        const { trace, ...result } = out;
        job.status = "done"; job.result = result; job.at = Date.now();
        // pages and fields on lines of their own (1.18.5): one long line was cut short in the log
        logInfo("research_pages", { itemId: i.id, requestId: where.requestId, pages: trace.pages.map((p) => ({ ...p, url: p.url.slice(0, 120) })) });
        logInfo("research_fields", { itemId: i.id, requestId: where.requestId, fields: trace.fields });
        logInfo("research_trace", { itemId: i.id, requestId: where.requestId, reading: trace.reading, country: trace.country, countryNote: trace.countryNote, queries: trace.queries, grounded: trace.grounded,
          chosen: trace.name, chosenFrom: trace.nameFrom, pictures: trace.pictures, lensUsed: trace.lensUsed, lensInPrompt: trace.lensInPrompt, keptSentences: trace.kept, droppedSentences: trace.dropped.map((d) => `${d.lang}: ${d.why} | ${d.sentence}`) });
        logSecurityEvent(db, "ai_description", where, { itemId: i.id, provider: out.provider, model: out.model, photos: pics.length, sources: out.suggestion.research?.sources ?? 0, imageSearch: out.suggestion.research?.imageSearch ?? "off" });
      }, (e) => {
        job.status = "failed"; job.at = Date.now();
        job.error = e instanceof HttpError ? { status: e.status, code: e.code, message: e.publicMessage } : { status: 500, code: "ai_error", message: "The AI couldn't describe the photo." };
        if (!(e instanceof HttpError)) logError("ai_describe_failed", e);
      });
    } });
    const n = ahead(id);
    next();
    res.status(202).json({ job: id, expected: timing.expected, ahead: n });
  });
  /** The owner's check of what the photo model read (1.11.0): corrected, or as read (`reading` null). */
  r.post("/describe-jobs/:id/reading", (req, res) => {
    const j = jobs.get(idParam(req, "id"));
    if (!j || j.owner !== me(res)) throw notFound();
    const b = parseBody(z.object({ reading: z.object({ category: plain(80), country: plain(60), inscriptions: z.array(plain(200)).max(12) }).strict().nullable() }).strict(), req.body ?? {});
    if (j.status !== "running" || !j.answer) throw new HttpError(409, "not_waiting", "This run isn't waiting for a check any more.");
    j.answer(b.reading);
    res.json({ ok: true });
  });
  r.get("/describe-jobs/:id", async (req, res) => {
    const j = jobs.get(idParam(req, "id"));
    if (!j || j.owner !== me(res)) throw notFound();
    if (j.status === "failed") { res.json({ status: "failed", error: j.error!.message, code: j.error!.code }); return; }
    if (j.status === "done") { res.json({ status: "done", ...(j.result as object) }); return; }
    // running here, but its Ollama call may be waiting in the shared AI Queue behind other apps
    const shared = j.stage !== "queued" ? await queuePosition(j.ticket, aiFetch ?? longFetch) : null;
    const p = j.progress;
    res.json({ status: "running", stage: j.stage, ...(j.stage === "confirming" && j.reading ? { reading: j.reading } : {}), ahead: j.stage === "queued" ? ahead(idParam(req, "id")) : 0, ...(shared ? { shared } : {}), seconds: Math.round((Date.now() - j.started) / 1000),
      expected: liveExpected(j, Date.now()), ...(p ? { step: { done: p.done, total: p.total, ...(p.page ? { page: p.page, pages: p.pages } : {}) } } : {}) });
  });

  // ---- across collections
  r.get("/wishlist", (_req, res) => {
    const db = getDb();
    const rows = db.prepare("SELECT i.* FROM items i JOIN collections c ON c.id = i.collection_id WHERE c.owner_id = ? AND i.wishlist = 1 ORDER BY i.created_at DESC LIMIT 2000").all(me(res)) as unknown as ItemRow[];
    const names = new Map((db.prepare("SELECT id, name FROM collections WHERE owner_id = ?").all(me(res)) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
    res.json({ items: many(db, rows).map((x) => ({ ...x, collectionName: names.get(x.collectionId) ?? "" })) });
  });
  r.get("/search", (req, res) => {
    const db = getDb();
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase().slice(0, 80) : "";
    if (!q) throw badRequest("Type something to search for.");
    const rows = (db.prepare("SELECT i.* FROM items i JOIN collections c ON c.id = i.collection_id WHERE c.owner_id = ? ORDER BY i.created_at DESC LIMIT 20000").all(me(res)) as unknown as ItemRow[])
      .filter((i) => `${i.name} ${i.category} ${i.area} ${i.description} ${i.notes} ${i.tags}`.toLowerCase().includes(q)).slice(0, 200);
    res.json({ items: many(db, rows) });
  });
  r.get("/stats", (_req, res) => {
    const db = getDb();
    const mine = me(res);
    // only your own: items through your collections
    const own = "collection_id IN (SELECT id FROM collections WHERE owner_id = ?)";
    const per = db.prepare(`SELECT c.id, c.name, COUNT(i.id) AS owned, COALESCE(SUM(i.price_cents), 0) AS spent FROM collections c
      LEFT JOIN items i ON i.collection_id = c.id AND i.wishlist = 0 WHERE c.owner_id = ? GROUP BY c.id ORDER BY owned DESC`).all(mine) as { id: string; name: string; owned: number; spent: number }[];
    const years = db.prepare(`SELECT substr(acquired_on, 1, 4) AS year, COUNT(*) AS n, COALESCE(SUM(price_cents), 0) AS spent FROM items
      WHERE ${own} AND wishlist = 0 AND acquired_on <> '' GROUP BY year ORDER BY year`).all(mine) as { year: string; n: number; spent: number }[];
    const how = db.prepare(`SELECT how, COUNT(*) AS n FROM items WHERE ${own} AND wishlist = 0 GROUP BY how ORDER BY n DESC`).all(mine) as { how: string; n: number }[];
    const totals = db.prepare(`SELECT SUM(wishlist = 0) AS owned, SUM(wishlist = 1) AS wished, COALESCE(SUM(CASE WHEN wishlist = 0 THEN price_cents END), 0) AS spent FROM items WHERE ${own}`).get(mine) as { owned: number | null; wished: number | null; spent: number };
    const photos = (db.prepare(`SELECT COUNT(*) AS n FROM photos WHERE item_id IN (SELECT id FROM items WHERE ${own})`).get(mine) as { n: number }).n;
    res.json({ owned: totals.owned ?? 0, wished: totals.wished ?? 0, spentCents: totals.spent, photos,
      perCollection: per.map((x) => ({ id: x.id, name: x.name, owned: x.owned, spentCents: x.spent })), perYear: years.map((y) => ({ year: y.year, owned: y.n, spentCents: y.spent })), how });
  });

  return r;
}
