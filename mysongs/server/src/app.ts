import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import type { DB } from "./db.js";
import type { MyKeysLink } from "./mykeys/client.js";
import { authRouter, loadSession, requireSession, usersRouter, type AuthOptions } from "./security/auth.js";
import { bodyLimit, csrfGuard, errorHandler, notFound, requestId, securityHeaders } from "./security/http.js";
import { publicAddressRedirect } from "./security/public-address.js";
import { makeAudioStore, type AudioStore } from "./audio.js";
import { audioRouter } from "./routes/audio.js";
import { songsRouter } from "./routes/songs.js";
import { setlistsRouter } from "./routes/setlists.js";
import { lyricsRouter } from "./routes/lyrics.js";
import type { LyricsFetch } from "./lyrics-api.js";
import { settingsRouter } from "./routes/settings.js";

export interface AppOptions {
  db: DB;
  settingsKey: Buffer;
  /** Where the keys come from when MyKeys is installed. */
  myKeys?: MyKeysLink;
  trustProxy: number;
  webDir?: string;
  /** The data folder (the owner reset looks for its folder here). */
  dataDir: string;
  /** Calls to the lyrics service; tests pass their own. */
  lyricsFetch?: LyricsFetch;
  /** Where song files are kept (default: dataDir/audio). */
  audio?: AudioStore;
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

  // a person's songs and setlists go with them by ON DELETE CASCADE
  const people: AuthOptions = { dataDir: opts.dataDir, settingsKey: opts.settingsKey };
  app.use("/api/auth", authRouter(getDb, people));
  app.use("/api/admin", usersRouter(getDb, people));
  const audio = opts.audio ?? makeAudioStore(opts.dataDir);
  app.use("/api", songsRouter(getDb, audio));
  app.use("/api", audioRouter(getDb, audio));
  app.use("/api", setlistsRouter(getDb));
  app.use("/api", lyricsRouter(getDb, opts.settingsKey, opts.lyricsFetch, opts.myKeys));
  app.use("/api", settingsRouter(getDb, audio));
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
