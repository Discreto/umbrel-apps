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
      CREATE TABLE flights (
        id TEXT PRIMARY KEY,
        number TEXT NOT NULL,
        flight_date TEXT NOT NULL,
        airline TEXT NOT NULL DEFAULT '',
        airline_iata TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Unknown',
        dep_iata TEXT NOT NULL DEFAULT '', dep_name TEXT NOT NULL DEFAULT '', dep_city TEXT NOT NULL DEFAULT '', dep_country TEXT NOT NULL DEFAULT '',
        dep_lat REAL, dep_lon REAL, dep_offset INTEGER,
        arr_iata TEXT NOT NULL DEFAULT '', arr_name TEXT NOT NULL DEFAULT '', arr_city TEXT NOT NULL DEFAULT '', arr_country TEXT NOT NULL DEFAULT '',
        arr_lat REAL, arr_lon REAL, arr_offset INTEGER,
        sched_dep INTEGER, rev_dep INTEGER, act_dep INTEGER,
        sched_arr INTEGER, rev_arr INTEGER, act_arr INTEGER,
        dep_terminal TEXT NOT NULL DEFAULT '', dep_gate TEXT NOT NULL DEFAULT '', dep_checkin TEXT NOT NULL DEFAULT '',
        arr_terminal TEXT NOT NULL DEFAULT '', arr_gate TEXT NOT NULL DEFAULT '', baggage TEXT NOT NULL DEFAULT '',
        aircraft TEXT NOT NULL DEFAULT '', distance_km INTEGER,
        seat TEXT NOT NULL DEFAULT '', booking_ref TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
        notify INTEGER NOT NULL DEFAULT 1,
        source TEXT NOT NULL DEFAULT 'api',
        last_error TEXT NOT NULL DEFAULT '',
        checked_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX flights_dep ON flights(sched_dep);
      CREATE TABLE flight_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        flight_id TEXT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
        at INTEGER NOT NULL,
        kind TEXT NOT NULL,
        detail TEXT NOT NULL,
        notified INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX flight_events_flight ON flight_events(flight_id, at);
    `,
  },
  {
    // People: roles and account requests (shared sign-in, security/auth.ts). The first account is the admin.
    version: 2,
    sql: `
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user'));
      ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'disabled'));
      UPDATE users SET role = 'admin' WHERE id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
      -- each person their own flights and notifications; what exists now is the admin's
      ALTER TABLE flights ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE CASCADE;
      UPDATE flights SET owner_id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
      CREATE INDEX flights_owner ON flights(owner_id, sched_dep);
      UPDATE settings SET key = key || ':' || (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1)
        WHERE key IN ('ntfy_server', 'ntfy_topic', 'ntfy_token', 'ntfy_token_hint', 'delay_minutes', 'notify_gate', 'notify_reminder', 'lang') AND EXISTS (SELECT 1 FROM users);
    `,
  },
  {
    // Calendar feed: one private address per person for Google Calendar & co. Only the token's hash is kept.
    version: 3,
    sql: `
      CREATE TABLE calendar_feeds (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER
      );
    `,
  },
  {
    // Calendar feed: the address stays visible in Settings, so the token is also kept encrypted (AES-GCM).
    version: 4,
    sql: `ALTER TABLE calendar_feeds ADD COLUMN token_enc TEXT;`,
  },
  {
    // Google Calendar sync (flights/google.ts): one Google account per person, and the events written for them.
    version: 5,
    sql: `
      CREATE TABLE google_accounts (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        refresh_enc TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        calendar_id TEXT NOT NULL DEFAULT '',
        calendar_name TEXT NOT NULL DEFAULT '',
        connected_at INTEGER NOT NULL,
        last_sync_at INTEGER,
        last_error TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE google_events (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        flight_id TEXT NOT NULL,
        calendar_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        hash TEXT NOT NULL,
        PRIMARY KEY (user_id, flight_id)
      );
    `,
  },
  {
    // Flights from forwarded e-mails (flights/inbound.ts): each person's own sender addresses, and what each e-mail added.
    version: 6,
    sql: `
      CREATE TABLE email_senders (
        address TEXT PRIMARY KEY COLLATE NOCASE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX email_senders_user ON email_senders(user_id);
      CREATE TABLE email_imports (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        received_at INTEGER NOT NULL,
        msg_hash TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        flights TEXT NOT NULL DEFAULT '[]',
        via TEXT NOT NULL DEFAULT '',
        UNIQUE (user_id, msg_hash)
      );
      CREATE INDEX email_imports_user ON email_imports(user_id, received_at);
    `,
  },
  {
    // Flights added from an e-mail that AeroDataBox couldn't confirm: shown with "Confirm details" until the
    // person edits or confirms them. Flights 1.5.5-1.7.x added that way are marked by their note.
    version: 7,
    sql: `
      ALTER TABLE flights ADD COLUMN needs_confirm INTEGER NOT NULL DEFAULT 0;
      UPDATE flights SET needs_confirm = 1 WHERE source = 'manual' AND (note LIKE 'From your e-mail. AeroDataBox doesn''t know%' OR note LIKE 'Do seu e-mail. A AeroDataBox não conhece%');
    `,
  },
  {
    // The forwarded e-mail a flight came from (flights/sources.ts keeps the e-mail itself)
    version: 8,
    sql: `ALTER TABLE flights ADD COLUMN email_import_id TEXT;`,
  },
  {
    // 1.8.0-1.9.0: a flight from an e-mail that AeroDataBox couldn't confirm was added with notifications off and
    // kept them off once edited into a checked flight. Upcoming ones get them back (the note says where they came from).
    version: 9,
    sql: `UPDATE flights SET notify = 1 WHERE notify = 0 AND source = 'api' AND sched_dep > CAST(strftime('%s', 'now') AS INTEGER) * 1000
      AND (note LIKE 'From your e-mail. AeroDataBox doesn''t know%' OR note LIKE 'Do seu e-mail. A AeroDataBox não conhece%');`,
  },
  {
    // 2.0.0 (MyTrips): trips, and bookings that aren't flights (hotel, car, train…). Each flight and booking belongs
    // to one trip of its owner; trips/group.ts puts the flights that are already there into trips on the next start.
    version: 10,
    sql: `
      CREATE TABLE trips (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX trips_owner ON trips(owner_id);
      ALTER TABLE flights ADD COLUMN trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL;
      CREATE INDEX flights_trip ON flights(trip_id);
      CREATE TABLE bookings (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('hotel', 'car', 'train', 'bus', 'ferry', 'restaurant', 'activity', 'other')),
        title TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT '',
        ref TEXT NOT NULL DEFAULT '',
        start_at INTEGER NOT NULL,
        start_tz TEXT NOT NULL,
        start_place TEXT NOT NULL DEFAULT '', start_address TEXT NOT NULL DEFAULT '', start_city TEXT NOT NULL DEFAULT '', start_country TEXT NOT NULL DEFAULT '',
        end_at INTEGER,
        end_tz TEXT,
        end_place TEXT NOT NULL DEFAULT '', end_address TEXT NOT NULL DEFAULT '', end_city TEXT NOT NULL DEFAULT '', end_country TEXT NOT NULL DEFAULT '',
        details TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        notify INTEGER NOT NULL DEFAULT 1,
        reminded INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'manual',
        needs_confirm INTEGER NOT NULL DEFAULT 0,
        email_import_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX bookings_owner ON bookings(owner_id, start_at);
      CREATE INDEX bookings_trip ON bookings(trip_id);
      ALTER TABLE email_imports ADD COLUMN bookings TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    // 2.1.0: what a trip cost (expenses/). An expense goes with its trip; deleting the flight or booking it was for
    // keeps it in the trip. cost_checked: each e-mail is read for a cost once (the kept ones on the next start).
    version: 11,
    sql: `
      CREATE TABLE expenses (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        flight_id TEXT REFERENCES flights(id) ON DELETE SET NULL,
        booking_id TEXT REFERENCES bookings(id) ON DELETE SET NULL,
        category TEXT NOT NULL CHECK (category IN ('flight', 'hotel', 'car', 'transport', 'food', 'activity', 'shopping', 'other')),
        description TEXT NOT NULL DEFAULT '',
        amount INTEGER NOT NULL CHECK (amount > 0),
        currency TEXT NOT NULL,
        spent_on TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'manual',
        needs_confirm INTEGER NOT NULL DEFAULT 0,
        email_import_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX expenses_trip ON expenses(trip_id);
      CREATE INDEX expenses_owner ON expenses(owner_id, created_at);
      CREATE INDEX expenses_flight ON expenses(flight_id);
      CREATE INDEX expenses_booking ON expenses(booking_id);
      ALTER TABLE email_imports ADD COLUMN cost_checked INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    // 2.2.0: a trip's cover photo (trips/covers.ts): the photo's file id, "" = none
    version: 12,
    sql: "ALTER TABLE trips ADD COLUMN cover TEXT NOT NULL DEFAULT '';",
  },
  {
    // 2.3.0: where a cover comes from: "auto" (a photo of the place, looked for by the app), "chosen" (one the person
    // picked from the list), "own" (uploaded) or "map"; its credit (JSON); and the place it was last looked for, and when
    version: 13,
    sql: `
      ALTER TABLE trips ADD COLUMN cover_kind TEXT NOT NULL DEFAULT 'auto';
      ALTER TABLE trips ADD COLUMN cover_credit TEXT NOT NULL DEFAULT '';
      ALTER TABLE trips ADD COLUMN cover_place TEXT NOT NULL DEFAULT '';
      ALTER TABLE trips ADD COLUMN cover_tried INTEGER NOT NULL DEFAULT 0;
      UPDATE trips SET cover_kind = 'own' WHERE cover <> '';
    `,
  },
  {
    // 2.5.2: the cost rule reads more layouts (expenses/email.ts); kept e-mails that gave no cost are read once more
    // on the next start. One whose cost the person deleted has an expense row no longer, so it may come back once.
    version: 14,
    sql: "UPDATE email_imports SET cost_checked = 0 WHERE id NOT IN (SELECT email_import_id FROM expenses WHERE email_import_id IS NOT NULL);",
  },
];

export function openDatabase(dataDir: string): DB {
  const db = new DatabaseSync(path.join(dataDir, "myflights.sqlite"));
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
