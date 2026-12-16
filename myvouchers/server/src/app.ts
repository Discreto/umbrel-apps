import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import type { DB } from "./db.js";
import { PERSONAL_KEYS } from "./settings.js";
import { authRouter, loadSession, requireSession, usersRouter, type AuthOptions } from "./security/auth.js";
import { bodyLimit, csrfGuard, errorHandler, notFound, requestId, securityHeaders } from "./security/http.js";
import { publicAddressRedirect } from "./security/public-address.js";
import { vouchersRouter } from "./routes/vouchers.js";
import { settingsRouter } from "./routes/settings.js";
import type { NotifyFetch } from "./vouchers/notify.js";
import type { OfferFetch } from "./vouchers/fetch.js";
import type { LogoSource } from "./vouchers/organisations.js";
import { makeFileStore, type FileStore } from "./vouchers/files.js";

export interface AppOptions {
  db: DB;
  settingsKey: Buffer;
  trustProxy: number;
  webDir?: string;
  /** The data folder (the owner reset looks for its folder here). */
  dataDir: string;
  /** Outbound transports (tests pass fakes). */
  notifyFetch?: NotifyFetch;
  offerFetch?: OfferFetch;
  /** Organisation logos (index.ts: downloaded into the data folder). */
  logos?: LogoSource;
  /** Where voucher photos and PDFs are kept (default: encrypted in dataDir/files). */
  files?: FileStore;
}

/**
 * Middleware order (same as My Finances):
 * requestId → securityHeaders → publicAddressRedirect → csrfGuard → requireSession → bodyLimit → routes → errorHandler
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
  app.use(requireSession(getDb));
  app.use(bodyLimit);

  // Minimal health: no version, no paths [U-14].
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  const files = opts.files ?? makeFileStore(opts.dataDir, opts.settingsKey);
  const people: AuthOptions = { dataDir: opts.dataDir, onDeleteUser: onDeleteUser(), settingsKey: opts.settingsKey };
  app.use("/api/auth", authRouter(getDb, people));
  app.use("/api/admin", usersRouter(getDb, people));
  app.use("/api", vouchersRouter(getDb, opts.settingsKey, opts.offerFetch, opts.notifyFetch, opts.logos, files));
  app.use("/api", settingsRouter(getDb, opts.settingsKey, opts.notifyFetch, files));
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

/** What goes with a person when an admin removes them: their vouchers go by ON DELETE CASCADE. */
function onDeleteUser(): AuthOptions["onDeleteUser"] {
  // their notification settings live in settings as "<key>:<user id>"
  // their photos and PDFs: the rows go with their vouchers, the files on disk with the next sweep (index.ts)
  return (db, userId) => { for (const n of PERSONAL_KEYS) db.prepare("DELETE FROM settings WHERE key = ?").run(`${n}:${userId}`); };
}
