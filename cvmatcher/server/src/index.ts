import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ConfigError, loadConfig, type Config } from "./config.js";
import { openDatabase, type DB } from "./db.js";
import { createApp } from "./app.js";
import { MyKeysLink } from "./mykeys/client.js";
import { ownKeys } from "./settings.js";
import { loadSecretKey, settingsEncryption } from "./security/crypto.js";
import { removeOrphanUploads } from "./security/uploads.js";
import { scheduleJobFeed } from "./jobs/feed.js";
import { defaultJobFetch } from "./jobs/sources.js";
import { logError, logInfo } from "./security/log.js";
import { defaultAiFactory } from "./settings.js";

// New files readable by the app user only.
process.umask(0o077);

let config: Config;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    for (const p of err.problems) process.stderr.write(`Configuration error: ${p}\n`);
    process.exit(1);
  }
  throw err;
}
const cfg = config;

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
let db: DB | undefined;
let link: MyKeysLink | undefined;
let handler: http.RequestListener = degradedHandler("Starting up…");

const server = http.createServer((req, res) => handler(req, res));
server.requestTimeout = 120_000;
server.headersTimeout = 20_000;
server.keepAliveTimeout = 5_000;
server.listen(config.PORT, config.HOST, () => logInfo("listening", { port: config.PORT }));

/** Retries until storage is available; shows a degraded page instead of crash-looping [A10-3]. */
async function boot(attempt = 1): Promise<void> {
  try {
    fs.mkdirSync(config.DATA_DIR, { recursive: true, mode: 0o700 });
    fs.accessSync(config.DATA_DIR, fs.constants.W_OK);
    const secret = loadSecretKey(config.DATA_DIR, config.SECRET_KEY);
    const encryption = settingsEncryption(secret);
    const data = (db = openDatabase(config.DATA_DIR));
    link?.stop();
    link = new MyKeysLink({ db: data, settingsKey: encryption, own: ownKeys(data, encryption) });
    // at start-up only, before any upload can be half-stored: files no CV refers to (merged copies)
    const inUse = new Set((db.prepare("SELECT stored_name FROM candidates").all() as { stored_name: string }[]).map((r) => r.stored_name));
    const orphans = removeOrphanUploads(config.DATA_DIR, inUse);
    if (orphans) logInfo("removed_orphan_uploads", { count: orphans });
    const app = createApp({
      myKeys: link,
      db,
      dataDir: config.DATA_DIR,
      settingsKey: encryption,
      aiFactory: defaultAiFactory(encryption, config.AI_API_BASE),
      aiBaseUrl: config.AI_API_BASE,
      trustProxy: config.TRUST_PROXY,
      webDir,
    });
    handler = app;
    scheduleJobFeed(() => db, { settingsKey: encryption, aiFactory: defaultAiFactory(encryption, config.AI_API_BASE), fetcher: defaultJobFetch });
    link.start();
    logInfo("ready");
  } catch (err) {
    const wait = Math.min(30, 2 ** Math.min(attempt, 5));
    logError("startup_failed_retrying", err, { attempt, retryInSeconds: wait });
    handler = degradedHandler("The app can't open its data folder right now (disk full, missing or not writable). It will retry automatically.");
    setTimeout(() => void boot(attempt + 1), wait * 1000).unref();
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function degradedHandler(message: string): http.RequestListener {
  return (req, res) => {
    const isApi = req.url?.startsWith("/api/") || req.url === "/health";
    res.statusCode = 503;
    res.setHeader("Retry-After", "10");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'self'");
    if (isApi) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "degraded", message }));
    } else {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(`<!doctype html><meta charset="utf-8"><title>CV Matcher</title><body style="font-family:sans-serif;max-width:40rem;margin:4rem auto"><h1>CV Matcher is not ready</h1><p>${escapeHtml(message)}</p><p>This page refreshes when you reload it.</p></body>`);
    }
  };
}

void boot();

function shutdown(signal: string) {
  logInfo("shutting_down", { signal });
  link?.stop();
  server.close(() => {
    try {
      db?.close();
    } catch (err) {
      logError("db_close_failed", err);
    }
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
