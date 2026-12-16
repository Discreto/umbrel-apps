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
        password_changed_at INTEGER NOT NULL,
        role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'disabled'))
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
      -- Vouchers: each person's own. The code and PIN are bearer secrets: stored AES-256-GCM encrypted
      -- (vouchers/store.ts), with only the code's last 4 characters in the clear for the list.
      CREATE TABLE vouchers (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        organisation TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        website TEXT NOT NULL DEFAULT '',
        currency TEXT NOT NULL DEFAULT 'EUR',
        amount INTEGER,
        balance INTEGER,
        expires_on TEXT,
        code_enc TEXT NOT NULL DEFAULT '',
        code_hint TEXT NOT NULL DEFAULT '',
        pin_enc TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'used')),
        used_at INTEGER,
        remind INTEGER NOT NULL DEFAULT 1,
        offers_url TEXT NOT NULL DEFAULT '',
        offers_keywords TEXT NOT NULL DEFAULT '',
        offers_checked_at INTEGER,
        offers_error TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX vouchers_owner ON vouchers(owner_id, status, expires_on);
      -- Expiry reminders already sent, one per voucher and threshold (days before), so none is sent twice.
      CREATE TABLE voucher_reminders (
        voucher_id TEXT NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
        days INTEGER NOT NULL,
        expires_on TEXT NOT NULL,
        sent_at INTEGER NOT NULL,
        PRIMARY KEY (voucher_id, days, expires_on)
      );
      -- Offers seen on the voucher's offers page or feed (vouchers/offers.ts). key = sha256 of the link.
      CREATE TABLE voucher_offers (
        voucher_id TEXT NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        price INTEGER,
        first_seen INTEGER NOT NULL,
        baseline INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (voucher_id, key)
      );
      CREATE INDEX voucher_offers_seen ON voucher_offers(voucher_id, first_seen);
    `,
  },
  {
    // 1.2: photos and PDFs of a voucher (vouchers/files.ts), and the scanned code's barcode type so it can be
    // shown again as a barcode or QR code at the till.
    version: 2,
    sql: `
      CREATE TABLE voucher_files (
        id TEXT PRIMARY KEY,
        voucher_id TEXT NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf')),
        name TEXT NOT NULL DEFAULT '',
        size INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX voucher_files_voucher ON voucher_files(voucher_id, created_at);
      ALTER TABLE vouchers ADD COLUMN code_format TEXT NOT NULL DEFAULT '';
    `,
  },
];

export function openDatabase(dataDir: string): DB {
  const db = new DatabaseSync(path.join(dataDir, "myvouchers.sqlite"));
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
