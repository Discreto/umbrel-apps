/**
 * Who may see what. A photo or video is visible to its owner, to people it was shared with directly, to
 * people one of its folders (or a folder above it) was shared with, and to the owner of a folder it is in
 * (someone allowed to add to your shared folder puts their photo there for you to see). Shared folders are live: what is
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
/** Which of their own folders one person's photo or video is in (a folder of someone else's it was added to stays theirs). */
export function ownFoldersOf(db: DB, photoId: string, userId: string): string[] {
  return (db.prepare("SELECT pf.folder_id FROM photo_folders pf JOIN folders f ON f.id = pf.folder_id WHERE pf.photo_id = ? AND f.owner_id = ?").all(photoId, userId) as { folder_id: string }[]).map((r) => r.folder_id);
}
/** Which of their own folders each of one person's photos and videos is in. */
export function folderMap(db: DB, ownerId: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of db.prepare("SELECT pf.photo_id, pf.folder_id FROM photo_folders pf JOIN photos p ON p.id = pf.photo_id JOIN folders f ON f.id = pf.folder_id WHERE p.owner_id = ? AND f.owner_id = ? ORDER BY pf.added_at, pf.folder_id").all(ownerId, ownerId) as { photo_id: string; folder_id: string }[])
    out.set(r.photo_id, [...(out.get(r.photo_id) ?? []), r.folder_id]);
  return out;
}
/**
 * The cover photos chosen for a folder, in order, that are still in it or in a folder below it (a photo taken out
 * later drops off the cover, so a shared folder's cover never shows anything outside the share).
 */
export function chosenCovers(db: DB, folderId: string): string[] {
  const ids = subtree(db, folderId);
  return (db.prepare(`SELECT c.photo_id FROM folder_covers c JOIN photos p ON p.id = c.photo_id WHERE c.folder_id = ? AND p.trashed_at IS NULL AND EXISTS (SELECT 1 FROM photo_folders pf WHERE pf.photo_id = c.photo_id
    AND pf.folder_id IN (${ids.map(() => "?").join(",")})) ORDER BY c.position`).all(folderId, ...ids) as { photo_id: string }[]).map((r) => r.photo_id);
}
/** SQL that is true when photo `p` is in one of the given folders (one `?` per folder). */
export const inFolders = (n: number, alias = "photos") => `${alias}.trashed_at IS NULL AND EXISTS (SELECT 1 FROM photo_folders pf WHERE pf.photo_id = ${alias}.id AND pf.folder_id IN (${Array.from({ length: n }, () => "?").join(",")}))`;

export function canSee(db: DB, p: { id: string; owner_id: string; trashed_at?: number | null }, userId: string): boolean {
  if (p.owner_id === userId) return true;
  // in the owner's trash: nobody else sees it (it comes back for them if it's restored)
  if (p.trashed_at) return false;
  if (db.prepare("SELECT 1 FROM photo_access WHERE photo_id = ? AND user_id = ?").get(p.id, userId)) return true;
  const mine = foldersOf(db, p.id);
  if (!mine.length) return false;
  if (db.prepare(`SELECT 1 FROM folders WHERE owner_id = ? AND id IN (${mine.map(() => "?").join(",")})`).get(userId, ...mine)) return true;
  const shared = sharedFolderIds(db, userId);
  return mine.some((f) => shared.has(f));
}

/**
 * Whether someone may add photos and videos to this folder: it is theirs, or it (or a folder above it) was shared
 * with them with "can add" on. Anything else is false (the upload then lands outside folders, never in it).
 */
export function canAddTo(db: DB, userId: string, folderId: string): boolean {
  const f = db.prepare("SELECT owner_id FROM folders WHERE id = ?").get(folderId) as { owner_id: string } | undefined;
  if (!f) return false;
  if (f.owner_id === userId) return true;
  let cur: string | null = folderId;
  for (let depth = 0; cur && depth <= 10; depth++) {
    if (db.prepare("SELECT 1 FROM folder_access WHERE folder_id = ? AND user_id = ? AND can_add = 1").get(cur, userId)) return true;
    cur = (db.prepare("SELECT parent_id FROM folders WHERE id = ?").get(cur) as { parent_id: string | null } | undefined)?.parent_id ?? null;
  }
  return false;
}
