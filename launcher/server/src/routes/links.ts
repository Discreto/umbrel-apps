/**
 * Tiles: a name and an https link per app, in your order. Behind app auth and CSRF; links must be plain
 * http(s) URLs (no javascript:, data: or credentials), text is length-capped and stored as data only.
 */
import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { badRequest, ctx, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { idParam, parseBody } from "../validation.js";
import { CATALOGUE, ICONS, markSeen, readCatalogueState, setAutoAdd } from "../catalogue.js";

const text = (max: number) => z.string().trim().max(max).refine((s) => ![...s].some((c) => c < " " || c === "<" || c === ">"), "Use plain text.");
/** The URL as typed ("app.example.com" becomes https://), or null when it isn't a plain http(s) link. */
export function cleanLink(raw: string): string | null {
  const s = raw.trim();
  if (!s || s.length > 500) return null;
  let u: URL;
  try { u = new URL(s.includes("://") ? s : `https://${s}`); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || !u.hostname) return null;
  return u.toString();
}
const linkInput = z.object({ name: text(60).pipe(z.string().min(1, "Give the tile a name.")), url: z.string().max(500), note: text(120).default(""), icon: z.enum(ICONS as unknown as [string, ...string[]]).default("") }).strict();
const linkUpdate = linkInput.partial().strict();

interface LinkRow { id: string; name: string; url: string; note: string; icon: string; position: number; created_at: number }
const view = (l: LinkRow) => ({ id: l.id, name: l.name, url: l.url, note: l.note, icon: l.icon, position: l.position });

export function linksRouter(getDb: () => DB): Router {
  const r = Router();
  const get = (db: DB, id: string) => { const l = db.prepare("SELECT * FROM links WHERE id = ?").get(id) as LinkRow | undefined; if (!l) throw notFound(); return l; };

  r.get("/links", (_req, res) => {
    res.json({ links: (getDb().prepare("SELECT * FROM links ORDER BY position, created_at LIMIT 200").all() as unknown as LinkRow[]).map(view) });
  });

  /** The known apps, which were added automatically before, and whether new ones are added automatically. */
  r.get("/catalogue", (_req, res) => {
    res.json({ apps: CATALOGUE, ...readCatalogueState(getDb()) });
  });
  /** The browser added (or found) these known apps: don't add them automatically again. */
  r.post("/catalogue/seen", (req, res) => {
    const { subs } = parseBody(z.object({ subs: z.array(z.string().max(40)).max(50) }).strict(), req.body);
    markSeen(getDb(), subs);
    res.json({ ok: true });
  });
  r.put("/catalogue/auto-add", (req, res) => {
    const db = getDb();
    const { autoAdd } = parseBody(z.object({ autoAdd: z.boolean() }).strict(), req.body);
    setAutoAdd(db, autoAdd);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["auto_add"], autoAdd });
    res.json({ ok: true });
  });

  r.post("/links", (req, res) => {
    const db = getDb();
    const b = parseBody(linkInput, req.body);
    const url = cleanLink(b.url);
    if (!url) throw badRequest("Enter a web address like https://app.example.com.");
    const count = (db.prepare("SELECT COUNT(*) AS n FROM links").get() as { n: number }).n;
    if (count >= 200) throw badRequest("That's a lot of tiles: remove some first.");
    if (db.prepare("SELECT 1 FROM links WHERE url = ?").get(url)) throw badRequest("There's already a tile for this address.");
    const id = newId();
    const max = (db.prepare("SELECT COALESCE(MAX(position), -1) AS m FROM links").get() as { m: number }).m;
    db.prepare("INSERT INTO links (id, name, url, note, icon, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, b.name, url, b.note, b.icon, max + 1, Date.now());
    logSecurityEvent(db, "link_added", ctx(req, res), { linkId: id });
    res.status(201).json({ link: view(get(db, id)) });
  });

  r.patch("/links/:id", (req, res) => {
    const db = getDb();
    const l = get(db, idParam(req, "id"));
    const b = parseBody(linkUpdate, req.body);
    const url = b.url === undefined ? l.url : cleanLink(b.url);
    if (!url) throw badRequest("Enter a web address like https://app.example.com.");
    db.prepare("UPDATE links SET name = ?, url = ?, note = ?, icon = ? WHERE id = ?").run(b.name ?? l.name, url, b.note ?? l.note, b.icon ?? l.icon, l.id);
    res.json({ link: view(get(db, l.id)) });
  });

  /** New order: every tile id once. */
  r.put("/links-order", (req, res) => {
    const db = getDb();
    const { ids } = parseBody(z.object({ ids: z.array(z.string().max(64)).max(200) }).strict(), req.body);
    const all = (db.prepare("SELECT id FROM links").all() as { id: string }[]).map((x) => x.id);
    if (ids.length !== all.length || new Set(ids).size !== ids.length || ids.some((id) => !all.includes(id))) throw badRequest("Send every tile once.");
    tx(db, () => { ids.forEach((id, i) => db.prepare("UPDATE links SET position = ? WHERE id = ?").run(i, id)); });
    res.json({ ok: true });
  });

  r.delete("/links/:id", (req, res) => {
    const db = getDb();
    const l = get(db, idParam(req, "id"));
    db.prepare("DELETE FROM links WHERE id = ?").run(l.id);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "link", linkId: l.id });
    res.json({ ok: true });
  });

  return r;
}
