import { DatabaseSync } from "node:sqlite";
import path from "node:path";

export type DB = DatabaseSync;

// Ordered, append-only list. Never edit a released migration; add a new one.
// Each runs once in its own transaction, so a crash mid-migration rolls back
// and the next start retries. Users who skip versions just run every pending one.
const MIGRATIONS: { version: number; sql: string; rebuild?: boolean }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        failed_in_row INTEGER NOT NULL DEFAULT 0,
        locked INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        password_changed_at INTEGER NOT NULL
      );
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        reauth_at INTEGER NOT NULL,
        ip TEXT NOT NULL,
        user_agent TEXT NOT NULL
      );
      CREATE TABLE recovery_codes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        used_at INTEGER
      );
      CREATE TABLE login_throttle (
        key TEXT PRIMARY KEY,
        failures INTEGER NOT NULL,
        blocked_until INTEGER NOT NULL
      );
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        encrypted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE security_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        event TEXT NOT NULL,
        ip TEXT NOT NULL,
        request_id TEXT NOT NULL,
        user_id TEXT,
        detail TEXT NOT NULL
      );
      CREATE INDEX security_events_ts ON security_events(ts);
      CREATE TABLE parcels (
        id TEXT PRIMARY KEY,
        number TEXT NOT NULL,
        carrier_code INTEGER,
        carrier_name TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        shop TEXT NOT NULL DEFAULT '',
        postcode TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        sub_status TEXT NOT NULL DEFAULT '',
        last_event_at INTEGER,
        last_event_text TEXT NOT NULL DEFAULT '',
        last_event_place TEXT NOT NULL DEFAULT '',
        eta_from INTEGER,
        eta_to INTEGER,
        events_json TEXT NOT NULL DEFAULT '[]',
        registered INTEGER NOT NULL DEFAULT 0,
        last_error TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        checked_at INTEGER,
        delivered_at INTEGER,
        received_at INTEGER
      );
      CREATE UNIQUE INDEX parcels_active_number ON parcels(number) WHERE received_at IS NULL;
      CREATE INDEX parcels_received ON parcels(received_at, updated_at);
    `,
  },
  {
    // 0.6.0: the carrier as you name it, when the tracking service doesn't know it
    version: 2,
    sql: `ALTER TABLE parcels ADD COLUMN carrier_custom TEXT NOT NULL DEFAULT '';`,
  },
  {
    // 0.7.0: what the tracking service said at the last check (shown with the package)
    version: 3,
    sql: `ALTER TABLE parcels ADD COLUMN track_note TEXT NOT NULL DEFAULT '';
      ALTER TABLE parcels ADD COLUMN followup_at INTEGER;`,
  },
  {
    // People: roles and account requests (shared sign-in, security/auth.ts). The first account is the admin.
    version: 4,
    sql: `
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user'));
      ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'disabled'));
      UPDATE users SET role = 'admin' WHERE id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
      -- each person their own packages and phone notifications; what exists now is the admin's
      ALTER TABLE parcels ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE CASCADE;
      UPDATE parcels SET owner_id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
      DROP INDEX parcels_active_number;
      CREATE UNIQUE INDEX parcels_active_number ON parcels(owner_id, number) WHERE received_at IS NULL;
      CREATE INDEX parcels_owner ON parcels(owner_id, received_at);
      UPDATE settings SET key = key || ':' || (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1)
        WHERE key IN ('ntfy_server', 'ntfy_topic', 'ntfy_token', 'ha_webhook', 'ha_webhook_hint', 'notify_lang') AND EXISTS (SELECT 1 FROM users);
    `,
  },
  {
    // 1.1: notifications are ntfy only; Home Assistant webhooks (the address holds a secret id) are forgotten
    version: 5,
    sql: `DELETE FROM settings WHERE substr(key, 1, 10) = 'ha_webhook';`,
  },
];

export function openDatabase(dataDir: string): DB {
  const db = new DatabaseSync(path.join(dataDir, "myparcels.sqlite"));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

export function migrate(db: DB): void {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);");
  const applied = new Set(
    (db.prepare("SELECT version FROM schema_migrations").all() as { version: number }[]).map((r) => r.version),
  );
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    // A table rebuild must not cascade-delete child rows: foreign keys are off while it runs (SQLite
    // can't switch them inside a transaction), and the result is checked before it commits.
    if (m.rebuild) db.exec("PRAGMA foreign_keys = OFF;");
    try {
      tx(db, () => {
        db.exec(m.sql);
        if (m.rebuild && db.prepare("PRAGMA foreign_key_check").all().length) throw new Error(`migration ${m.version} left broken references`);
        db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(m.version, Date.now());
      });
    } finally {
      if (m.rebuild) db.exec("PRAGMA foreign_keys = ON;");
    }
  }
}

/** Run fn inside a transaction; roll back on any error. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction already closed; the original error is what matters.
    }
    throw err;
  }
}

export function getSetting(db: DB, key: string): { value: string; encrypted: boolean } | undefined {
  const row = db.prepare("SELECT value, encrypted FROM settings WHERE key = ?").get(key) as
    | { value: string; encrypted: number }
    | undefined;
  return row ? { value: row.value, encrypted: row.encrypted === 1 } : undefined;
}

export function setSetting(db: DB, key: string, value: string, encrypted = false): void {
  db.prepare(
    "INSERT INTO settings (key, value, encrypted) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, encrypted = excluded.encrypted",
  ).run(key, value, encrypted ? 1 : 0);
}

export function deleteSetting(db: DB, key: string): void {
  db.prepare("DELETE FROM settings WHERE key = ?").run(key);
}
