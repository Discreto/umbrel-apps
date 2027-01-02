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
      CREATE TABLE collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE items (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '[]',
        acquired_on TEXT NOT NULL DEFAULT '',
        how TEXT NOT NULL DEFAULT '',
        price_cents INTEGER,
        condition TEXT NOT NULL DEFAULT '',
        kept_at TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        wishlist INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX items_collection ON items(collection_id, created_at);
      CREATE TABLE photos (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        stored_name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX photos_item ON photos(item_id, position);
    `,
  },
  {
    // 0.3.0: rarity and estimated value per item; each collection chooses its table's columns and can add
    // its own fields (values kept per item as JSON, keyed by the field's id)
    version: 2,
    sql: `
      ALTER TABLE items ADD COLUMN rarity TEXT NOT NULL DEFAULT '';
      ALTER TABLE items ADD COLUMN value_cents INTEGER;
      ALTER TABLE items ADD COLUMN extra TEXT NOT NULL DEFAULT '{}';
      ALTER TABLE collections ADD COLUMN columns TEXT NOT NULL DEFAULT '';
      ALTER TABLE collections ADD COLUMN fields TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    // 0.4.0: the AI's full report (identification, value evidence, sources), kept with the item when used
    version: 3,
    sql: `ALTER TABLE items ADD COLUMN ai_report TEXT NOT NULL DEFAULT '';`,
  },
  {
    // People: roles and account requests (shared sign-in, security/auth.ts). The first account is the admin.
    version: 4,
    sql: `
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user'));
      ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'disabled'));
      UPDATE users SET role = 'admin' WHERE id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
      -- each person their own collections (with their items and photos); what exists now is the admin's
      ALTER TABLE collections ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE CASCADE;
      UPDATE collections SET owner_id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
      CREATE INDEX collections_owner ON collections(owner_id, position);
    `,
  },
  {
    // 1.2.2: what kind of object an item is (the AI fills it in; tags are no longer shown, but kept)
    version: 5,
    sql: `ALTER TABLE items ADD COLUMN category TEXT NOT NULL DEFAULT '';`,
  },
  {
    // 1.3.1: how many of the same item you have (every item until now: 1)
    version: 6,
    sql: `ALTER TABLE items ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 100000);`,
  },
  {
    // 1.5.0: where an item comes from (the AI fills them in from checked sources): its year or period, maker or
    // issuer, series or edition, and its number in a collector catalogue (Colnect, Numista…) with a link
    version: 7,
    sql: `
      ALTER TABLE items ADD COLUMN year TEXT NOT NULL DEFAULT '';
      ALTER TABLE items ADD COLUMN maker TEXT NOT NULL DEFAULT '';
      ALTER TABLE items ADD COLUMN series TEXT NOT NULL DEFAULT '';
      ALTER TABLE items ADD COLUMN catalogue_ref TEXT NOT NULL DEFAULT '';
      ALTER TABLE items ADD COLUMN catalogue_url TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    // 1.6.0: Edit photo (turn, crop, light and colour). An edited photo is shown from stored_name; the untouched
    // original's file is kept in original_name (NULL when not edited) with what was done (edit_json)
    version: 8,
    sql: `
      ALTER TABLE photos ADD COLUMN original_name TEXT;
      ALTER TABLE photos ADD COLUMN original_mime TEXT;
      ALTER TABLE photos ADD COLUMN edit_json TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    // 1.8.0: the country or region an item comes from, and its specifications by kind of collection
    // (pins and lanyards: material, hardware; stamps: denomination, status, perforation; coins: denomination,
    // metal, mint mark) as a JSON object of short texts
    version: 9,
    sql: `
      ALTER TABLE items ADD COLUMN country TEXT NOT NULL DEFAULT '';
      ALTER TABLE items ADD COLUMN specs TEXT NOT NULL DEFAULT '{}';
    `,
  },
  {
    // 1.9.0: web and image search answers kept for a week (research/cache.ts), so trying an item again or a
    // similar item costs no search credits and no waiting. Rebuildable: only search results, never user data.
    version: 10,
    sql: `
      CREATE TABLE IF NOT EXISTS search_cache (
        key TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        at INTEGER NOT NULL,
        body TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS search_cache_at ON search_cache (at);
    `,
  },
  {
    // 1.28.0: an item's number in its series, and what a catalogue says about a series (series.ts)
    version: 11,
    sql: `
      ALTER TABLE items ADD COLUMN series_no INTEGER CHECK (series_no BETWEEN 1 AND 9999);
      CREATE TABLE series_info (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        maker_key TEXT NOT NULL,
        series_key TEXT NOT NULL,
        total INTEGER,
        ref TEXT NOT NULL DEFAULT '',
        size TEXT NOT NULL DEFAULT '',
        date TEXT NOT NULL DEFAULT '',
        weight TEXT NOT NULL DEFAULT '',
        closure TEXT NOT NULL DEFAULT '',
        printer TEXT NOT NULL DEFAULT '',
        packer TEXT NOT NULL DEFAULT '',
        logo TEXT NOT NULL DEFAULT '',
        colour TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL,
        UNIQUE (collection_id, maker_key, series_key)
      );
    `,
  },
  {
    // 1.30.0: a collection's kind ('' = by its name), an item's area, and whether a series' items are numbered (NULL = by kind)
    version: 12,
    sql: `
      ALTER TABLE collections ADD COLUMN kind TEXT NOT NULL DEFAULT '';
      ALTER TABLE items ADD COLUMN area TEXT NOT NULL DEFAULT '';
      ALTER TABLE series_info ADD COLUMN numbered INTEGER CHECK (numbered IN (0, 1));
    `,
  },
];

export function openDatabase(dataDir: string): DB {
  const db = new DatabaseSync(path.join(dataDir, "mycollections.sqlite"));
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
