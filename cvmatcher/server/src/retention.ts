import { tx, type DB } from "./db.js";
import { readSettings } from "./settings.js";
import { candidateFiles } from "./routes/screening.js";
import { removeUpload } from "./security/uploads.js";
import { logError, logSecurityEvent } from "./security/log.js";

/** Deletes candidates (CV file, text, assessments) older than the retention period. 0 = keep. */
export function purgeExpired(db: DB, dataDir: string, now = Date.now()): number {
  const days = readSettings(db).retentionDays;
  if (!days) return 0;
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  const files = tx(db, () => {
    const names = candidateFiles(db, { olderThan: cutoff });
    db.prepare("DELETE FROM candidates WHERE created_at < ?").run(cutoff);
    return names;
  });
  for (const f of files) removeUpload(dataDir, f);
  const n = files.length;
  if (n > 0) logSecurityEvent(db, "retention_purge", { ip: "system", requestId: "retention" }, { count: n, days });
  return n;
}

export function scheduleRetention(getDb: () => DB | undefined, dataDir: string): NodeJS.Timeout {
  const run = () => {
    const db = getDb();
    if (!db) return;
    try {
      purgeExpired(db, dataDir);
    } catch (err) {
      logError("retention_failed", err);
    }
  };
  run();
  const t = setInterval(run, 6 * 60 * 60 * 1000);
  t.unref();
  return t;
}
