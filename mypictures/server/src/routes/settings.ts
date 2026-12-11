import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { folderMap } from "../access.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";
import fs from "node:fs";
import path from "node:path";

export function settingsRouter(getDb: () => DB, dataDir: string): Router {
  const r = Router();

  // The address the app is published at (e.g. a Cloudflare tunnel), and whether local opens go there.
  r.get("/settings/public-address", (_req, res) => {
    res.json(readPublicAddress(getDb()));
  });
  r.put("/settings/public-address", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ url: z.string().max(300), redirect: z.boolean() }).strict(), req.body);
    const url = cleanPublicAddress(b.url);
    if (url === null) throw new HttpError(400, "bad_request", "Enter an https address like https://app.example.com (no path).");
    savePublicAddress(db, url, b.redirect);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["public_address", "public_address_redirect"], redirect: !!url && b.redirect });
    res.json(readPublicAddress(db));
  });

  r.get("/security/events", (req, res) => {
    const { limit, offset } = pagination(req);
    // admins see everyone's sign-in activity; everyone else sees their own [A01-2]
    const mine = isAdmin(res) ? null : (res.locals.userId as string);
    const rows = getDb()
      .prepare("SELECT ts, event, ip, request_id, detail FROM security_events WHERE (? IS NULL OR user_id = ?) ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(mine, mine, limit, offset) as { ts: number; event: string; ip: string; request_id: string; detail: string }[];
    res.json({ events: rows.map((e) => ({ ts: e.ts, event: e.event, ip: e.ip, requestId: e.request_id, detail: JSON.parse(e.detail) })) });
  });

  // Everything of yours the app holds, as JSON (personal data portability).
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const me = String(res.locals.userId);
    const inFolder = folderMap(db, me);
    const data = {
      exportedAt: new Date().toISOString(),
      photos: (db.prepare("SELECT id, mime, size, width, height, taken_at, uploaded_at, original_name, caption, kind, duration FROM photos WHERE owner_id = ? ORDER BY uploaded_at").all(me) as { id: string }[])
        .map((p) => ({ ...p, folder_ids: inFolder.get(p.id) ?? [] })),
      folders: db.prepare("SELECT id, parent_id, name, created_at FROM folders WHERE owner_id = ? ORDER BY name").all(me),
      links: db.prepare("SELECT id, title, allow_download, expires_at, created_at, revoked_at, views FROM share_links WHERE owner_id = ?").all(me),
      note: "Photos themselves are in the app's data folder (photos/) on your Umbrel, included in Umbrel backups.",
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="mypictures-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    const me = String(res.locals.userId);
    const names = (db.prepare("SELECT stored_name, thumb_name FROM photos WHERE owner_id = ?").all(me) as { stored_name: string; thumb_name: string | null }[]).flatMap((x) => [x.stored_name, x.thumb_name]);
    tx(db, () => { db.prepare("DELETE FROM photos WHERE owner_id = ?").run(me); db.prepare("DELETE FROM share_links WHERE owner_id = ?").run(me); db.prepare("DELETE FROM folders WHERE owner_id = ?").run(me); });
    for (const n of names) if (n && /^[0-9a-f]{32}\.bin$/.test(n)) { try { fs.unlinkSync(path.join(dataDir, "photos", n)); } catch { /* already gone */ } }
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
