/**
 * Who may see what. A photo or video is visible to its owner, to people it was shared with directly, and
 * to people one of its folders (or a folder above it) was shared with. Shared folders are live: what is
 * added later is shared too. Everything else is "not found" [A01-2].
 */
import type { DB } from "./db.js";

/** A folder and every folder below it. */
export function subtree(db: DB, folderId: string): string[] {
  return (db.prepare(`WITH RECURSIVE t(id, depth) AS (SELECT ?, 0 UNION SELECT f.id, t.depth + 1 FROM folders f JOIN t ON f.parent_id = t.id WHERE t.depth < 10)
    SELECT id FROM t`).all(folderId) as { id: string }[]).map((r) => r.id);
}
/** Every folder someone can see because it, or a folder above it, was shared with them. */
export function sharedFolderIds(db: DB, userId: string): Set<string> {
  return new Set((db.prepare(`WITH RECURSIVE t(id, depth) AS (SELECT folder_id, 0 FROM folder_access WHERE user_id = ?
    UNION SELECT f.id, t.depth + 1 FROM folders f JOIN t ON f.parent_id = t.id WHERE t.depth < 10) SELECT id FROM t`).all(userId) as { id: string }[]).map((r) => r.id));
}
export function canSee(db: DB, p: { id: string; owner_id: string; folder_id: string | null }, userId: string): boolean {
  if (p.owner_id === userId) return true;
  if (db.prepare("SELECT 1 FROM photo_access WHERE photo_id = ? AND user_id = ?").get(p.id, userId)) return true;
  return !!p.folder_id && sharedFolderIds(db, userId).has(p.folder_id);
}
