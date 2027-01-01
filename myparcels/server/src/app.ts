import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import type { DB } from "./db.js";
import type { MyKeysLink } from "./mykeys/client.js";
import { authRouter, loadSession, requireSession, usersRouter, type AuthOptions } from "./security/auth.js";
import { bodyLimit, csrfGuard, errorHandler, notFound, requestId, securityHeaders } from "./security/http.js";
import { publicAddressRedirect } from "./security/public-address.js";
import { parcelsRouter } from "./routes/parcels.js";
import { NOTIFY_KEYS, readNotify, sendNote, type NotifyFetch } from "./notify.js";
import { noteFor } from "./track/notes.js";
import { setChangeHook } from "./track/refresh.js";
import { settingsRouter } from "./routes/settings.js";
import type { TrackerFactory } from "./settings.js";
import type { TrackFetch } from "./track/seventeen.js";

export interface AppOptions {
  /** The data folder: turns on the owner password reset (security/auth.ts). */
  dataDir?: string;
  db: DB;
  settingsKey: Buffer;
  /** Where the keys come from when MyKeys is installed. */
  myKeys?: MyKeysLink;
  tracker: TrackerFactory;
  trackBases: { track: string; pkge: string } | string;
  trustProxy: number;
  webDir?: string;
  /** 17TRACK client transport; tests pass a fake. */
  trackFetch?: TrackFetch;
  /** Carrier logo by key (track/logos.ts); without it the app shows initials. */
  carrierLogo?: (key: string) => Promise<{ bytes: Uint8Array; type: string } | null>;
  /** Notification transport (ntfy); tests pass a fake. */
  notifyFetch?: NotifyFetch;
}

/**
 * Middleware order (same as My Finances):
 * requestId → securityHeaders → csrfGuard → requireSession → bodyLimit → routes → errorHandler
 */
export function createApp(opts: AppOptions): Express {
  // status changes found by any check go to the phone of the person who follows the package
  setChangeHook(async (db, changes) => {
    for (const c of changes) {
      const owner = c.parcel.owner_id;
      if (!owner) continue;
      const carrier = c.parcel.carrier_custom || c.parcel.carrier_name;
      await sendNote(db, opts.settingsKey, owner, noteFor({ name: c.parcel.name, carrier, latest: c.parcel.last_event_text }, c.status, readNotify(db, owner).lang), opts.notifyFetch);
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

  const people: AuthOptions = { dataDir: opts.dataDir, onDeleteUser: onDeleteUser(opts), settingsKey: opts.settingsKey };
  app.use("/api/auth", authRouter(getDb, people));
  app.use("/api/admin", usersRouter(getDb, people));
  app.use("/api", parcelsRouter(getDb, opts.tracker, opts.carrierLogo));
  app.use("/api", settingsRouter(getDb, opts.settingsKey, opts.trackBases, opts.trackFetch, opts.notifyFetch, opts.myKeys));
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
  // their phone-notification settings live in settings as "<key>:<user id>"
  return (db, userId) => { for (const n of NOTIFY_KEYS) db.prepare("DELETE FROM settings WHERE key = ?").run(`${n}:${userId}`); };
}
