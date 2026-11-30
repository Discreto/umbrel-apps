import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import type { DB } from "./db.js";
import { authRouter, loadSession, requireSession } from "./security/auth.js";
import { bodyLimit, csrfGuard, errorHandler, notFound, requestId, securityHeaders } from "./security/http.js";
import { publicAddressRedirect } from "./security/public-address.js";
import { screeningRouter } from "./routes/screening.js";
import { settingsRouter } from "./routes/settings.js";
import { jobFeedRouter } from "./routes/jobfeed.js";
import { defaultJobFetch, type JobFetch } from "./jobs/sources.js";
import type { AiFactory } from "./settings.js";

export interface AppOptions {
  db: DB;
  dataDir: string;
  settingsKey: Buffer;
  aiFactory: AiFactory;
  aiBaseUrl: string;
  trustProxy: number;
  webDir?: string;
  /** Job-site client for the job feed; tests pass a fake. */
  jobFetch?: JobFetch;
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

  app.use("/api/auth", authRouter(getDb));
  app.use("/api", screeningRouter(getDb, opts.dataDir, opts.aiFactory));
  app.use("/api", settingsRouter(getDb, opts.dataDir, opts.settingsKey, opts.aiBaseUrl));
  app.use("/api", jobFeedRouter(getDb, opts.settingsKey, opts.aiFactory, opts.jobFetch ?? defaultJobFetch));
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
