import { Router } from "express";
import { z } from "zod";
import type { AudioStore } from "../audio.js";
import { tx, type DB } from "../db.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";

import { songView, type SongRow } from "./songs.js";
import { itemsOf, type SetlistRow } from "./setlists.js";

export function settingsRouter(getDb: () => DB, store: AudioStore): Router {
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

  // Everything you keep here, as JSON (personal data portability): password first.
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const songs = (db.prepare("SELECT * FROM songs WHERE owner_id = ? ORDER BY title COLLATE NOCASE").all(res.locals.userId) as unknown as SongRow[]).map(songView);
    const lists = db.prepare("SELECT * FROM setlists WHERE owner_id = ? ORDER BY created_at").all(res.locals.userId) as unknown as SetlistRow[];
    const data = {
      exportedAt: new Date().toISOString(),
      songs,
      setlists: lists.map((l) => ({ name: l.name, date: l.gig_date, note: l.note, items: itemsOf(db, l.id).map((i) => (i.song ? { songId: i.song.id, title: i.song.title } : { breakMinutes: i.breakMinutes })) })),
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="mysongs-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    const files = db.prepare("SELECT audio_id FROM songs WHERE owner_id = ? AND audio_id IS NOT NULL").all(res.locals.userId) as { audio_id: string }[];
    tx(db, () => {
      db.prepare("DELETE FROM setlists WHERE owner_id = ?").run(res.locals.userId);
      db.prepare("DELETE FROM songs WHERE owner_id = ?").run(res.locals.userId);
    });
    for (const f of files) store.remove(f.audio_id);
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
