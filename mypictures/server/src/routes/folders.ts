/**
 * Folders: each person's own, nested (up to 6 levels); a photo or video can be in several folders, or none.
 * Behind the session and CSRF middleware. Someone else's folder is "not found" [A01-2].
 * Deleting a folder never deletes photos: its photos and subfolders move up to where the folder was.
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { idParam, parseBody } from "../validation.js";
import { chosenCovers, inFolders, subtree } from "../access.js";

const MAX_FOLDERS = 2000, MAX_DEPTH = 6;
const nameSchema = z.string().trim().min(1, "Give the folder a name.").max(80).regex(/^[^<>\u0000-\u001f/\\]+$/, "Folder names can't hold / \\ < or >.");
interface FolderRow { id: string; owner_id: string; parent_id: string | null; name: string; created_at: number }

export function foldersRouter(getDb: () => DB): Router {
  const r = Router();
  const me = (res: Response) => String(res.locals.userId);
  const mine = (db: DB, req: Request, res: Response, id: string) => {
    const f = db.prepare("SELECT * FROM folders WHERE id = ?").get(id) as FolderRow | undefined;
    if (!f) throw notFound();
    if (f.owner_id !== me(res)) { logSecurityEvent(db, "permission_denied", ctx(req, res), { what: "folder", folderId: id }); throw notFound(); }
    return f;
  };
  /** The chain of ids from a folder up to the top. */
  const ancestry = (db: DB, id: string | null) => {
    const out: string[] = [];
    for (let cur = id; cur && out.length <= MAX_DEPTH + 1; ) { out.push(cur); cur = (db.prepare("SELECT parent_id FROM folders WHERE id = ?").get(cur) as { parent_id: string | null } | undefined)?.parent_id ?? null; }
    return out;
  };
  const taken = (db: DB, owner: string, parent: string | null, name: string, except = "") =>
    !!db.prepare("SELECT 1 FROM folders WHERE owner_id = ? AND parent_id IS ? AND name = ? COLLATE NOCASE AND id <> ?").get(owner, parent, name, except);

  /** All your folders with how many items each holds directly, its subfolder count and up to 4 cover ids (chosen, or the latest). */
  r.get("/folders", (_req, res) => {
    const db = getDb();
    const rows = db.prepare("SELECT * FROM folders WHERE owner_id = ? ORDER BY name COLLATE NOCASE").all(me(res)) as unknown as FolderRow[];
    const counts = new Map((db.prepare("SELECT pf.folder_id, COUNT(*) AS n FROM photo_folders pf JOIN folders f ON f.id = pf.folder_id JOIN photos p ON p.id = pf.photo_id WHERE f.owner_id = ? AND p.trashed_at IS NULL GROUP BY pf.folder_id").all(me(res)) as { folder_id: string; n: number }[]).map((x) => [x.folder_id, x.n]));
    // a folder holding only subfolders shows pictures from them
    const covers = (id: string, depth = 0): string[] => {
      if (depth === 0) { const chosen = chosenCovers(db, id); if (chosen.length) return chosen; }
      const own = (db.prepare(`SELECT id FROM photos WHERE ${inFolders(1)} ORDER BY COALESCE(taken_at, uploaded_at) DESC LIMIT 4`).all(id) as { id: string }[]).map((x) => x.id);
      if (own.length >= 4 || depth >= MAX_DEPTH) return own;
      // the same item can be in a subfolder too: show it once
      for (const c of rows.filter((x) => x.parent_id === id)) { for (const x of covers(c.id, depth + 1)) if (!own.includes(x)) own.push(x); if (own.length >= 4) break; }
      return own.slice(0, 4);
    };
    // in none of your own folders (something you added to a folder shared with you still counts here)
    const loose = (db.prepare("SELECT COUNT(*) AS n FROM photos p WHERE owner_id = ? AND trashed_at IS NULL AND NOT EXISTS (SELECT 1 FROM photo_folders pf JOIN folders f ON f.id = pf.folder_id WHERE pf.photo_id = p.id AND f.owner_id = p.owner_id)").get(me(res)) as { n: number }).n;
    const total = (db.prepare("SELECT COUNT(*) AS n FROM photos WHERE owner_id = ? AND trashed_at IS NULL").get(me(res)) as { n: number }).n;
    // how many different items each folder holds with everything below it (an item in two subfolders counts once)
    const members = new Map<string, string[]>();
    for (const m of db.prepare("SELECT pf.folder_id, pf.photo_id FROM photo_folders pf JOIN folders f ON f.id = pf.folder_id JOIN photos p ON p.id = pf.photo_id WHERE f.owner_id = ? AND p.trashed_at IS NULL").all(me(res)) as { folder_id: string; photo_id: string }[])
      members.set(m.folder_id, [...(members.get(m.folder_id) ?? []), m.photo_id]);
    const below = new Map<string, Set<string>>();
    const gather = (id: string, depth = 0): Set<string> => {
      const hit = below.get(id);
      if (hit) return hit;
      const out = new Set(members.get(id) ?? []);
      if (depth <= MAX_DEPTH) for (const c of rows.filter((x) => x.parent_id === id)) for (const p of gather(c.id, depth + 1)) out.add(p);
      below.set(id, out);
      return out;
    };
    res.json({
      folders: rows.map((f) => ({ id: f.id, parentId: f.parent_id, name: f.name, count: counts.get(f.id) ?? 0, total: gather(f.id).size, subfolders: rows.filter((x) => x.parent_id === f.id).length, covers: covers(f.id),
        coverChosen: chosenCovers(db, f.id).length > 0,
        sharedWith: (db.prepare("SELECT COUNT(*) AS n FROM folder_access WHERE folder_id = ?").get(f.id) as { n: number }).n })),
      notInFolder: loose,
      total,
    });
  });

  // ---- sharing whole folders (live: what's added later is shared too). View-only, unless "can add" is on:
  // then the person may also upload into it (their photos stay theirs; they can't change or delete yours).
  r.get("/folders/:id/sharing", (req, res) => {
    const db = getDb();
    const f = mine(db, req, res, idParam(req, "id"));
    res.json({ people: (db.prepare("SELECT u.id, u.username, a.can_add FROM folder_access a JOIN users u ON u.id = a.user_id WHERE a.folder_id = ? ORDER BY u.username").all(f.id) as { id: string; username: string; can_add: number }[]).map((u) => ({ id: u.id, name: u.username, canAdd: u.can_add === 1 })) });
  });
  r.post("/folders/:id/share", (req, res) => {
    const db = getDb();
    const f = mine(db, req, res, idParam(req, "id"));
    const b = parseBody(z.object({ people: z.array(z.string().max(64)).min(1).max(50), share: z.boolean(), canAdd: z.boolean().optional() }).strict(), req.body);
    const people = b.people.map((pid) => { const u = db.prepare("SELECT id FROM users WHERE id = ?").get(pid) as { id: string } | undefined; if (!u || u.id === me(res)) throw notFound(); return u.id; });
    tx(db, () => {
      for (const u of people) {
        if (!b.share) db.prepare("DELETE FROM folder_access WHERE folder_id = ? AND user_id = ?").run(f.id, u);
        else if (b.canAdd === undefined) db.prepare("INSERT OR IGNORE INTO folder_access (folder_id, user_id, shared_at) VALUES (?, ?, ?)").run(f.id, u, Date.now());
        else db.prepare("INSERT INTO folder_access (folder_id, user_id, shared_at, can_add) VALUES (?, ?, ?, ?) ON CONFLICT (folder_id, user_id) DO UPDATE SET can_add = excluded.can_add")
          .run(f.id, u, Date.now(), b.canAdd ? 1 : 0);
      }
    });
    logSecurityEvent(db, "photos_shared", ctx(req, res), { folderId: f.id, people: people.length, share: b.share, ...(b.canAdd !== undefined ? { canAdd: b.canAdd } : {}) });
    res.json({ ok: true });
  });
  /** Folders other people shared with you (the shared ones themselves, not each folder below them). */
  r.get("/shared-folders", (_req, res) => {
    const db = getDb();
    const rows = db.prepare(`SELECT f.*, u.username AS owner, a.can_add FROM folder_access a JOIN folders f ON f.id = a.folder_id JOIN users u ON u.id = f.owner_id
      WHERE a.user_id = ? ORDER BY f.name COLLATE NOCASE`).all(me(res)) as unknown as (FolderRow & { owner: string; can_add: number })[];
    res.json({ folders: rows.map((f) => {
      const ids = subtree(db, f.id);
      const q = inFolders(ids.length);
      return { id: f.id, name: f.name, owner: f.owner, canAdd: f.can_add === 1,
        count: (db.prepare(`SELECT COUNT(*) AS n FROM photos WHERE ${q}`).get(...ids) as { n: number }).n,
        covers: ((c) => c.length ? c : (db.prepare(`SELECT id FROM photos WHERE ${q} ORDER BY COALESCE(taken_at, uploaded_at) DESC LIMIT 4`).all(...ids) as { id: string }[]).map((x) => x.id))(chosenCovers(db, f.id)) };
    }) });
  });

  r.post("/folders", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ name: nameSchema, parentId: z.string().max(64).nullable().default(null) }).strict(), req.body);
    if (b.parentId) { mine(db, req, res, b.parentId); if (ancestry(db, b.parentId).length >= MAX_DEPTH) throw new HttpError(400, "too_deep", "Folders can go 6 levels deep."); }
    if ((db.prepare("SELECT COUNT(*) AS n FROM folders WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_FOLDERS) throw new HttpError(409, "too_many", "That's the most folders you can have.");
    if (taken(db, me(res), b.parentId, b.name)) throw new HttpError(409, "exists", "There's already a folder with that name here.");
    const id = newId();
    db.prepare("INSERT INTO folders (id, owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?, ?)").run(id, me(res), b.parentId, b.name, Date.now());
    res.status(201).json({ id });
  });

  /** Rename, or move into another of your folders (or to the top: null), never into itself or below itself. */
  r.patch("/folders/:id", (req, res) => {
    const db = getDb();
    const f = mine(db, req, res, idParam(req, "id"));
    const b = parseBody(z.object({ name: nameSchema.optional(), parentId: z.string().max(64).nullable().optional() }).strict(), req.body);
    const parent = b.parentId === undefined ? f.parent_id : b.parentId;
    if (parent) {
      mine(db, req, res, parent);
      if (ancestry(db, parent).includes(f.id)) throw new HttpError(400, "bad_request", "A folder can't go inside itself.");
      const depthBelow = (id: string): number => 1 + Math.max(0, ...(db.prepare("SELECT id FROM folders WHERE parent_id = ?").all(id) as { id: string }[]).map((c) => depthBelow(c.id)));
      if (ancestry(db, parent).length + depthBelow(f.id) > MAX_DEPTH) throw new HttpError(400, "too_deep", "Folders can go 6 levels deep.");
    }
    const name = b.name ?? f.name;
    if (taken(db, me(res), parent, name, f.id)) throw new HttpError(409, "exists", "There's already a folder with that name here.");
    db.prepare("UPDATE folders SET name = ?, parent_id = ? WHERE id = ?").run(name, parent, f.id);
    res.json({ ok: true });
  });

  /**
   * Choose up to 4 photos or videos as the folder's cover, in order; each must be yours and in this folder or one
   * below it. An empty list goes back to the latest ones.
   */
  r.put("/folders/:id/cover", (req, res) => {
    const db = getDb();
    const f = mine(db, req, res, idParam(req, "id"));
    const b = parseBody(z.object({ ids: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).max(4) }).strict(), req.body);
    const inside = new Set(subtree(db, f.id));
    for (const pid of b.ids) {
      const p = db.prepare("SELECT owner_id FROM photos WHERE id = ?").get(pid) as { owner_id: string } | undefined;
      if (!p || p.owner_id !== me(res)) throw notFound();
      const where = (db.prepare("SELECT folder_id FROM photo_folders WHERE photo_id = ?").all(pid) as { folder_id: string }[]).map((x) => x.folder_id);
      if (!where.some((x) => inside.has(x))) throw new HttpError(400, "bad_request", "A cover can only use photos from this folder.");
    }
    tx(db, () => {
      db.prepare("DELETE FROM folder_covers WHERE folder_id = ?").run(f.id);
      [...new Set(b.ids)].forEach((pid, i) => db.prepare("INSERT INTO folder_covers (folder_id, photo_id, position) VALUES (?, ?, ?)").run(f.id, pid, i));
    });
    res.json({ ok: true });
  });

  /** Removes the folder only: what was in it moves up a level. */
  r.delete("/folders/:id", (req, res) => {
    const db = getDb();
    const f = mine(db, req, res, idParam(req, "id"));
    tx(db, () => {
      for (const c of db.prepare("SELECT id, name FROM folders WHERE parent_id = ?").all(f.id) as { id: string; name: string }[]) {
        // keep names unique where they land
        let name = c.name;
        for (let n = 2; taken(db, f.owner_id, f.parent_id, name, c.id); n++) name = `${c.name} (${n})`;
        db.prepare("UPDATE folders SET parent_id = ?, name = ? WHERE id = ?").run(f.parent_id, name, c.id);
      }
      // items go to the folder above (if they aren't there already); at the top they just leave this folder
      if (f.parent_id) db.prepare("INSERT OR IGNORE INTO photo_folders (photo_id, folder_id, added_at) SELECT photo_id, ?, added_at FROM photo_folders WHERE folder_id = ?").run(f.parent_id, f.id);
      db.prepare("DELETE FROM photo_folders WHERE folder_id = ?").run(f.id);
      db.prepare("DELETE FROM folders WHERE id = ?").run(f.id);
    });
    logSecurityEvent(db, "delete", ctx(req, res), { what: "folder", folderId: f.id });
    res.json({ ok: true });
  });

  return r;
}
