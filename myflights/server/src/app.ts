import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import type { DB } from "./db.js";
import type { MyKeysLink } from "./mykeys/client.js";
import type { FetchBytes } from "./outbound.js";
import { removeCover } from "./trips/covers.js";
import { PhotoFinder } from "./trips/photos.js";
import { PERSONAL_KEYS } from "./settings.js";
import { authRouter, loadSession, requireSession, usersRouter, type AuthOptions } from "./security/auth.js";
import { bodyLimit, csrfGuard, errorHandler, notFound, requestId, securityHeaders } from "./security/http.js";
import { publicAddressRedirect } from "./security/public-address.js";
import { flightsRouter } from "./routes/flights.js";
import { tripsRouter } from "./routes/trips.js";
import { expensesRouter } from "./routes/expenses.js";
import { statsRouter } from "./routes/stats.js";
import { tilesRouter } from "./routes/tiles.js";
import type { FlightFetch } from "./flights/aerodatabox.js";
import type { NotifyFetch } from "./flights/notify.js";
import { settingsRouter } from "./routes/settings.js";
import { calendarRouter, isFeedRequest } from "./routes/calendar.js";
import { googleRouter, isGoogleCallback } from "./routes/google.js";
import { GoogleSync, type GoogleFetch } from "./flights/google.js";
import { emailSettingsRouter, inboundWebhook } from "./routes/email.js";
import { INBOUND_PATH } from "./flights/inbound.js";
import type { AiConfig, AiFetch } from "./flights/ai.js";

export interface AppOptions {
  db: DB;
  settingsKey: Buffer;
  /** Where the keys come from when MyKeys is installed. */
  myKeys?: MyKeysLink;
  trustProxy: number;
  webDir?: string;
  /** Where map tiles are cached (DATA_DIR). */
  dataDir: string;
  /** Outbound transports (tests pass fakes). */
  tileFetch?: FetchBytes;
  photoFetch?: FetchBytes;
  flightFetch?: FlightFetch;
  notifyFetch?: NotifyFetch;
  /** Google Calendar sync (index.ts shares it with the every-minute loop); tests pass a fake transport. */
  googleSync?: GoogleSync;
  googleFetch?: GoogleFetch;
  /** Flights from forwarded e-mails: off without a secret (INBOUND_EMAIL_SECRET). */
  inbound?: { hmacKey: Buffer | null; address: string | null };
  /** Local AI for e-mails the rules can't read (AI Queue / Ollama, from the environment). */
  ai?: AiConfig | null;
  aiFetch?: AiFetch;
  /** today, for the e-mail import's date checks (tests set it) */
  today?: () => Date;
}

/**
 * Middleware order (same as My Finances):
 * requestId → securityHeaders → csrfGuard → requireSession → bodyLimit → routes → errorHandler
 */
export function createApp(opts: AppOptions): Express {
  const app = express();
  const getDb = () => opts.db;
  app.set("trust proxy", opts.trustProxy);
  app.set("etag", false);

  app.use(requestId);
  app.use(securityHeaders);
  const google = opts.googleSync ?? new GoogleSync(getDb, opts.settingsKey, opts.googleFetch);
  // The Email Worker's webhook: before the public-address redirect, CSRF and session, which are for browsers;
  // it checks its own signature (flights/inbound.ts) and has its own body limit.
  app.post(INBOUND_PATH, ...inboundWebhook(getDb, {
    settingsKey: opts.settingsKey, hmacKey: opts.inbound?.hmacKey ?? null, ai: opts.ai ?? null,
    flightFetch: opts.flightFetch, notifyFetch: opts.notifyFetch, aiFetch: opts.aiFetch, today: opts.today, onAdded: (userId) => google.kick(userId), dataDir: opts.dataDir,
  }));
  // opened through Umbrel's local link while a public address (tunnel) is set: go there [see public-address.ts]
  app.use(publicAddressRedirect(getDb));
  app.use(csrfGuard(getDb));
  app.use(loadSession(getDb));
  // without a session: the calendar feed (routes/calendar.ts checks its token) and Google's sign-in callback
  // (routes/google.ts checks its single-use state and cookie)
  app.use(requireSession(getDb, (req) => isFeedRequest(req) || isGoogleCallback(req)));
  app.use(bodyLimit);

  // Minimal health: no version, no paths [U-14].
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  const people: AuthOptions = { dataDir: opts.dataDir, onDeleteUser: onDeleteUser(opts), settingsKey: opts.settingsKey };
  app.use("/api/auth", authRouter(getDb, people));
  app.use("/api/admin", usersRouter(getDb, people));
  // a flight or booking added, changed or deleted: bring that person's Google Calendar up to date at once
  app.use(["/api/flights", "/api/bookings", "/api/trips", "/api/data/delete-all"], (req, res, next) => {
    if (req.method !== "GET") res.on("finish", () => { if (res.statusCode < 400 && res.locals.userId) google.kick(res.locals.userId as string); });
    next();
  });
  app.use("/api", flightsRouter(getDb, opts.settingsKey, opts.flightFetch, opts.notifyFetch));
  app.use("/api", tripsRouter(getDb, opts.dataDir, new PhotoFinder(getDb, opts.dataDir, opts.photoFetch)));
  app.use("/api", expensesRouter(getDb));
  app.use("/api", statsRouter(getDb));
  app.use("/api", settingsRouter(getDb, opts.settingsKey, opts.dataDir, opts.notifyFetch, opts.myKeys, opts.flightFetch));
  app.use("/api", calendarRouter(getDb, opts.settingsKey));
  app.use("/api", googleRouter(getDb, opts.settingsKey, google));
  app.use("/api", tilesRouter(opts.dataDir, opts.tileFetch));
  app.use("/api", emailSettingsRouter(getDb, { enabled: !!opts.inbound?.hmacKey, address: opts.inbound?.address ?? null, ai: !!opts.ai, dataDir: opts.dataDir }));
  app.use("/api", () => {
    throw notFound();
  });

  if (opts.webDir && fs.existsSync(path.join(opts.webDir, "index.html"))) {
    const indexHtml = path.join(opts.webDir, "index.html");
    app.use(express.static(opts.webDir, { index: false, dotfiles: "ignore", fallthrough: true, maxAge: "1h" }));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(indexHtml);
    });
  }

  app.use(errorHandler);
  return app;
}

/** What goes with a person when an admin removes them: their rows go by ON DELETE CASCADE, their trip photos here. */
function onDeleteUser(opts: AppOptions): AuthOptions["onDeleteUser"] {
  return (db, userId) => {
    // their notification settings live in settings as "<key>:<user id>"
    for (const n of PERSONAL_KEYS) db.prepare("DELETE FROM settings WHERE key = ?").run(`${n}:${userId}`);
    for (const { cover } of db.prepare("SELECT cover FROM trips WHERE owner_id = ? AND cover <> ''").all(userId) as { cover: string }[]) removeCover(opts.dataDir, cover);
  };
}
