/**
 * Settings → General → Google Calendar: the admin's OAuth client (once, for everyone), and each person's own Google
 * sign-in and calendar. See flights/google.ts for the threat note. Every route needs a session except the sign-in
 * callback, which Google's redirect reaches without the (SameSite=Strict) session cookie: it is accepted only with
 * the single-use state from a sign-in this browser started (state and cookie must match).
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { isAdmin, requireAdmin, requireRecentAuth } from "../security/auth.js";
import { safeEqual } from "../security/crypto.js";
import { ctx, HttpError } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { parseBody } from "../validation.js";
import { CALLBACK_PATH, CLIENT_ID_RE, readAccount, readClient, redirectUri, removeClient, saveClient, startSignIn, takeSignIn, type GoogleSync } from "../flights/google.js";

const STATE_COOKIE = "mf_gstate";
export const isGoogleCallback = (req: Request) => req.method === "GET" && req.path === CALLBACK_PATH;

function readCookie(req: Request, name: string): string {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

export function googleRouter(getDb: () => DB, settingsKey: Buffer, sync: GoogleSync): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const status = (db: DB, res: Response) => {
    const acc = readAccount(db, me(res)), client = readClient(db, settingsKey);
    return {
      setUp: !!client, clientId: isAdmin(res) ? (client?.id ?? "") : undefined, redirectUri: redirectUri(db),
      connected: !!acc, email: acc?.email ?? "", calendarId: acc?.calendar_id ?? "", calendarName: acc?.calendar_name ?? "",
      lastSyncAt: acc?.last_sync_at ?? null, lastError: acc?.last_error ?? "",
    };
  };

  r.get("/calendar/google", (_req, res) => { res.json(status(getDb(), res)); });

  // ---- the admin's OAuth client
  r.put("/calendar/google/client", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({
      clientId: z.string().trim().regex(CLIENT_ID_RE, "Paste the Client ID exactly as Google shows it (…apps.googleusercontent.com)."),
      clientSecret: z.string().trim().regex(/^[A-Za-z0-9_-]{20,100}$/, "Paste the Client secret exactly as Google shows it.").nullable().optional(),
    }).strict(), req.body);
    if (!b.clientSecret && !readClient(db, settingsKey)) throw new HttpError(400, "bad_request", "Paste the Client secret too.");
    saveClient(db, settingsKey, b.clientId, b.clientSecret ?? null);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["google_client"] });
    res.json(status(db, res));
  });
  r.delete("/calendar/google/client", requireAdmin(getDb), requireRecentAuth, (req, res) => {
    const db = getDb();
    removeClient(db);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["google_client_removed"] });
    res.json(status(db, res));
  });

  // ---- each person's own sign-in
  r.post("/calendar/google/connect", rateLimit("google-connect", 20, 60 * 60_000), (req, res) => {
    const { url, state } = startSignIn(getDb(), settingsKey, me(res));
    // Lax, so it comes back with Google's redirect; only for the callback path, 10 minutes
    res.append("Set-Cookie", [`${STATE_COOKIE}=${state}`, `Path=${CALLBACK_PATH}`, "HttpOnly", "SameSite=Lax", "Max-Age=600", ...(req.secure ? ["Secure"] : [])].join("; "));
    res.json({ url });
  });

  r.get("/calendar/google/callback", rateLimit("google-callback", 30, 10 * 60_000), async (req, res) => {
    const db = getDb();
    const state = typeof req.query.state === "string" ? req.query.state : "", code = typeof req.query.code === "string" ? req.query.code : "";
    const cookie = readCookie(req, STATE_COOKIE);
    res.append("Set-Cookie", [`${STATE_COOKIE}=`, `Path=${CALLBACK_PATH}`, "HttpOnly", "SameSite=Lax", "Max-Age=0", ...(req.secure ? ["Secure"] : [])].join("; "));
    res.setHeader("Cache-Control", "no-store");
    const back = (result: "connected" | "failed") => res.redirect(302, `/?google=${result}#settings`);
    const p = state && cookie && state.length < 100 && safeEqual(state, cookie) ? takeSignIn(state) : null;
    if (!p) { logSecurityEvent(db, "google_failed", ctx(req, res), { reason: "state" }); return back("failed"); }
    if (!code || code.length > 2000 || typeof req.query.error === "string") { logSecurityEvent(db, "google_failed", { ...ctx(req, res), userId: p.userId }, { reason: "denied" }); return back("failed"); }
    try {
      await sync.finishSignIn(db, p, code);
      logSecurityEvent(db, "google_connected", { ...ctx(req, res), userId: p.userId });
      back("connected");
    } catch {
      logSecurityEvent(db, "google_failed", { ...ctx(req, res), userId: p.userId }, { reason: "token" });
      back("failed");
    }
  });

  const connected = (db: DB, res: Response) => { if (!readAccount(db, me(res))) throw new HttpError(409, "google_not_connected", "Connect Google first."); };
  r.get("/calendar/google/calendars", async (_req, res) => {
    connected(getDb(), res);
    try { res.json({ calendars: (await sync.calendars(me(res))).map(({ id, name, primary }) => ({ id, name, primary })) }); }
    catch (e) { throw new HttpError(502, "google_failed", e instanceof Error && e.message.startsWith("Google") ? e.message : "Couldn't reach Google. Try again in a minute."); }
  });
  r.put("/calendar/google/calendar", async (req, res) => {
    const db = getDb();
    connected(db, res);
    const b = parseBody(z.object({ calendarId: z.string().min(1).max(300) }).strict(), req.body);
    let cals;
    try { cals = await sync.calendars(me(res)); } catch { throw new HttpError(502, "google_failed", "Couldn't reach Google. Try again in a minute."); }
    const cal = cals.find((c) => c.id === b.calendarId);
    if (!cal) throw new HttpError(400, "bad_request", "MyFlights can't write to that calendar.");
    sync.setCalendar(db, me(res), cal.id, cal.name);
    logSecurityEvent(db, "settings_change", ctx(req, res), { settingKeys: ["google_calendar"] });
    res.json(status(db, res));
  });
  r.post("/calendar/google/sync", rateLimit("google-sync", 30, 60 * 60_000), async (_req, res) => {
    const db = getDb();
    connected(db, res);
    await sync.sync(me(res));
    res.json(status(db, res));
  });
  r.delete("/calendar/google", async (req, res) => {
    const db = getDb();
    await sync.disconnect(db, me(res));
    logSecurityEvent(db, "google_disconnected", ctx(req, res));
    res.json(status(db, res));
  });
  return r;
}
