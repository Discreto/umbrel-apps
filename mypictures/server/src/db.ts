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
      CREATE TABLE photos (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        stored_name TEXT NOT NULL,
        thumb_name TEXT,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        width INTEGER,
        height INTEGER,
        taken_at INTEGER,
        uploaded_at INTEGER NOT NULL,
        original_name TEXT NOT NULL DEFAULT '',
        caption TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX photos_owner ON photos(owner_id, taken_at);
      CREATE TABLE photo_tags (
        photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        tag TEXT NOT NULL COLLATE NOCASE,
        PRIMARY KEY (photo_id, tag)
      );
      CREATE INDEX photo_tags_tag ON photo_tags(tag);
      CREATE TABLE photo_access (
        photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        shared_at INTEGER NOT NULL,
        PRIMARY KEY (photo_id, user_id)
      );
      CREATE INDEX photo_access_user ON photo_access(user_id);
      CREATE TABLE share_links (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT '',
        password_hash TEXT,
        allow_download INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER,
        views INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE share_link_photos (
        link_id TEXT NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
        photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        PRIMARY KEY (link_id, photo_id)
      );
    `,
  },
  {
    // 0.2.0: videos live next to photos (same sharing, tags and links)
    version: 2,
    sql: `
      ALTER TABLE photos ADD COLUMN kind TEXT NOT NULL DEFAULT 'photo';
      ALTER TABLE photos ADD COLUMN duration REAL;
    `,
  },
  {
    // 0.3.0: folders instead of tags. Each photo/video is in one folder (or none); folders can nest.
    // Existing tags become folders (years excepted): an item goes to the folder of its first tag
    // alphabetically. The tag table is left in place, unused.
    version: 3,
    sql: `
      CREATE TABLE folders (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX folders_owner ON folders(owner_id, parent_id);
      ALTER TABLE photos ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;
      CREATE INDEX photos_folder ON photos(folder_id);
      INSERT INTO folders (id, owner_id, parent_id, name, created_at)
        SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
               owner_id, NULL, tag, strftime('%s', 'now') * 1000
        FROM (SELECT DISTINCT p.owner_id, t.tag COLLATE NOCASE AS tag FROM photo_tags t JOIN photos p ON p.id = t.photo_id
              WHERE NOT (length(t.tag) = 4 AND t.tag GLOB '[0-9][0-9][0-9][0-9]') GROUP BY p.owner_id, t.tag COLLATE NOCASE);
      UPDATE photos SET folder_id = (
        SELECT f.id FROM photo_tags t JOIN folders f ON f.owner_id = photos.owner_id AND f.name = t.tag COLLATE NOCASE
        WHERE t.photo_id = photos.id AND NOT (length(t.tag) = 4 AND t.tag GLOB '[0-9][0-9][0-9][0-9]')
        ORDER BY t.tag COLLATE NOCASE LIMIT 1);
    `,
  },
  {
    // 0.4.0: the app is called MyGallery; a Public address on "mypictures." moves to "mygallery." (the old
    // address keeps working through the tunnel, so links already sent still open)
    version: 4,
    sql: `UPDATE settings SET value = 'https://mygallery.' || substr(value, length('https://mypictures.') + 1)
          WHERE key = 'public_address' AND encrypted = 0 AND value LIKE 'https://mypictures.%';`,
  },
  {
    // 0.5.0: crop/rotate (an edited copy next to the untouched original) and sharing whole folders
    version: 5,
    sql: `
      ALTER TABLE photos ADD COLUMN edited_name TEXT;
      ALTER TABLE photos ADD COLUMN edit_json TEXT NOT NULL DEFAULT '';
      CREATE TABLE folder_access (
        folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        shared_at INTEGER NOT NULL,
        PRIMARY KEY (folder_id, user_id)
      );
      CREATE INDEX folder_access_user ON folder_access(user_id);
      ALTER TABLE share_links ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE;
    `,
  },
  {
    // People: roles and account requests (shared sign-in, security/auth.ts). The first account is the admin.
    version: 6,
    sql: `
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user'));
      ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'disabled'));
      UPDATE users SET role = 'admin' WHERE id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
    `,
  },
  {
    // 1.1.0: a photo or video can be in several folders. Each item's folder moves to photo_folders;
    // photos.folder_id is left in place, unused (like the old tags table).
    version: 7,
    sql: `
      CREATE TABLE photo_folders (
        photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
        added_at INTEGER NOT NULL,
        PRIMARY KEY (photo_id, folder_id)
      );
      CREATE INDEX photo_folders_folder ON photo_folders(folder_id);
      INSERT OR IGNORE INTO photo_folders (photo_id, folder_id, added_at)
        SELECT p.id, p.folder_id, p.uploaded_at FROM photos p JOIN folders f ON f.id = p.folder_id;
    `,
  },
  {
    // 1.3.0: the photos you choose as a folder's cover (none chosen: its latest ones, as before)
    version: 8,
    sql: `
      CREATE TABLE folder_covers (
        folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
        photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        PRIMARY KEY (folder_id, photo_id)
      );
    `,
  },
  {
    // 1.5.0: someone a folder is shared with may also be allowed to add photos and videos to it
    version: 9,
    sql: `ALTER TABLE folder_access ADD COLUMN can_add INTEGER NOT NULL DEFAULT 0;`,
  },
  {
    // 1.9.0: favourites (each person their own, also of photos shared with them), archive and trash (the owner's)
    version: 10,
    sql: `
      CREATE TABLE photo_favourites (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        added_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, photo_id)
      );
      ALTER TABLE photos ADD COLUMN archived_at INTEGER;
      ALTER TABLE photos ADD COLUMN trashed_at INTEGER;
      CREATE INDEX photos_trashed ON photos(trashed_at);
    `,
  },
];

export function openDatabase(dataDir: string): DB {
  const db = new DatabaseSync(path.join(dataDir, "mypictures.sqlite"));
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
