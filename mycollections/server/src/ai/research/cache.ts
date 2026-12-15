/**
 * Search answers kept on this Umbrel for a week (1.9.0): the same web search or the same photo in the image search
 * is answered from here, without a paid search or the wait. Only answers that came back (a search that found nothing included) are kept; errors never are. The key
 * is a SHA-256 of what was asked (the service, the words or the photo's bytes), so no search words are stored in
 * the clear as keys; the answers are the services' results (untrusted data, already capped by the callers) [C-06].
 * The table is small and rebuilt by itself: oldest rows go first past MAX_ROWS, and expired rows on every write.
 */
import crypto from "node:crypto";
import type { DB } from "../../db.js";

export const CACHE_TTL = 7 * 24 * 3600_000;
const MAX_ROWS = 200;

export const cacheKey = (kind: string, parts: (string | Buffer)[]) => {
  const h = crypto.createHash("sha256").update(kind);
  for (const p of parts) h.update("\u0000").update(p);
  return h.digest("hex");
};

/** The cached answer for this key, if it is younger than the TTL. */
export function cacheGet<T>(db: DB, key: string, now = Date.now()): T | undefined {
  const row = db.prepare("SELECT at, body FROM search_cache WHERE key = ?").get(key) as { at: number; body: string } | undefined;
  if (!row || now - row.at > CACHE_TTL) return undefined;
  try { return JSON.parse(row.body) as T; } catch { return undefined; }
}

export function cachePut(db: DB, key: string, kind: string, value: unknown, now = Date.now()): void {
  db.prepare("INSERT INTO search_cache (key, kind, at, body) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET kind = excluded.kind, at = excluded.at, body = excluded.body")
    .run(key, kind, now, JSON.stringify(value));
  db.prepare("DELETE FROM search_cache WHERE at < ?").run(now - CACHE_TTL);
  db.prepare("DELETE FROM search_cache WHERE key IN (SELECT key FROM search_cache ORDER BY at DESC LIMIT -1 OFFSET ?)").run(MAX_ROWS);
}

/** Answer from the cache, or ask and keep the answer when `keep` says it is worth keeping. */
export async function cached<T>(db: DB, kind: string, parts: (string | Buffer)[], ask: () => Promise<T>, keep: (v: T) => boolean): Promise<{ value: T; hit: boolean }> {
  const key = cacheKey(kind, parts);
  const hit = cacheGet<T>(db, key);
  if (hit !== undefined) return { value: hit, hit: true };
  const value = await ask();
  if (keep(value)) cachePut(db, key, kind, value);
  return { value, hit: false };
}
