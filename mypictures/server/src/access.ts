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
/** The folders one photo or video is in (it can be in several, or none). */
export function foldersOf(db: DB, photoId: string): string[] {
  return (db.prepare("SELECT folder_id FROM photo_folders WHERE photo_id = ?").all(photoId) as { folder_id: string }[]).map((r) => r.folder_id);
}
/** Which folders each of one person's photos and videos is in. */
export function folderMap(db: DB, ownerId: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of db.prepare("SELECT pf.photo_id, pf.folder_id FROM photo_folders pf JOIN photos p ON p.id = pf.photo_id WHERE p.owner_id = ? ORDER BY pf.added_at, pf.folder_id").all(ownerId) as { photo_id: string; folder_id: string }[])
    out.set(r.photo_id, [...(out.get(r.photo_id) ?? []), r.folder_id]);
  return out;
}
/**
 * The cover photos chosen for a folder, in order, that are still in it or in a folder below it (a photo taken out
 * later drops off the cover, so a shared folder's cover never shows anything outside the share).
 */
export function chosenCovers(db: DB, folderId: string): string[] {
  const ids = subtree(db, folderId);
  return (db.prepare(`SELECT c.photo_id FROM folder_covers c WHERE c.folder_id = ? AND EXISTS (SELECT 1 FROM photo_folders pf WHERE pf.photo_id = c.photo_id
    AND pf.folder_id IN (${ids.map(() => "?").join(",")})) ORDER BY c.position`).all(folderId, ...ids) as { photo_id: string }[]).map((r) => r.photo_id);
}
/** SQL that is true when photo `p` is in one of the given folders (one `?` per folder). */
export const inFolders = (n: number, alias = "photos") => `EXISTS (SELECT 1 FROM photo_folders pf WHERE pf.photo_id = ${alias}.id AND pf.folder_id IN (${Array.from({ length: n }, () => "?").join(",")}))`;

export function canSee(db: DB, p: { id: string; owner_id: string }, userId: string): boolean {
  if (p.owner_id === userId) return true;
  if (db.prepare("SELECT 1 FROM photo_access WHERE photo_id = ? AND user_id = ?").get(p.id, userId)) return true;
  const mine = foldersOf(db, p.id);
  if (!mine.length) return false;
  const shared = sharedFolderIds(db, userId);
  return mine.some((f) => shared.has(f));
}
