/**
 * Vouchers: list (active, or used and expired), add, details with new offers, edit, reveal the code and PIN,
 * mark used or back in use, check offers now, delete. Every route is behind the session and CSRF middleware
 * (app.ts), and every query is scoped to the signed-in person: someone else's voucher is 404 [A01-2].
 */
import { Router, type Response } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { idParam, parseBody } from "../validation.js";
import { fetchableUrl, type OfferFetch } from "../vouchers/fetch.js";
import { checkOffers, recentOffers } from "../vouchers/offers.js";
import type { NotifyFetch } from "../vouchers/notify.js";
import { allowedLogoHost, discoverOffers, organisations, type LogoSource } from "../vouchers/organisations.js";
import { cleanName, fileType, fileView, MAX_FILE, MAX_PER_PERSON, MAX_PER_VOUCHER, type FileRow, type FileStore } from "../vouchers/files.js";
import { CODE_FORMATS, codeHint, isExpired, loadOwned, openCode, sealCode, view, type VoucherRow } from "../vouchers/store.js";

const MAX_VOUCHERS = 1000;
const plain = (max: number) => z.string().trim().max(max).regex(/^[^<>\u0000-\u0008\u000b-\u001f]*$/, "Use plain text.");
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date as YYYY-MM-DD.")
  .refine((d) => { const t = Date.parse(`${d}T00:00:00Z`); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; }, "That date doesn't exist.");
const cents = z.number().int().min(0).max(10_000_000_00);
/** A link someone opens: https or http only, never javascript: or data: [A05-3]. */
const webUrl = z.string().trim().max(500).refine((u) => u === "" || (() => { try { const p = new URL(u); return (p.protocol === "https:" || p.protocol === "http:") && !p.username && !p.password; } catch { return false; } })(), "Enter a web address starting with https://.");
const offersUrl = z.string().trim().max(500).refine((u) => u === "" || !!fetchableUrl(u), "Enter a public web address (https://…) of the offers page or feed.");
const secret = (max: number) => z.string().trim().max(max).regex(/^[^\u0000-\u001f\u007f]*$/, "Use letters, digits and symbols only.");

const fields = {
  organisation: plain(100).min(1, "Enter the organisation."),
  title: plain(120).default(""),
  website: webUrl.default(""),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Currencies are 3-letter codes like EUR.").default("EUR"),
  amount: cents.nullable().default(null),
  balance: cents.nullable().default(null),
  expiresOn: dateSchema.nullable().default(null),
  note: plain(2000).default(""),
  remind: z.boolean().default(true),
  offersUrl: offersUrl.default(""),
  offersKeywords: plain(300).default(""),
  codeFormat: z.enum(["", ...CODE_FORMATS]).default(""),
};
const createSchema = z.object({ ...fields, code: secret(200).default(""), pin: secret(50).default("") }).strict();
const editSchema = z.object({ ...fields, code: secret(200).optional(), pin: secret(50).optional() }).strict();

export function vouchersRouter(getDb: () => DB, settingsKey: Buffer, offerFetch?: OfferFetch, notifyFetch?: NotifyFetch, logos?: LogoSource, files?: FileStore): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const load = (db: DB, res: Response, id: string) => { const v = loadOwned(db, me(res), id); if (!v) throw notFound(); return v; };
  const filesOf = (db: DB, id: string) => db.prepare("SELECT * FROM voucher_files WHERE voucher_id = ? ORDER BY created_at").all(id) as unknown as FileRow[];
  const full = (db: DB, v: VoucherRow) => ({ ...view(v), offers: recentOffers(db, v.id), files: filesOf(db, v.id).map(fileView) });
  const balanceOk = (b: { amount: number | null; balance: number | null }) => {
    if (b.amount !== null && b.balance !== null && b.balance > b.amount) throw new HttpError(400, "bad_request", "The balance can't be more than the amount.");
  };

  /** Active (soonest expiry first, no date last) or the archive: used or expired (newest first). */
  r.get("/vouchers", (req, res) => {
    const archive = req.query.scope === "archive";
    const now = new Date();
    const rows = getDb().prepare("SELECT * FROM vouchers WHERE owner_id = ? ORDER BY expires_on IS NULL, expires_on, organisation COLLATE NOCASE").all(me(res)) as unknown as VoucherRow[];
    const list = rows.filter((v) => (v.status === "used" || isExpired(v, now)) === archive);
    if (archive) list.sort((a, b) => (b.used_at ?? Date.parse(b.expires_on ?? "0")) - (a.used_at ?? Date.parse(a.expires_on ?? "0")));
    res.json({ vouchers: list.slice(0, MAX_VOUCHERS).map((v) => view(v, now)) });
  });

  r.post("/vouchers", (req, res) => {
    const db = getDb();
    const b = parseBody(createSchema, req.body);
    balanceOk(b);
    if ((db.prepare("SELECT COUNT(*) AS n FROM vouchers WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_VOUCHERS)
      throw new HttpError(409, "too_many", "That's the most vouchers this app keeps. Delete old ones first.");
    const id = newId(), now = Date.now();
    db.prepare(`INSERT INTO vouchers (id, owner_id, organisation, title, website, currency, amount, balance, expires_on, code_enc, code_hint, code_format, pin_enc, note, remind, offers_url, offers_keywords, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, me(res), b.organisation, b.title, b.website, b.currency, b.amount, b.balance ?? b.amount, b.expiresOn,
      sealCode(settingsKey, id, "code", b.code), codeHint(b.code), b.code ? b.codeFormat : "", sealCode(settingsKey, id, "pin", b.pin), b.note, b.remind ? 1 : 0, b.offersUrl, b.offersKeywords, now, now);
    logSecurityEvent(db, "voucher_added", ctx(req, res), { voucherId: id });
    res.status(201).json({ voucher: full(db, load(db, res, id)) });
  });

  r.get("/vouchers/:id", (req, res) => {
    const db = getDb();
    res.json({ voucher: full(db, load(db, res, idParam(req, "id"))) });
  });

  /** The code and PIN, only on request (POST: never cached, CSRF-checked), at most 60 times in 10 minutes. */
  r.post("/vouchers/:id/reveal", rateLimit("voucher-reveal", 60, 10 * 60_000), (req, res) => {
    const db = getDb();
    const v = load(db, res, idParam(req, "id"));
    logSecurityEvent(db, "voucher_revealed", ctx(req, res), { voucherId: v.id });
    res.json({ code: openCode(settingsKey, v.id, "code", v.code_enc), pin: openCode(settingsKey, v.id, "pin", v.pin_enc) });
  });

  /** Edit everything. code/pin left out = kept; "" = removed. A new offers address starts over. */
  r.put("/vouchers/:id", (req, res) => {
    const db = getDb();
    const v = load(db, res, idParam(req, "id"));
    const b = parseBody(editSchema, req.body);
    balanceOk(b);
    const code = b.code === undefined ? null : b.code;
    db.prepare(`UPDATE vouchers SET organisation = ?, title = ?, website = ?, currency = ?, amount = ?, balance = ?, expires_on = ?, note = ?, remind = ?, offers_url = ?, offers_keywords = ?,
      code_enc = ?, code_hint = ?, code_format = ?, pin_enc = ?, offers_error = CASE WHEN offers_url = ? THEN offers_error ELSE '' END, offers_checked_at = CASE WHEN offers_url = ? THEN offers_checked_at ELSE NULL END, updated_at = ? WHERE id = ? AND owner_id = ?`)
      .run(b.organisation, b.title, b.website, b.currency, b.amount, b.balance, b.expiresOn, b.note, b.remind ? 1 : 0, b.offersUrl, b.offersKeywords,
        code === null ? v.code_enc : sealCode(settingsKey, v.id, "code", code), code === null ? v.code_hint : codeHint(code),
        code === null ? (req.body?.codeFormat === undefined ? v.code_format : b.codeFormat) : code ? b.codeFormat : "",
        b.pin === undefined ? v.pin_enc : sealCode(settingsKey, v.id, "pin", b.pin), b.offersUrl, b.offersUrl, Date.now(), v.id, me(res));
    if (b.offersUrl !== v.offers_url) db.prepare("DELETE FROM voucher_offers WHERE voucher_id = ?").run(v.id);
    logSecurityEvent(db, "voucher_edited", ctx(req, res), { voucherId: v.id });
    res.json({ voucher: full(db, load(db, res, v.id)) });
  });

  /** Quick changes from the voucher's page: what's left on it, used / back in use, reminders on or off. */
  r.patch("/vouchers/:id", (req, res) => {
    const db = getDb();
    const v = load(db, res, idParam(req, "id"));
    const b = parseBody(z.object({ balance: cents.nullable().optional(), status: z.enum(["active", "used"]).optional(), remind: z.boolean().optional() }).strict(), req.body);
    const balance = b.balance === undefined ? v.balance : b.balance;
    balanceOk({ amount: v.amount, balance });
    const status = b.status ?? v.status;
    db.prepare("UPDATE vouchers SET balance = ?, status = ?, used_at = ?, remind = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
      .run(balance, status, status === "used" ? (v.used_at ?? Date.now()) : null, b.remind === undefined ? v.remind : b.remind ? 1 : 0, Date.now(), v.id, me(res));
    res.json({ voucher: full(db, load(db, res, v.id)) });
  });

  r.post("/vouchers/:id/offers/check", rateLimit("offers-check", 30, 60 * 60_000), async (req, res) => {
    const db = getDb();
    const v = load(db, res, idParam(req, "id"));
    if (!v.offers_url) throw new HttpError(409, "no_offers_url", "Add the address of an offers page or feed first.");
    const result = await checkOffers(db, { settingsKey, offerFetch, notifyFetch }, v);
    res.json({ found: result.found.length, error: result.error, voucher: full(db, load(db, res, v.id)) });
  });

  // ---- photos and PDFs of a voucher (vouchers/files.ts)
  const needFiles = () => { if (!files) throw new HttpError(503, "unavailable", "Files can't be stored right now."); return files; };
  const fileParam = (req: { params: Record<string, unknown> }) => {
    const id = String(req.params.fileId ?? "");
    if (!/^[0-9a-f-]{36}$/.test(id)) throw notFound();
    return id;
  };

  /** Upload one file: the raw bytes as the body (app.ts lets 10 MB through on this route only), its name in ?name=. */
  r.post("/vouchers/:id/files", rateLimit("file-upload", 60, 10 * 60_000), (req, res) => {
    const store = needFiles();
    const db = getDb();
    const v = load(db, res, idParam(req, "id"));
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!bytes.length) throw new HttpError(400, "bad_request", "Choose a photo or PDF.");
    if (bytes.length > MAX_FILE) throw new HttpError(413, "too_large", "Files can be at most 10 MB.");
    const type = fileType(bytes);
    if (!type) throw new HttpError(415, "unsupported", "Only photos (JPEG, PNG, WebP, GIF) and PDFs can be added.");
    const name = cleanName(String(req.query.name ?? ""));
    const count = (db.prepare("SELECT COUNT(*) AS n FROM voucher_files WHERE voucher_id = ?").get(v.id) as { n: number }).n;
    if (count >= MAX_PER_VOUCHER) throw new HttpError(409, "too_many", "A voucher can have at most 10 files.");
    const used = (db.prepare("SELECT COALESCE(SUM(f.size), 0) AS n FROM voucher_files f JOIN vouchers v ON v.id = f.voucher_id WHERE v.owner_id = ?").get(me(res)) as { n: number }).n;
    if (used + bytes.length > MAX_PER_PERSON) throw new HttpError(409, "too_much", "You've used all the space for files (300 MB). Remove old ones first.");
    const id = newId(), now = Date.now();
    store.write(v.id, id, bytes); // file first: a crash before the row leaves only a file that sweep() removes
    db.prepare("INSERT INTO voucher_files (id, voucher_id, type, name, size, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, v.id, type, name, bytes.length, now);
    db.prepare("UPDATE vouchers SET updated_at = ? WHERE id = ?").run(now, v.id);
    logSecurityEvent(db, "voucher_file_added", ctx(req, res), { voucherId: v.id, fileId: id, type, size: bytes.length });
    res.status(201).json({ file: fileView({ id, voucher_id: v.id, type, name, size: bytes.length, created_at: now }) });
  });

  /** A file, decrypted: photos shown in the page, PDFs downloaded; sandboxed either way. */
  r.get("/vouchers/:id/files/:fileId", rateLimit("file-view", 600, 10 * 60_000), (req, res) => {
    const store = needFiles();
    const db = getDb();
    const v = load(db, res, idParam(req, "id"));
    const f = db.prepare("SELECT * FROM voucher_files WHERE id = ? AND voucher_id = ?").get(fileParam(req), v.id) as unknown as FileRow | undefined;
    if (!f) throw notFound();
    let bytes: Buffer;
    try { bytes = store.read(v.id, f.id); } catch { throw new HttpError(410, "gone", "This file can't be opened any more."); }
    const pdf = f.type === "application/pdf";
    const fallback = pdf ? "voucher.pdf" : "voucher";
    res.setHeader("Content-Type", f.type);
    res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    res.setHeader("Content-Disposition", `${pdf || req.query.download === "1" ? "attachment" : "inline"}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(f.name || fallback)}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.end(bytes);
  });

  r.delete("/vouchers/:id/files/:fileId", (req, res) => {
    const store = needFiles();
    const db = getDb();
    const v = load(db, res, idParam(req, "id"));
    const id = fileParam(req);
    const done = db.prepare("DELETE FROM voucher_files WHERE id = ? AND voucher_id = ?").run(id, v.id);
    if (!done.changes) throw notFound();
    store.remove(id);
    logSecurityEvent(db, "voucher_file_removed", ctx(req, res), { voucherId: v.id, fileId: id });
    res.json({ ok: true });
  });

  /** Organisations for the picker: the person's own first, then the ones MyVouchers knows. */
  r.get("/organisations", (_req, res) => { res.json({ organisations: organisations(getDb(), me(res)) }); });

  /** Look for an offers feed (or page) on a website, from the Umbrel; same fetch checks as offers [A01-4]. */
  r.post("/organisations/discover", rateLimit("offers-discover", 30, 10 * 60_000), async (req, res) => {
    const b = parseBody(z.object({ website: offersUrl.refine((u) => u !== "", "Enter the website first.") }).strict(), req.body);
    const found = await discoverOffers(b.website, offerFetch);
    res.json(found ?? { offersUrl: "", kind: null });
  });

  /** An organisation's logo, only for its vouchers' websites and the known organisations. */
  r.get("/logos/:host", rateLimit("logos", 300, 60_000), async (req, res) => {
    const host = String(req.params.host ?? "").toLowerCase();
    if (!/^[a-z0-9.-]{4,253}$/.test(host) || !logos || !allowedLogoHost(getDb(), me(res), host)) throw notFound();
    const logo = await logos(host);
    if (!logo) throw notFound();
    res.setHeader("Content-Type", logo.type);
    res.setHeader("Cache-Control", "private, max-age=604800");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.end(logo.bytes);
  });

  r.delete("/vouchers/:id", (req, res) => {
    const db = getDb();
    const v = load(db, res, idParam(req, "id"));
    const gone = filesOf(db, v.id);
    db.prepare("DELETE FROM vouchers WHERE id = ? AND owner_id = ?").run(v.id, me(res));
    for (const f of gone) files?.remove(f.id);
    logSecurityEvent(db, "delete", ctx(req, res), { voucherId: v.id });
    res.json({ ok: true });
  });

  return r;
}
