import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import type { DB } from "./db.js";
import { PERSONAL_KEYS } from "./settings.js";
import { authRouter, loadSession, requireSession, usersRouter, type AuthOptions } from "./security/auth.js";
import { bodyLimit, csrfGuard, errorHandler, notFound, requestId, securityHeaders } from "./security/http.js";
import { publicAddressRedirect } from "./security/public-address.js";
import { flightsRouter } from "./routes/flights.js";
import { tilesRouter, type TileFetch } from "./routes/tiles.js";
import type { FlightFetch } from "./flights/aerodatabox.js";
import type { NotifyFetch } from "./flights/notify.js";
import { settingsRouter } from "./routes/settings.js";
import { calendarRouter, isFeedRequest } from "./routes/calendar.js";

export interface AppOptions {
  db: DB;
  settingsKey: Buffer;
  trustProxy: number;
  webDir?: string;
  /** Where map tiles are cached (DATA_DIR). */
  dataDir: string;
  /** Outbound transports (tests pass fakes). */
  tileFetch?: TileFetch;
  flightFetch?: FlightFetch;
  notifyFetch?: NotifyFetch;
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
  // opened through Umbrel's local link while a public address (tunnel) is set: go there [see public-address.ts]
  app.use(publicAddressRedirect(getDb));
  app.use(csrfGuard(getDb));
  app.use(loadSession(getDb));
  // the calendar feed: read by Google Calendar & co. without a session (routes/calendar.ts checks its token)
  app.use(requireSession(getDb, isFeedRequest));
  app.use(bodyLimit);

  // Minimal health: no version, no paths [U-14].
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  const people: AuthOptions = { dataDir: opts.dataDir, onDeleteUser: onDeleteUser(opts), settingsKey: opts.settingsKey };
  app.use("/api/auth", authRouter(getDb, people));
  app.use("/api/admin", usersRouter(getDb, people));
  app.use("/api", flightsRouter(getDb, opts.settingsKey, opts.flightFetch, opts.notifyFetch));
  app.use("/api", settingsRouter(getDb, opts.settingsKey, opts.notifyFetch));
  app.use("/api", calendarRouter(getDb, opts.settingsKey));
  app.use("/api", tilesRouter(opts.dataDir, opts.tileFetch));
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

/** What goes with a person when an admin removes them: their rows go by ON DELETE CASCADE. */
function onDeleteUser(_opts: AppOptions): AuthOptions["onDeleteUser"] {
  // their notification settings live in settings as "<key>:<user id>"
  return (db, userId) => { for (const n of PERSONAL_KEYS) db.prepare("DELETE FROM settings WHERE key = ?").run(`${n}:${userId}`); };
}
