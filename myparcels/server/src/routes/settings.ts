import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { activeProvider, makeTracker, PROVIDERS, readSettings, removeKey, saveChecking, saveKey, setProvider, type Provider } from "../settings.js";
import { defaultTrackerFactory } from "../settings.js";
import type { TrackFetch } from "../track/seventeen.js";
import { pagination, parseBody } from "../validation.js";
import { checkNtfyServer, checkWebhook, DEFAULT_NTFY, readNotify, saveNotify, sendNote, TOPIC_RE, type NotifyFetch } from "../notify.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";

// tracking-service keys: letters, digits, dash, underscore (both services show one long token)
const keyField = z.string().trim().regex(/^[A-Za-z0-9_-]{16,200}$/, "That doesn't look like an API key (letters and digits).");
const providerParam = (v: unknown): Provider => {
  if (typeof v !== "string" || !(PROVIDERS as readonly string[]).includes(v)) throw new HttpError(404, "not_found", "Not found.");
  return v as Provider;
};

export function settingsRouter(getDb: () => DB, settingsKey: Buffer, trackBases: { track: string; pkge: string } | string, fetcher?: TrackFetch, notifyFetch?: NotifyFetch): Router {
  const r = Router();
  const testLimit = rateLimit("track-test", 10, 60 * 60_000);
  // the tracking service, its key and how often it checks are the same for everyone: an admin sets them
  const admin = requireAdmin(getDb);
  const bases = typeof trackBases === "string" ? { track: trackBases, pkge: "https://api.pkge.net/v1" } : trackBases;

  r.get("/settings", (_req, res) => {
    res.json(readSettings(getDb()));
  });

  /** Which tracking service to use. Packages on the way are added to the new one at the next check. */
  r.put("/settings/provider", admin, requireRecentAuth, (req, res) => {
    const db = getDb();
    const { provider } = parseBody(z.object({ provider: z.enum(PROVIDERS) }).strict(), req.body);
    const before = activeProvider(db);
    setProvider(db, provider);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["track_provider"], provider, changed: before !== provider });
    res.json({ ok: true, ...readSettings(db) });
  });

  r.put("/settings/keys/:provider", admin, requireRecentAuth, (req, res) => {
    const db = getDb();
    const provider = providerParam(req.params.provider);
    const { key } = parseBody(z.object({ key: keyField }).strict(), req.body);
    saveKey(db, settingsKey, provider, key);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [`${provider}_api_key`] });
    res.json({ ok: true, ...readSettings(db) });
  });

  r.delete("/settings/keys/:provider", admin, requireRecentAuth, (req, res) => {
    const db = getDb();
    const provider = providerParam(req.params.provider);
    removeKey(db, provider);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: [`${provider}_api_key_removed`] });
    res.json({ ok: true, ...readSettings(db) });
  });

  /** Checks a key before saving it, with a request that uses none of your quota. */
  r.post("/settings/keys/:provider/test", admin, testLimit, async (req, res) => {
    const provider = providerParam(req.params.provider);
    const { key } = parseBody(z.object({ key: keyField }).strict(), req.body);
    res.json({ ok: true, quota: await makeTracker(provider, key, bases, fetcher).quota() });
  });

  r.get("/settings/track-quota", testLimit, async (_req, res) => {
    const db = getDb();
    if (!readSettings(db).trackKeySet) return res.json({ quota: null });
    res.json({ quota: await defaultTrackerFactory(settingsKey, bases, fetcher)(db).quota() });
  });

  r.put("/settings/checking", admin, (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ checkEveryHours: z.number().int().min(2).max(48), autoCheck: z.boolean() }).strict(), req.body);
    saveChecking(db, b.checkEveryHours, b.autoCheck);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["check_every_hours", "auto_check"], hours: b.checkEveryHours, auto: b.autoCheck });
    res.json({ ok: true, ...readSettings(db) });
  });

  // The address the app is published at (e.g. a Cloudflare tunnel), and whether local opens go there.
  // ---- phone notifications: ntfy and/or a Home Assistant webhook
  r.get("/settings/notifications", (_req, res) => { res.json(readNotify(getDb(), res.locals.userId)); });
  /** Where notifications go decides who reads them: needs the password again. */
  r.put("/settings/notifications", requireRecentAuth, async (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      ntfyServer: z.string().max(300),
      ntfyTopic: z.string().trim().max(64).refine((t) => t === "" || TOPIC_RE.test(t), "Topics use letters, digits, - and _ only (up to 64)."),
      ntfyToken: z.string().trim().regex(/^tk_[A-Za-z0-9]{10,100}$/, "ntfy access tokens start with tk_.").nullable().optional(),
      haWebhook: z.string().trim().max(400).nullable().optional(),
      lang: z.enum(["en", "pt"]),
    }).strict(), req.body);
    const server = await checkNtfyServer(b.ntfyServer || DEFAULT_NTFY);
    const webhook = b.haWebhook ? await checkWebhook(b.haWebhook) : b.haWebhook;
    saveNotify(db, settingsKey, res.locals.userId, { ntfyServer: server, ntfyTopic: b.ntfyTopic, lang: b.lang, ntfyToken: b.ntfyToken, haWebhook: webhook });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["notifications", ...(b.ntfyToken !== undefined ? ["ntfy_token"] : []), ...(b.haWebhook !== undefined ? ["ha_webhook"] : [])] });
    res.json(readNotify(db, res.locals.userId));
  });
  r.post("/settings/notifications/test", rateLimit("notify-test", 10, 10 * 60_000), async (_req, res) => {
    const owner = res.locals.userId as string;
    const db = getDb();
    const pt = readNotify(db, owner).lang === "pt";
    const n = await sendNote(db, settingsKey, owner, { title: "MyParcels", message: pt ? "As notificações funcionam. Vai recebê-las quando uma encomenda mudar." : "Notifications work. You'll get them when a package changes.", tags: ["package"] }, notifyFetch, true);
    res.json({ sent: n });
  });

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

  // Everything the app holds about your packages, as JSON (personal data portability).
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const data = {
      exportedAt: new Date().toISOString(),
      parcels: db.prepare("SELECT id, number, carrier_name, name, shop, postcode, status, sub_status, last_event_at, last_event_text, last_event_place, eta_from, eta_to, events_json, created_at, checked_at, delivered_at, received_at FROM parcels WHERE owner_id = ?").all(res.locals.userId),
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="myparcels-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    tx(db, () => { db.prepare("DELETE FROM parcels WHERE owner_id = ?").run(res.locals.userId); });
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
