/**
 * People on MyGallery are managed by the shared sign-in (security/auth.ts, /api/admin/users): admins approve
 * account requests, add and remove people. This file only says what goes with a removed person: their photos'
 * rows go by ON DELETE CASCADE, and their files on disk are removed once that delete is committed.
 */
import type { DB } from "../db.js";
import type { AuthOptions } from "../security/auth.js";
import { logInfo } from "../security/log.js";
import { fileStore } from "./photos.js";

export function removePersonFiles(dataDir: string): NonNullable<AuthOptions["onDeleteUser"]> {
  const store = fileStore(dataDir);
  return (db: DB, userId: string) => {
    const files = db.prepare("SELECT stored_name, thumb_name FROM photos WHERE owner_id = ?").all(userId) as { stored_name: string; thumb_name: string | null }[];
    return () => {
      store.remove(files.flatMap((f) => [f.stored_name, f.thumb_name]));
      logInfo("person_files_removed", { photos: files.length });
    };
  };
}
