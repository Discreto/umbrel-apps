/** The keys page's routes. Admins only, and every change needs a recent password: a key can cost money [A01-1, A06-4]. */
import { Router } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { dropOffer, keyFits, overview, removeEverything, removeKey, saveKey, setAllowed, tryKey, useOffer } from "../keys.js";
import { requireAdmin, requireRecentAuth } from "../security/auth.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { appOf, appsFor, serviceOf } from "../shared/services.js";
import { parseBody } from "../validation.js";

const none = z.object({}).strict();

export function keysRouter(getDb: () => DB, settingsKey: Buffer, fetcher: typeof fetch = fetch): Router {
  const r = Router(), admin = requireAdmin(getDb), tries = rateLimit("try-key", 30, 10 * 60_000);
  const service = (v: unknown) => { const s = serviceOf(v); if (!s) throw notFound(); return s; };
  /** an app that can use the service, or 404 */
  const pair = (p: Record<string, unknown>) => { const s = service(p.service), a = appOf(p.app); if (!a || !appsFor(s.id).includes(a)) throw notFound(); return { s, a }; };

  r.get("/keys", admin, (_req, res) => { res.json(overview(getDb())); });
  r.put("/keys/:service", admin, requireRecentAuth, tries, async (req, res) => {
    const db = getDb(), s = service(req.params.service), b = parseBody(z.object({ key: z.string().trim().max(400) }).strict(), req.body);
    if (!keyFits(s.id, b.key)) throw new HttpError(400, "bad_request", s.shape);
    await tryKey(s.id, b.key, fetcher);
    saveKey(db, settingsKey, s.id, b.key);
    logSecurityEvent(db, "key_saved", ctx(req, res), { service: s.id });
    res.json(overview(db));
  });
  r.delete("/keys/:service", admin, requireRecentAuth, (req, res) => {
    const db = getDb(), s = service(req.params.service);
    removeKey(db, s.id);
    logSecurityEvent(db, "key_removed", ctx(req, res), { service: s.id });
    res.json(overview(db));
  });
  r.put("/keys/:service/apps/:app", admin, requireRecentAuth, (req, res) => {
    const db = getDb(), { s, a } = pair(req.params), b = parseBody(z.object({ allowed: z.boolean() }).strict(), req.body);
    setAllowed(db, s.id, a.id, b.allowed);
    logSecurityEvent(db, "access_changed", ctx(req, res), { service: s.id, app: a.id, allowed: b.allowed });
    res.json(overview(db));
  });
  r.post("/found/:service/:app/use", admin, requireRecentAuth, (req, res) => {
    const db = getDb(), { s, a } = pair(req.params);
    parseBody(none, req.body);
    useOffer(db, settingsKey, s.id, a.id);
    logSecurityEvent(db, "key_saved", ctx(req, res), { service: s.id, from: a.id });
    res.json(overview(db));
  });
  r.post("/found/:service/:app/drop", admin, requireRecentAuth, (req, res) => {
    const db = getDb(), { s, a } = pair(req.params);
    parseBody(none, req.body);
    dropOffer(db, s.id, a.id);
    logSecurityEvent(db, "key_dropped", ctx(req, res), { service: s.id, from: a.id });
    res.json(overview(db));
  });
  r.post("/data/delete-all", admin, requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    removeEverything(db);
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json(overview(db));
  });
  return r;
}
