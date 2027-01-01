import { sweepCovers } from "../trips/covers.js";
import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";
import { checkNtfyServer, sendNote, TOPIC_RE, type NotifyFetch } from "../flights/notify.js";
import { checkFlightKey, type FlightFetch } from "../flights/aerodatabox.js";
import { myKeysState, sharedHint, type MyKeysLink } from "../mykeys/client.js";
import { MAP_STYLES } from "./tiles.js";
import { countCall, readKey, readSettings, refuseWhenManaged, saveAutoCheck, saveKey, saveNtfyToken, saveMaps, readMaps, saveOptions } from "../settings.js";

export function settingsRouter(getDb: () => DB, settingsKey: Buffer, dataDir: string, notifyFetch?: NotifyFetch, link?: MyKeysLink, flightFetch?: FlightFetch): Router {
  const r = Router();

  // ---- Flight data (AeroDataBox key) and notifications (ntfy)
  r.get("/settings/flights", (_req, res) => {
    res.json(readSettings(getDb(), res.locals.userId));
  });
  /** Saving a key or the ntfy server needs your password again: they decide where data goes. */
  r.put("/settings/flights", requireRecentAuth, async (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      key: z.string().trim().regex(/^[A-Za-z0-9_-]{20,100}$/, "Paste the key exactly as RapidAPI shows it (X-RapidAPI-Key).").nullable().optional(),
      autoCheck: z.boolean(),
      ntfyServer: z.string().max(300),
      ntfyTopic: z.string().trim().max(64).refine((t) => t === "" || TOPIC_RE.test(t), "Topics use letters, digits, - and _ only (up to 64)."),
      ntfyToken: z.string().trim().regex(/^tk_[A-Za-z0-9]{10,100}$/, "ntfy access tokens start with tk_.").nullable().optional(),
      delayMinutes: z.number().int().min(5).max(240),
      notifyGate: z.boolean(),
      notifyReminder: z.boolean(),
      lang: z.enum(["en", "pt"]),
    }).strict(), req.body);
    // the RapidAPI key and automatic checks are the same for everyone: only an admin changes them
    const admin = isAdmin(res);
    if (!admin && (b.key !== undefined || b.autoCheck !== readSettings(db).autoCheck)) {
      logSecurityEvent(db, "permission_denied", ctx(req, res), { what: "flight_data_settings" });
      throw new HttpError(403, "forbidden", "Only an admin can change the flight data key or automatic checks.");
    }
    if (b.key !== undefined) refuseWhenManaged(db);
    const server = await checkNtfyServer(b.ntfyServer || "https://ntfy.sh");
    tx(db, () => {
      saveOptions(db, res.locals.userId, { ...b, ntfyServer: server });
      if (admin) saveAutoCheck(db, b.autoCheck);
      if (b.key !== undefined) saveKey(db, settingsKey, b.key);
      if (b.ntfyToken !== undefined) saveNtfyToken(db, settingsKey, res.locals.userId, b.ntfyToken);
    });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["flight_options", ...(b.key !== undefined ? ["rapidapi_key"] : []), ...(b.ntfyToken !== undefined ? ["ntfy_token"] : [])] });
    res.json(readSettings(db, res.locals.userId));
  });
  // ---- APIs (Settings → APIs): the flight data key on its own, as in every app's APIs menu. Admins only, with the
  // password confirmed [A01-1, A06-4]. "aerodatabox" is the only API this app can use; anything else is 404.
  const KEY_RE = /^[A-Za-z0-9_-]{20,100}$/;
  const apiId = (raw: string) => { if (raw !== "aerodatabox") throw new HttpError(404, "not_found", "This app can't use that API."); };
  const apisView = (db: DB) => { const s = readSettings(db); return { apis: { aerodatabox: { keySet: s.keySet, keyHint: s.keyHint ?? "", ...(sharedHint(db, "rapidapi") !== null ? { shared: true } : {}) } }, myKeys: myKeysState(db) }; };
  // asks MyKeys first, so a key added there a moment ago is here when this page opens
  r.get("/settings/apis", requireAdmin(getDb), async (_req, res) => { await link?.sync(); res.json(apisView(getDb())); });
  /** RapidAPI has one key for all its services, but a subscription for each: one airport shows whether it works here. */
  r.post("/settings/apis/:id/check", requireAdmin(getDb), rateLimit("key-check", 10, 10 * 60_000), async (req, res) => {
    const db = getDb(); apiId(String(req.params.id));
    const key = readKey(db, settingsKey);
    if (!key) throw new HttpError(409, "flight_key_missing", "Add your RapidAPI key in Settings → Flight data first.");
    countCall(db);
    await checkFlightKey(key, flightFetch);
    res.json({ ok: true });
  });
  r.put("/settings/apis/:id", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb(); apiId(String(req.params.id));
    const b = parseBody(z.object({ key: z.string().trim().regex(KEY_RE, "Paste the key exactly as RapidAPI shows it (X-RapidAPI-Key).") }).strict(), req.body);
    saveKey(db, settingsKey, b.key);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["rapidapi_key"], api: "aerodatabox" });
    res.json(apisView(db));
  });
  r.delete("/settings/apis/:id", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb(); apiId(String(req.params.id));
    saveKey(db, settingsKey, null);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["rapidapi_key"], api: "aerodatabox", removed: true });
    res.json(apisView(db));
  });
  r.post("/settings/ntfy/test", rateLimit("ntfy-test", 10, 10 * 60_000), async (_req, res) => {
    const db = getDb();
    const pt = readSettings(db, res.locals.userId).lang === "pt";
    await sendNote(db, settingsKey, res.locals.userId, { title: "MyTrips", message: pt ? "As notificações funcionam. Vai recebê-las aqui quando um voo mudar e antes de cada reserva." : "Notifications work. You'll get them here when a flight changes and before each booking.", tags: ["airplane"] }, notifyFetch, true);
    res.json({ ok: true });
  });

  // ---- Maps and trip photos: each person's own
  r.get("/settings/maps", (_req, res) => { res.json(readMaps(getDb(), res.locals.userId)); });
  r.put("/settings/maps", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ style: z.enum(MAP_STYLES), autoPhotos: z.boolean() }).strict(), req.body);
    tx(db, () => saveMaps(db, res.locals.userId, b));
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["map_style", "auto_photos"] });
    res.json(readMaps(db, res.locals.userId));
  });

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

  // Everything the app holds (your tiles), as JSON (personal data portability).
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const data = {
      exportedAt: new Date().toISOString(),
      flights: db.prepare("SELECT * FROM flights WHERE owner_id = ? ORDER BY sched_dep").all(res.locals.userId),
      events: db.prepare("SELECT e.flight_id, e.at, e.kind, e.detail FROM flight_events e JOIN flights f ON f.id = e.flight_id WHERE f.owner_id = ? ORDER BY e.at").all(res.locals.userId),
      trips: db.prepare("SELECT id, name, note, created_at, updated_at FROM trips WHERE owner_id = ? ORDER BY created_at").all(res.locals.userId),
      bookings: db.prepare("SELECT * FROM bookings WHERE owner_id = ? ORDER BY start_at").all(res.locals.userId),
      expenses: db.prepare("SELECT * FROM expenses WHERE owner_id = ? ORDER BY spent_on").all(res.locals.userId),
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="mytrips-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    tx(db, () => {
      db.prepare("DELETE FROM flights WHERE owner_id = ?").run(res.locals.userId);
      db.prepare("DELETE FROM bookings WHERE owner_id = ?").run(res.locals.userId);
      db.prepare("DELETE FROM expenses WHERE owner_id = ?").run(res.locals.userId);
      db.prepare("DELETE FROM trips WHERE owner_id = ?").run(res.locals.userId);
    });
    sweepCovers(db, dataDir);
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
