/** Umbrel entry point: data as files in DATA_DIR, then the API plus the built web app on one port. */
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createApp } from "./app";
import { DEFAULT_MODEL, emptyState, migrateState, type Store } from "./store";

const DATA_DIR = resolve(process.env.DATA_DIR || "/data");
const STATIC_DIR = process.env.STATIC_DIR || resolve(import.meta.dirname, "../../web/dist");
const PORT = Number(process.env.PORT || 8000);
const UPLOADS = join(DATA_DIR, "uploads");
const STATE = join(DATA_DIR, "state.json"), SETTINGS = join(DATA_DIR, "settings.json"), INDEX = join(UPLOADS, "index.json");

async function readJson<T>(file: string, fallback: T): Promise<T> { try { return JSON.parse(await readFile(file, "utf8")) as T; } catch { return fallback; } }
/** Write to a temporary file, then rename: a crash never leaves half a file. */
async function writeJson(file: string, value: unknown) { const tmp = `${file}.${process.pid}.tmp`; await writeFile(tmp, JSON.stringify(value, null, 2)); await rename(tmp, file); }
const safeId = (id: string) => { if (!/^[a-z0-9-]{8,64}$/i.test(id)) throw new Error("Bad file id"); return join(UPLOADS, id); };

const store: Store = {
  readState: () => readJson(STATE, emptyState()),
  writeState: (s) => writeJson(STATE, s),
  readSettings: () => readJson(SETTINGS, { apiKey: "", model: DEFAULT_MODEL }),
  writeSettings: (s) => writeJson(SETTINGS, s),
  readFiles: () => readJson(INDEX, []),
  writeFiles: (l) => writeJson(INDEX, l),
  putBlob: (id, bytes) => writeFile(safeId(id), bytes),
  getBlob: async (id) => { try { return new Uint8Array(await readFile(safeId(id))); } catch { return null; } },
  deleteBlob: (id) => rm(safeId(id), { force: true }),
};

// Startup: create folders and bring older data up to the current schema (idempotent).
await mkdir(UPLOADS, { recursive: true });
const before = await readJson<Record<string, unknown> | null>(STATE, null);
const after = migrateState(before as never);
if (!before || before.version !== after.version) { await writeJson(STATE, after); console.log(before ? `Upgraded data to version ${after.version}` : "Created a new data file"); }
if (!existsSync(SETTINGS)) await writeJson(SETTINGS, { apiKey: "", model: DEFAULT_MODEL });
if (!existsSync(INDEX)) await writeJson(INDEX, []);

const root = new Hono();
root.route("/", createApp({ store }));
root.use("/*", serveStatic({ root: STATIC_DIR }));
root.get("*", serveStatic({ path: join(STATIC_DIR, "index.html") })); // single-page app
const server = serve({ fetch: root.fetch, port: PORT, hostname: "0.0.0.0" }, (i) => console.log(`Dutch Tax Helper listening on :${i.port}, data in ${DATA_DIR}`));
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => server.close(() => process.exit(0)));
