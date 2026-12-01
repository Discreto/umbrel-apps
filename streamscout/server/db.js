"use strict";
// SQLite via Node's built-in driver (no native dependency, works on amd64 and arm64).
// WAL mode, automatic idempotent migrations, transactions for multi-step writes [U-11, A10-4].

const path = require("node:path");
const DatabaseSync = require("node:sqlite").DatabaseSync;

// Each migration runs once, inside a transaction. Never edit a released migration; add a new one.
const MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        failed_count INTEGER NOT NULL DEFAULT 0,
        delay_until INTEGER NOT NULL DEFAULT 0,
        locked INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        password_changed_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        reauth_at INTEGER NOT NULL DEFAULT 0,
        ip TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
      CREATE TABLE IF NOT EXISTS recovery_codes (
        id INTEGER PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL UNIQUE,
        used_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        encrypted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS security_events (
        id INTEGER PRIMARY KEY,
        ts INTEGER NOT NULL,
        event TEXT NOT NULL,
        ip TEXT NOT NULL DEFAULT '',
        request_id TEXT NOT NULL DEFAULT '',
        user_id INTEGER,
        detail TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS security_events_ts ON security_events(ts);
    `,
  },
  {
    // 2.4: recommendations. Feedback per title (watched / not for me / more like this) and the titles
    // shown on each day, so tomorrow brings something new.
    version: 2,
    sql: `
      CREATE TABLE IF NOT EXISTS rec_feedback (
        type TEXT NOT NULL CHECK (type IN ('tv', 'movie')),
        tmdb_id INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('watched', 'dislike', 'like')),
        name TEXT NOT NULL DEFAULT '',
        genres TEXT NOT NULL DEFAULT '[]',
        ts INTEGER NOT NULL,
        PRIMARY KEY (type, tmdb_id)
      );
      CREATE TABLE IF NOT EXISTS rec_shown (
        day TEXT NOT NULL,
        type TEXT NOT NULL,
        tmdb_id INTEGER NOT NULL,
        PRIMARY KEY (day, type, tmdb_id)
      );
    `,
  },
  {
    // 2.9: the watched list shows posters, and a watch list of titles you want to see.
    version: 3,
    sql: `
      ALTER TABLE rec_feedback ADD COLUMN poster TEXT NOT NULL DEFAULT '';
      ALTER TABLE rec_feedback ADD COLUMN year TEXT NOT NULL DEFAULT '';
      CREATE TABLE IF NOT EXISTS watchlist (
        type TEXT NOT NULL CHECK (type IN ('tv', 'movie')),
        tmdb_id INTEGER NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        poster TEXT NOT NULL DEFAULT '',
        year TEXT NOT NULL DEFAULT '',
        ts INTEGER NOT NULL,
        PRIMARY KEY (type, tmdb_id)
      );
    `,
  },
];

function openDatabase(dataDir) {
  const db = new DatabaseSync(path.join(dataDir, "streamscout.db"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)");
  const applied = new Set(db.prepare("SELECT version FROM schema_migrations").all().map((r) => r.version));
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    transaction(db, () => {
      db.exec(m.sql);
      db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(m.version, Date.now());
    });
  }
}

// Runs fn inside BEGIN IMMEDIATE … COMMIT; rolls back on any error.
function transaction(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* already rolled back */ }
    throw e;
  }
}

module.exports = { openDatabase, transaction, MIGRATIONS };
