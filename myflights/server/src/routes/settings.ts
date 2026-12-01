import { Router } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { requireRecentAuth } from "../security/auth.js";
import { pagination, parseBody } from "../validation.js";
import { cleanPublicAddress, readPublicAddress, savePublicAddress } from "../security/public-address.js";
import { checkNtfyServer, sendNote, TOPIC_RE, type NotifyFetch } from "../flights/notify.js";
import { readSettings, saveKey, saveNtfyToken, saveOptions } from "../settings.js";

export function settingsRouter(getDb: () => DB, settingsKey: Buffer, notifyFetch?: NotifyFetch): Router {
  const r = Router();

  // ---- Flight data (AeroDataBox key) and notifications (ntfy)
  r.get("/settings/flights", (_req, res) => {
    res.json(readSettings(getDb()));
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
    const server = await checkNtfyServer(b.ntfyServer || "https://ntfy.sh");
    tx(db, () => {
      saveOptions(db, { ...b, ntfyServer: server });
      if (b.key !== undefined) saveKey(db, settingsKey, b.key);
      if (b.ntfyToken !== undefined) saveNtfyToken(db, settingsKey, b.ntfyToken);
    });
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["flight_options", ...(b.key !== undefined ? ["rapidapi_key"] : []), ...(b.ntfyToken !== undefined ? ["ntfy_token"] : [])] });
    res.json(readSettings(db));
  });
  r.post("/settings/ntfy/test", rateLimit("ntfy-test", 10, 10 * 60_000), async (_req, res) => {
    const db = getDb();
    const pt = readSettings(db).lang === "pt";
    await sendNote(db, settingsKey, { title: "MyFlights", message: pt ? "As notificações funcionam. Vai recebê-las aqui quando um voo mudar." : "Notifications work. You'll get them here when a flight changes.", tags: ["airplane"] }, notifyFetch, true);
    res.json({ ok: true });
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

  // Everything the app holds (your tiles), as JSON (personal data portability).
  r.get("/export/all", rateLimit("export-all", 5, 10 * 60_000), requireRecentAuth, (req, res) => {
    const db = getDb();
    const data = {
      exportedAt: new Date().toISOString(),
      flights: db.prepare("SELECT * FROM flights ORDER BY sched_dep").all(),
      events: db.prepare("SELECT flight_id, at, kind, detail FROM flight_events ORDER BY at").all(),
    };
    logSecurityEvent(db, "export", ctx(req, res), { what: "all" });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="myflights-export.json"');
    res.send(JSON.stringify(data, null, 2));
  });

  r.post("/data/delete-all", requireRecentAuth, (req, res) => {
    const db = getDb();
    parseBody(z.object({ confirm: z.literal("DELETE") }).strict(), req.body);
    tx(db, () => { db.exec("DELETE FROM flights;"); });
    logSecurityEvent(db, "delete_all", ctx(req, res));
    res.json({ ok: true });
  });

  return r;
}
