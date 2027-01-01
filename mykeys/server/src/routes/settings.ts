import { Router } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";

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

  return r;
}
