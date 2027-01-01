/** Umbrel / Docker entry point: SQLite in DATA_DIR, migrations, then the API plus the built web app on one port. */
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { publicAddressRedirect } from "./security/public-address";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import { createApp } from "./app";
import { connectMyKeys } from "./mykeys/host";
import { orderedMigrations, runMigrations } from "./db/migrate";
import * as schema from "./db/schema";
import { seed } from "./db/seed";
import { makeLogoFetcher } from "./logos";
import { makeNtfy } from "./ntfy";
import { fetchEcbRates } from "./rates";
import { refreshRates, sendDueNotes, storedRates } from "./subscriptions";
import { DATA_KEY, peopleData } from "./people-data";
import { keyFromHex, makeCipher, randomBytes } from "./security/crypto";
import { securityHeaders } from "./security/http";
import { log } from "./security/log";

/** Fail fast with a clear message on invalid configuration (A02-4). */
function fail(message: string): never { log("error", "startup_failed", { message }); process.exit(1); }

process.umask(0o077); // files the app creates (database, logos, key) are readable by its own user only
const DATA_DIR = process.env.DATA_DIR || "/data";
const MIGRATIONS_DIR = resolve(process.env.MIGRATIONS_DIR || join(import.meta.dirname, "../drizzle"));
const STATIC_DIR = process.env.STATIC_DIR || resolve(import.meta.dirname, "../../web/dist");
const PORT = Number(process.env.PORT || 8000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) fail("PORT must be a number between 1 and 65535");

try { mkdirSync(DATA_DIR, { recursive: true }); accessSync(DATA_DIR, constants.W_OK); }
catch { fail(`DATA_DIR ${DATA_DIR} isn't writable by user ${process.getuid?.()}. Mount a folder owned by 1000:1000.`); }

/**
 * Key for encrypting secrets at rest (A04-4). On Umbrel it's SECRET_KEY, derived per install with
 * derive_entropy in exports.sh (U-09). Elsewhere it's generated once into DATA_DIR/secret.key (0600).
 */
function loadSecretKey(): Uint8Array {
  if (process.env.SECRET_KEY) { try { return keyFromHex(process.env.SECRET_KEY); } catch (e) { fail(String((e as Error).message)); } }
  const file = join(DATA_DIR, "secret.key");
  if (!existsSync(file)) writeFileSync(file, Buffer.from(randomBytes(32)).toString("hex"), { mode: 0o600 });
  chmodSync(file, 0o600);
  try { return keyFromHex(readFileSync(file, "utf8").trim()); } catch { fail(`${file} is damaged. Restore it from a backup; without it the saved API key can't be read.`); }
}
const secretKey = loadSecretKey();

const journal = JSON.parse(readFileSync(join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8"));
const files = Object.fromEntries(readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).map((f) => [f.replace(/\.sql$/, ""), readFileSync(join(MIGRATIONS_DIR, f), "utf8")]));
const migrations = orderedMigrations(journal, files);
/** Opens a database file, brings it up to date (automatic, idempotent: U-11) and adds the defaults. */
function openDb(file: string) {
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });
  const applied = runMigrations(db, migrations);
  if (applied.length) log("info", "migrations_applied", { file: file.slice(DATA_DIR.length + 1), migrations: applied });
  seed(db);
  return { sqlite, db };
}
const { sqlite, db } = openDb(join(DATA_DIR, "finances.db"));

// everyone but the first account: their own database in DATA_DIR/people (see people-data.ts)
const PEOPLE_DIR = join(DATA_DIR, "people");
const personFiles = new Map<string, ReturnType<typeof openDb>>();
const people = peopleData({
  open(key) {
    mkdirSync(PEOPLE_DIR, { recursive: true });
    const p = openDb(join(PEOPLE_DIR, `${key}.db`));
    personFiles.set(key, p);
    return p.db;
  },
  remove(key) {
    if (!DATA_KEY.test(key)) return;
    try { personFiles.get(key)?.sqlite.close(); } catch { /* already closed */ }
    personFiles.delete(key);
    for (const ext of ["db", "db-wal", "db-shm"]) rmSync(join(PEOPLE_DIR, `${key}.${ext}`), { force: true });
  },
});

/** The Anthropic key from the MyKeys app, when it is installed: for the first account's Taxes, like the key saved there. */
const myKeys = connectMyKeys(db, secretKey);

const root = new Hono();
root.use("*", securityHeaders());
// opened through Umbrel's local link while a public address (tunnel) is set: go there [see public-address.ts]
root.use("*", publicAddressRedirect(() => {
  const rows = Object.fromEntries(db.select().from(schema.settings).all().filter((r) => r.key.startsWith("public_address")).map((r) => [r.key, r.value]));
  return { url: rows.public_address ?? "", redirect: rows.public_address_redirect === "1" };
}));
const ntfy = makeNtfy();
root.route("/", createApp({ db, people, myKeys: myKeys.keys, sso: true, ntfy, fetchRates: fetchEcbRates, calendarFeed: true, fetchLogo: makeLogoFetcher(DATA_DIR), secretKey, ownerFolder: {
  // names are made by the server ("reset-" + 8 letters/digits), never taken from a request
  exists: (name) => /^reset-[a-z0-9]{8}$/.test(name) && (() => { try { return statSync(join(DATA_DIR, name)).isDirectory(); } catch { return false; } })(),
  remove: (name) => { if (/^reset-[a-z0-9]{8}$/.test(name)) try { rmdirSync(join(DATA_DIR, name)); } catch { /* not empty: harmless, can be deleted in Files */ } },
} }));
root.use("/*", serveStatic({ root: STATIC_DIR }));
root.get("*", serveStatic({ path: join(STATIC_DIR, "index.html") })); // single-page app
const server = serve({ fetch: root.fetch, port: PORT, hostname: "0.0.0.0" }, (i) => log("info", "listening", { port: i.port, dataDir: DATA_DIR }));
myKeys.link.start();

/**
 * Every hour: exchange rates (only when someone has a price in another currency) and, from 07:00 UTC, the phone
 * notifications that are due. Each person's own data and settings; one person's problem doesn't stop the others.
 */
const cipher = makeCipher(secretKey);
let working = false;
async function hourly() {
  if (working) return;
  working = true;
  try {
    const now = new Date(), active = db.select().from(schema.authUser).all().filter((u) => u.status === "active").map((u) => (u.dataKey ? people.open(u.dataKey) : db));
    if (active.some((d) => d.select({ currency: schema.subscriptions.currency }).from(schema.subscriptions).all().some((s) => s.currency !== "EUR"))) await refreshRates(db, fetchEcbRates, now.getTime());
    if (now.getUTCHours() < 7) return;
    for (const d of active) {
      try { const sent = await sendDueNotes(d, cipher, ntfy, now.toISOString().slice(0, 10), storedRates(db)); if (sent) log("info", "notifications_sent", { count: sent }); }
      catch (e) { log("error", "notifications_failed", { error: String(e) }); }
    }
  } catch (e) { log("error", "hourly_work_failed", { error: String(e) }); } finally { working = false; }
}
setInterval(() => void hourly(), 3600e3).unref();
setTimeout(() => void hourly(), 60e3).unref();

// Clean shutdown so SQLite's WAL is checkpointed (A10-4)
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => { myKeys.link.stop(); server.close(); for (const s of [sqlite, ...[...personFiles.values()].map((p) => p.sqlite)]) try { s.close(); } catch { /* already closed */ } process.exit(0); });
