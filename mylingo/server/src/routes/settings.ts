import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";

import { chatView } from "./chats.js";
import { savedProfile } from "./me.js";
import { wordView, type WordRow } from "./words.js";

export function settingsRouter(getDb: () => DB): Router {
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
    const id = res.locals.userId as string;
    const chats = db.prepare("SELECT * FROM chats WHERE owner_id = ? ORDER BY created_at").all(id) as unknown as Parameters<typeof chatView>[1][];
    const data = {
      exportedAt: new Date().toISOString(),
      profile: savedProfile(db, id),
      conversations: chats.map((c) => chatView(db, c)),
      words: (db.prepare("SELECT * FROM words WHERE owner_id = ? ORDER BY created_at").all(id) as unknown as WordRow[]).map(wordView),
      roleplays: (db.prepare("SELECT title, situation, ai_role, goals FROM scenarios WHERE owner_id = ? ORDER BY created_at").all(id) as { title: string; situation: string; ai_role: string; goals: string }[]).map((x) => ({ title: x.title, situation: x.situation, aiRole: x.ai_role, goals: JSON.parse(x.goals) as string[] })),
      days: db.prepare("SELECT day, messages, reviews FROM activity WHERE owner_id = ? ORDER BY day").all(id),
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="mylingo-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    tx(db, () => {
      for (const sql of ["DELETE FROM chats WHERE owner_id = ?", "DELETE FROM words WHERE owner_id = ?", "DELETE FROM scenarios WHERE owner_id = ?", "DELETE FROM activity WHERE owner_id = ?"]) db.prepare(sql).run(res.locals.userId);
      db.prepare("DELETE FROM profiles WHERE user_id = ?").run(res.locals.userId);
    });
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
