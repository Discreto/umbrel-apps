import type { PictureFetch } from "./ai/research/pictures.js";
import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import type { DB } from "./db.js";
import type { MyKeysLink } from "./mykeys/client.js";
import { authRouter, loadSession, requireSession, usersRouter, type AuthOptions } from "./security/auth.js";
import { bodyLimit, csrfGuard, errorHandler, notFound, requestId, securityHeaders } from "./security/http.js";
import { publicAddressRedirect } from "./security/public-address.js";
import { collectionsRouter } from "./routes/collections.js";
import { photoFiles } from "./photos/files.js";
import type { AiFetch } from "./ai.js";
import type { PageFetch } from "./ai/research/page.js";
import { settingsRouter } from "./routes/settings.js";

export interface AppOptions {
  db: DB;
  settingsKey: Buffer;
  trustProxy: number;
  webDir?: string;
  dataDir: string;
  /** Where the keys come from when MyKeys is installed. */
  myKeys?: MyKeysLink;
  /** AI transport (tests pass a fake). */
  aiFetch?: AiFetch;
  /** Reading source pages for the research (tests pass a fake). */
  pageFetch?: PageFetch;
  /** the picture of a page found on the web (tests give their own) */ pictureFetch?: PictureFetch;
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
  app.use(requireSession(getDb));
  app.use(bodyLimit);

  // Minimal health: no version, no paths [U-14].
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  const people: AuthOptions = { dataDir: opts.dataDir, onDeleteUser: onDeleteUser(opts), settingsKey: opts.settingsKey };
  app.use("/api/auth", authRouter(getDb, people));
  app.use("/api/admin", usersRouter(getDb, people));
  app.use("/api", collectionsRouter(getDb, opts.dataDir, opts.settingsKey, opts.aiFetch, opts.pageFetch, opts.pictureFetch));
  app.use("/api", settingsRouter(getDb, opts.dataDir, opts.settingsKey, opts.aiFetch, opts.myKeys));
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
function onDeleteUser(opts: AppOptions): AuthOptions["onDeleteUser"] {
  // their collections, items and photo rows go by ON DELETE CASCADE; the photo files once that is committed
  return (db, userId) => {
    const names = photoFiles(db.prepare("SELECT p.stored_name, p.original_name FROM photos p JOIN items i ON i.id = p.item_id JOIN collections c ON c.id = i.collection_id WHERE c.owner_id = ?").all(userId) as { stored_name: string; original_name: string | null }[]);
    return () => { for (const n of names) if (/^[0-9a-f]{32}\.bin$/.test(n)) { try { fs.unlinkSync(path.join(opts.dataDir, "photos", n)); } catch { /* already gone */ } } };
  };
}
