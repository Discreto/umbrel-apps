import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import type { DB } from "./db.js";
import { authRouter, loadSession, requireSession } from "./security/auth.js";
import { bodyLimit, csrfGuard, errorHandler, notFound, requestId, securityHeaders } from "./security/http.js";
import { publicAddressRedirect } from "./security/public-address.js";
import { parcelsRouter } from "./routes/parcels.js";
import { noteFor, readNotify, sendNote, type NotifyFetch } from "./notify.js";
import { setChangeHook } from "./track/refresh.js";
import { settingsRouter } from "./routes/settings.js";
import type { TrackerFactory } from "./settings.js";
import type { TrackFetch } from "./track/seventeen.js";

export interface AppOptions {
  db: DB;
  settingsKey: Buffer;
  tracker: TrackerFactory;
  trackBases: { track: string; pkge: string } | string;
  trustProxy: number;
  webDir?: string;
  /** 17TRACK client transport; tests pass a fake. */
  trackFetch?: TrackFetch;
  /** Carrier logo by key (track/logos.ts); without it the app shows initials. */
  carrierLogo?: (key: string) => Promise<{ bytes: Uint8Array; type: string } | null>;
  /** Notification transport (ntfy, Home Assistant); tests pass a fake. */
  notifyFetch?: NotifyFetch;
}

/**
 * Middleware order (same as My Finances):
 * requestId → securityHeaders → csrfGuard → requireSession → bodyLimit → routes → errorHandler
 */
export function createApp(opts: AppOptions): Express {
  // status changes found by any check (scheduled or "check now") go to your phone
  setChangeHook(async (db, changes) => {
    const lang = readNotify(db).lang;
    for (const c of changes) {
      const carrier = c.parcel.carrier_custom || c.parcel.carrier_name;
      await sendNote(db, opts.settingsKey, noteFor({ name: c.parcel.name, carrier, latest: c.parcel.last_event_text }, c.status, lang), opts.notifyFetch);
    }
  });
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
  app.use(requireSession(getDb));
  app.use(bodyLimit);

  // Minimal health: no version, no paths [U-14].
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api/auth", authRouter(getDb));
  app.use("/api", parcelsRouter(getDb, opts.tracker, opts.carrierLogo));
  app.use("/api", settingsRouter(getDb, opts.settingsKey, opts.trackBases, opts.trackFetch, opts.notifyFetch));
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
