"use strict";
// SQLite via Node's built-in driver (no native dependency, works on amd64 and arm64).
// WAL mode, automatic idempotent migrations, transactions for multi-step writes [U-11, A10-4].

const path = require("node:path");
const DatabaseSync = require("node:sqlite").DatabaseSync;

// Preferences that belong to each person (in user_settings since migration 4); the rest of settings is app-wide.
const PERSONAL_KEYS = ["homeCountry", "myServices", "vpnProvider", "customVpnCountries", "includeSpecials", "hideChannels",
  "recGenres", "recAvoid", "recMinRating", "recSince", "recOnboarded", "nordCountries"];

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
  {
    // 2.12: several people. Roles and account requests; each person's watched list, tastes, watch list and
    // preferences are their own (what was there belongs to the first account); "seen" marks for new seasons.
    // API keys, the public address and account requests stay app-wide in settings (admins only).
    version: 4,
    sql: `
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user'));
      ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'disabled'));
      UPDATE users SET role = 'admin' WHERE id = (SELECT MIN(id) FROM users);

      CREATE TABLE user_settings (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (user_id, key)
      );
      INSERT INTO user_settings (user_id, key, value)
        SELECT (SELECT MIN(id) FROM users), key, value FROM settings
        WHERE encrypted = 0 AND key IN (${PERSONAL_KEYS.map((k) => `'${k}'`).join(", ")}) AND (SELECT MIN(id) FROM users) IS NOT NULL;
      DELETE FROM settings WHERE key IN (${PERSONAL_KEYS.map((k) => `'${k}'`).join(", ")});

      CREATE TABLE rec_feedback_v4 (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN ('tv', 'movie')),
        tmdb_id INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('watched', 'dislike', 'like')),
        name TEXT NOT NULL DEFAULT '',
        genres TEXT NOT NULL DEFAULT '[]',
        poster TEXT NOT NULL DEFAULT '',
        year TEXT NOT NULL DEFAULT '',
        ts INTEGER NOT NULL,
        PRIMARY KEY (user_id, type, tmdb_id)
      );
      INSERT INTO rec_feedback_v4 SELECT (SELECT MIN(id) FROM users), type, tmdb_id, kind, name, genres, poster, year, ts FROM rec_feedback WHERE (SELECT MIN(id) FROM users) IS NOT NULL;
      DROP TABLE rec_feedback;
      ALTER TABLE rec_feedback_v4 RENAME TO rec_feedback;

      CREATE TABLE rec_shown_v4 (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        type TEXT NOT NULL,
        tmdb_id INTEGER NOT NULL,
        PRIMARY KEY (user_id, day, type, tmdb_id)
      );
      INSERT INTO rec_shown_v4 SELECT (SELECT MIN(id) FROM users), day, type, tmdb_id FROM rec_shown WHERE (SELECT MIN(id) FROM users) IS NOT NULL;
      DROP TABLE rec_shown;
      ALTER TABLE rec_shown_v4 RENAME TO rec_shown;

      CREATE TABLE watchlist_v4 (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN ('tv', 'movie')),
        tmdb_id INTEGER NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        poster TEXT NOT NULL DEFAULT '',
        year TEXT NOT NULL DEFAULT '',
        ts INTEGER NOT NULL,
        PRIMARY KEY (user_id, type, tmdb_id)
      );
      INSERT INTO watchlist_v4 SELECT (SELECT MIN(id) FROM users), type, tmdb_id, name, poster, year, ts FROM watchlist WHERE (SELECT MIN(id) FROM users) IS NOT NULL;
      DROP TABLE watchlist;
      ALTER TABLE watchlist_v4 RENAME TO watchlist;

      -- "seen" on New seasons: the episode date you've caught up to; a later one shows the series again
      CREATE TABLE season_seen (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tmdb_id INTEGER NOT NULL,
        through TEXT NOT NULL,
        PRIMARY KEY (user_id, tmdb_id)
      );
    `,
  },
  {
    // 2.13: "tell me when it streams" (a movie, or a season of a series, anywhere in the world) and where to send it
    version: 5,
    sql: `
      CREATE TABLE notify_settings (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        ntfy_server TEXT NOT NULL DEFAULT 'https://ntfy.sh',
        ntfy_topic TEXT NOT NULL DEFAULT '',
        ntfy_token TEXT,
        ha_webhook TEXT,
        ha_hint TEXT,
        lang TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'pt'))
      );
      CREATE TABLE stream_alerts (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN ('tv', 'movie')),
        tmdb_id INTEGER NOT NULL,
        season INTEGER NOT NULL DEFAULT -1,
        name TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        checked_at INTEGER,
        notified_at INTEGER,
        found TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (user_id, type, tmdb_id, season)
      );
    `,
  },
  {
    // Sign in with Pocket ID (2.14): people linked by the identity server's issuer + sub, and sessions opened
    // through it (they end after 24 hours, security/sso.js).
    version: 6,
    sql: `
      CREATE TABLE oidc_links (
        issuer TEXT NOT NULL,
        sub TEXT NOT NULL,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        linked_at INTEGER NOT NULL,
        PRIMARY KEY (issuer, sub)
      );
      CREATE UNIQUE INDEX oidc_links_user ON oidc_links (user_id, issuer);
      ALTER TABLE sessions ADD COLUMN via_sso INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    // 2.15: notifications are ntfy only; Home Assistant webhooks (the address holds a secret id) are forgotten.
    // The columns stay (SQLite DROP COLUMN would rebuild the table for nothing); they are no longer read or written.
    version: 7,
    sql: `UPDATE notify_settings SET ha_webhook = NULL, ha_hint = NULL;`,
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

module.exports = { openDatabase, transaction, MIGRATIONS, PERSONAL_KEYS };
