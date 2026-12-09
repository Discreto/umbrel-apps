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
      CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        posting_text TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE criteria (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        text TEXT NOT NULL,
        weight INTEGER NOT NULL,
        must_have INTEGER NOT NULL
      );
      CREATE INDEX criteria_job ON criteria(job_id, position);
      CREATE TABLE candidates (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        original_name TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        file_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        cv_text TEXT NOT NULL,
        text_truncated INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX candidates_job ON candidates(job_id, created_at);
      CREATE TABLE assessments (
        id TEXT PRIMARY KEY,
        candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        model TEXT NOT NULL,
        criteria_snapshot TEXT NOT NULL,
        result_json TEXT NOT NULL,
        ai_score INTEGER NOT NULL,
        ai_confidence INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ai_draft', 'signed_off')),
        final_score INTEGER,
        decision TEXT,
        review_notes TEXT,
        override_reason TEXT,
        reviewed_by TEXT,
        reviewed_at INTEGER
      );
      CREATE INDEX assessments_candidate ON assessments(candidate_id, created_at);
    `,
  },
  {
    // Job feed: postings fetched from job sites, and how well each CV matches each posting.
    version: 2,
    sql: `
      CREATE TABLE job_postings (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        external_id TEXT NOT NULL,
        title TEXT NOT NULL,
        company TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL,
        description TEXT NOT NULL,
        posted_at INTEGER,
        fetched_at INTEGER NOT NULL,
        suspicious INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX job_postings_fetched ON job_postings(fetched_at);
      CREATE TABLE posting_matches (
        candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
        score INTEGER NOT NULL,
        confidence INTEGER NOT NULL,
        result_json TEXT NOT NULL,
        model TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (candidate_id, posting_id)
      );
      CREATE INDEX posting_matches_score ON posting_matches(candidate_id, score, confidence);
    `,
  },
  {
    // 1.7: saved AI help per CV and job (CV tips, interview preparation), latest one per kind
    version: 3,
    sql: `
      CREATE TABLE cv_insights (
        candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('tips', 'interview')),
        created_at INTEGER NOT NULL,
        model TEXT NOT NULL,
        result_json TEXT NOT NULL,
        PRIMARY KEY (candidate_id, kind)
      );
    `,
  },
  {
    // 1.8: one CV library. CVs no longer belong to a job: every job is checked against every CV.
    // Copies of the same CV (added to several jobs) are merged into the oldest one, keeping their
    // assessments; CV tips and interview preparation are now saved per CV and job.
    // Rebuilds tables, so it runs with foreign keys off (checked afterwards), see migrate().
    version: 4,
    rebuild: true,
    sql: `
      CREATE TEMP TABLE cv_map AS
        SELECT c.id AS id, c.job_id AS job_id,
          (SELECT k.id FROM candidates k WHERE k.cv_text = c.cv_text ORDER BY k.created_at, k.rowid LIMIT 1) AS keep
        FROM candidates c;

      UPDATE assessments SET candidate_id = (SELECT keep FROM cv_map WHERE cv_map.id = assessments.candidate_id);

      UPDATE OR IGNORE posting_matches SET candidate_id = (SELECT keep FROM cv_map WHERE cv_map.id = posting_matches.candidate_id);
      DELETE FROM posting_matches WHERE candidate_id NOT IN (SELECT keep FROM cv_map);

      CREATE TABLE cv_insights_new (
        candidate_id TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('tips', 'interview')),
        created_at INTEGER NOT NULL,
        model TEXT NOT NULL,
        result_json TEXT NOT NULL,
        PRIMARY KEY (candidate_id, job_id, kind)
      );
      INSERT OR REPLACE INTO cv_insights_new (candidate_id, job_id, kind, created_at, model, result_json)
        SELECT m.keep, m.job_id, i.kind, i.created_at, i.model, i.result_json
        FROM cv_insights i JOIN cv_map m ON m.id = i.candidate_id ORDER BY i.created_at;
      DROP TABLE cv_insights;
      ALTER TABLE cv_insights_new RENAME TO cv_insights;

      -- files of merged copies, removed after the migration (see removeOrphanUploads)
      CREATE TABLE candidates_new (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        original_name TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        file_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        cv_text TEXT NOT NULL,
        text_truncated INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      INSERT INTO candidates_new (id, label, original_name, stored_name, file_type, file_size, cv_text, text_truncated, created_at)
        SELECT id, label, original_name, stored_name, file_type, file_size, cv_text, text_truncated, created_at
        FROM candidates WHERE id IN (SELECT keep FROM cv_map);
      DROP TABLE candidates;
      ALTER TABLE candidates_new RENAME TO candidates;
      CREATE INDEX candidates_created ON candidates(created_at);
      CREATE INDEX assessments_job ON assessments(job_id, candidate_id, created_at);
      DROP TABLE cv_map;
    `,
  },
  {
    // 1.10: jobs you select from the job feed remember where they came from
    version: 5,
    sql: `
      ALTER TABLE jobs ADD COLUMN posting_id TEXT;
      ALTER TABLE jobs ADD COLUMN source TEXT NOT NULL DEFAULT '';
      ALTER TABLE jobs ADD COLUMN company TEXT NOT NULL DEFAULT '';
      ALTER TABLE jobs ADD COLUMN location TEXT NOT NULL DEFAULT '';
      ALTER TABLE jobs ADD COLUMN url TEXT NOT NULL DEFAULT '';
      CREATE UNIQUE INDEX jobs_posting ON jobs(posting_id) WHERE posting_id IS NOT NULL;
    `,
  },
  {
    // People: roles and account requests (shared sign-in, security/auth.ts). The first account is the admin.
    version: 6,
    sql: `
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user'));
      ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'disabled'));
      UPDATE users SET role = 'admin' WHERE id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
      -- each person has their own jobs and CVs (with their assessments, CV help and feed matches);
      -- what's there already belongs to the first account
      ALTER TABLE jobs ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE CASCADE;
      ALTER TABLE candidates ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE CASCADE;
      UPDATE jobs SET owner_id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
      UPDATE candidates SET owner_id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
      DROP INDEX IF EXISTS jobs_posting;
      CREATE UNIQUE INDEX jobs_posting ON jobs(owner_id, posting_id) WHERE posting_id IS NOT NULL;
      CREATE INDEX jobs_owner ON jobs(owner_id, updated_at);
      CREATE INDEX candidates_owner ON candidates(owner_id, created_at);
    `,
  },
  {
    // 1.17: did you apply, and how did it end (archived jobs leave Home for the Archive tab)
    version: 7,
    sql: `
      ALTER TABLE jobs ADD COLUMN applied_at INTEGER;
      ALTER TABLE jobs ADD COLUMN archived_at INTEGER;
      ALTER TABLE jobs ADD COLUMN outcome TEXT NOT NULL DEFAULT '';
      CREATE INDEX jobs_owner_archived ON jobs(owner_id, archived_at);
    `,
  },
  {
    // 1.19: notifications are ntfy only; Home Assistant webhooks (the address holds a secret id) are forgotten
    version: 8,
    sql: `DELETE FROM settings WHERE substr(key, 1, 10) = 'ha_webhook';`,
  },
];

export function openDatabase(dataDir: string): DB {
  const db = new DatabaseSync(path.join(dataDir, "cv-matcher.sqlite"));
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
