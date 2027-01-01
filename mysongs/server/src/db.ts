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
      -- Songs: each person's own. timings = JSON array with one start time (ms) or null per sung line
      -- (shared/lyrics.ts decides which lines are sung).
      CREATE TABLE songs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        artist TEXT NOT NULL DEFAULT '',
        lyrics TEXT NOT NULL DEFAULT '',
        song_key TEXT NOT NULL DEFAULT '',
        bpm INTEGER,
        note TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '[]',
        mode TEXT NOT NULL DEFAULT 'steady' CHECK (mode IN ('learned', 'steady', 'hand')),
        lpm INTEGER,
        duration_ms INTEGER,
        timings TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX songs_owner ON songs(owner_id, title);
      CREATE TABLE setlists (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        gig_date TEXT,
        note TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX setlists_owner ON setlists(owner_id, gig_date);
      -- What a setlist holds, in order: a song, or a break of some minutes (song_id empty).
      CREATE TABLE setlist_items (
        setlist_id TEXT NOT NULL REFERENCES setlists(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        song_id TEXT REFERENCES songs(id) ON DELETE CASCADE,
        break_minutes INTEGER,
        PRIMARY KEY (setlist_id, position),
        CHECK ((song_id IS NULL) <> (break_minutes IS NULL))
      );
      CREATE INDEX setlist_items_song ON setlist_items(song_id);
    `,
  },
  {
    // 1.2.0: a song's own sound file (data/audio/<audio_id>), and how far the lyrics are ahead of it
    version: 2,
    sql: `
      ALTER TABLE songs ADD COLUMN audio_id TEXT;
      ALTER TABLE songs ADD COLUMN audio_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE songs ADD COLUMN audio_mime TEXT;
      ALTER TABLE songs ADD COLUMN audio_bytes INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE songs ADD COLUMN audio_offset INTEGER NOT NULL DEFAULT 0;
      -- The guitar's capo; the chords in the lyrics are always the ones that sound.
      ALTER TABLE songs ADD COLUMN capo INTEGER NOT NULL DEFAULT 0;
    `,
  },
];

export function openDatabase(dataDir: string): DB {
  const db = new DatabaseSync(path.join(dataDir, "mysongs.sqlite"));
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
