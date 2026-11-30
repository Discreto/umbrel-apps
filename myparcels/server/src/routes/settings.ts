import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { requireRecentAuth } from "../security/auth.js";
import { readSettings, removeTrackKey, saveChecking, saveTrackKey } from "../settings.js";
import { SeventeenTrack, type TrackFetch } from "../track/seventeen.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";

// 17TRACK keys: letters and digits (their dashboard shows one long token)
const keyField = z.string().trim().regex(/^[A-Za-z0-9_-]{16,200}$/, "That doesn't look like a 17TRACK API key.");

export function settingsRouter(getDb: () => DB, settingsKey: Buffer, trackBase: string, fetcher?: TrackFetch): Router {
  const r = Router();
  const testLimit = rateLimit("track-test", 10, 60 * 60_000);

  r.get("/settings", (_req, res) => {
    res.json(readSettings(getDb()));
  });

  r.put("/settings/track-key", requireRecentAuth, (req, res) => {
    const db = getDb();
    const { key } = parseBody(z.object({ key: keyField }).strict(), req.body);
    saveTrackKey(db, settingsKey, key);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["track_api_key"] });
    res.json({ ok: true, ...readSettings(db) });
  });

  r.delete("/settings/track-key", requireRecentAuth, (req, res) => {
    const db = getDb();
    removeTrackKey(db);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["track_api_key_removed"] });
    res.json({ ok: true, ...readSettings(db) });
  });

  /** Checks a key before saving it, by asking 17TRACK for the quota (costs nothing). */
  r.post("/settings/track-key/test", testLimit, async (req, res) => {
    const { key } = parseBody(z.object({ key: keyField }).strict(), req.body);
    const quota = await new SeventeenTrack(key, trackBase, fetcher).quota();
    res.json({ ok: true, quota });
  });

  r.get("/settings/track-quota", testLimit, async (_req, res) => {
    const db = getDb();
    const s = readSettings(db);
    if (!s.trackKeySet) return res.json({ quota: null });
    const { defaultTrackerFactory } = await import("../settings.js");
    res.json({ quota: await defaultTrackerFactory(settingsKey, trackBase, fetcher)(db).quota() });
  });

  r.put("/settings/checking", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ checkEveryHours: z.number().int().min(2).max(48), autoCheck: z.boolean() }).strict(), req.body);
    saveChecking(db, b.checkEveryHours, b.autoCheck);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["check_every_hours", "auto_check"], hours: b.checkEveryHours, auto: b.autoCheck });
    res.json({ ok: true, ...readSettings(db) });
  });

  // The address the app is published at (e.g. a Cloudflare tunnel), and whether local opens go there.
  r.get("/settings/public-address", (_req, res) => {
    res.json(readPublicAddress(getDb()));
  });
  r.put("/settings/public-address", requireRecentAuth, (req, res) => {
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
    const rows = getDb()
      .prepare("SELECT ts, event, ip, request_id, detail FROM security_events ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(limit, offset) as { ts: number; event: string; ip: string; request_id: string; detail: string }[];
    res.json({ events: rows.map((e) => ({ ts: e.ts, event: e.event, ip: e.ip, requestId: e.request_id, detail: JSON.parse(e.detail) })) });
  });

  // Everything the app holds about your packages, as JSON (personal data portability).
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const data = {
      exportedAt: new Date().toISOString(),
      parcels: db.prepare("SELECT id, number, carrier_name, name, shop, postcode, status, sub_status, last_event_at, last_event_text, last_event_place, eta_from, eta_to, events_json, created_at, checked_at, delivered_at, received_at FROM parcels").all(),
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="myparcels-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    tx(db, () => { db.exec("DELETE FROM parcels;"); });
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
