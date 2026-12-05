import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import type { DB } from "./db.js";
import { authRouter, loadSession, requireSession, usersRouter, type AuthOptions } from "./security/auth.js";
import { bodyLimit, csrfGuard, errorHandler, notFound, requestId, securityHeaders } from "./security/http.js";
import { publicAddressRedirect } from "./security/public-address.js";
import { photosRouter } from "./routes/photos.js";
import { foldersRouter } from "./routes/folders.js";
import { linksRouter, publicLinksRouter } from "./routes/links.js";
import { removePersonFiles } from "./routes/users.js";
import { settingsRouter } from "./routes/settings.js";

export interface AppOptions {
  db: DB;
  settingsKey: Buffer;
  trustProxy: number;
  webDir?: string;
  dataDir: string;
  /** Largest video (tests use a small one). */
  maxVideoBytes?: number;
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
  // share links: opened by anyone with the link (routes/public.ts checks the token, expiry and password)
  app.use(requireSession(getDb, (req) => (req.method === "GET" || req.method === "POST") && req.path.startsWith("/api/public/links/")));
  app.use(bodyLimit);

  // Minimal health: no version, no paths [U-14].
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  const people: AuthOptions = { dataDir: opts.dataDir, onDeleteUser: onDeleteUser(opts), settingsKey: opts.settingsKey };
  app.use("/api/auth", authRouter(getDb, people));
  app.use("/api/admin", usersRouter(getDb, people));
  app.use("/api", publicLinksRouter(getDb, opts.dataDir, opts.settingsKey));
  app.use("/api", foldersRouter(getDb));
  app.use("/api", photosRouter(getDb, opts.dataDir, opts.maxVideoBytes));
  app.use("/api", linksRouter(getDb));
  app.use("/api", settingsRouter(getDb, opts.dataDir));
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

/** What goes with a person when an admin removes them: their rows go by ON DELETE CASCADE, their files after. */
function onDeleteUser(opts: AppOptions): AuthOptions["onDeleteUser"] {
  return removePersonFiles(opts.dataDir);
}
