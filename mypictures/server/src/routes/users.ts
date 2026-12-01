/**
 * People on this app. The first account (made at setup) is the admin: only it can add or remove people,
 * and only with the password confirmed in the last 5 minutes [A06-4]. Others see the list of names only.
 * A new person gets recovery codes, shown once to the admin to pass on (no e-mail needed) [A07-7].
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { generateRecoveryCodes, policyError, requireRecentAuth, usernameSchema } from "../security/auth.js";
import { newId } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { hashPassword } from "../security/passwords.js";
import { rateLimit } from "../security/ratelimit.js";
import { idParam, parseBody } from "../validation.js";
import { fileStore } from "./photos.js";

const MAX_USERS = 50;

export const adminId = (db: DB) => (db.prepare("SELECT id FROM users ORDER BY created_at, rowid LIMIT 1").get() as { id: string } | undefined)?.id;

export function usersRouter(getDb: () => DB, dataDir: string): Router {
  const r = Router();
  const store = fileStore(dataDir);
  const requireAdmin = (req: Request, res: Response) => {
    const db = getDb();
    if (adminId(db) !== res.locals.userId) {
      logSecurityEvent(db, "permission_denied", ctx(req, res), { what: "people" });
      throw new HttpError(403, "forbidden", "Only the person who set up the app can do this.");
    }
  };

  r.get("/users", (_req, res) => {
    const db = getDb();
    const admin = adminId(db);
    const rows = db.prepare("SELECT u.id, u.username, u.created_at, (SELECT COUNT(*) FROM photos p WHERE p.owner_id = u.id) AS photos FROM users u ORDER BY u.created_at").all() as { id: string; username: string; created_at: number; photos: number }[];
    res.json({
      isAdmin: admin === res.locals.userId,
      users: rows.map((u) => ({ id: u.id, name: u.username, admin: u.id === admin, me: u.id === res.locals.userId, createdAt: u.created_at, photos: u.photos })),
    });
  });

  r.post("/users", rateLimit("users-add", 20, 60 * 60_000), requireRecentAuth, async (req, res) => {
    requireAdmin(req, res);
    const db = getDb();
    const b = parseBody(z.object({ username: usernameSchema, password: z.string().min(1).max(512) }).strict(), req.body);
    const weak = policyError(b.password, b.username);
    if (weak) throw weak;
    if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(b.username)) throw new HttpError(409, "taken", "That username is taken.");
    const hash = await hashPassword(b.password);
    const id = newId(), now = Date.now();
    const codes = tx(db, () => {
      if ((db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n >= MAX_USERS) throw new HttpError(409, "too_many", "That's the most people this app holds.");
      db.prepare("INSERT INTO users (id, username, display_name, password_hash, failed_in_row, locked, created_at, password_changed_at) VALUES (?, ?, ?, ?, 0, 0, ?, ?)").run(id, b.username, b.username, hash, now, now);
      return generateRecoveryCodes(db, id);
    });
    logSecurityEvent(db, "user_created", ctx(req, res), { newUserId: id });
    res.status(201).json({ id, recoveryCodes: codes });
  });

  /** Removes the person, their photos (files too) and their links. Not the admin. */
  r.delete("/users/:id", requireRecentAuth, (req, res) => {
    requireAdmin(req, res);
    const db = getDb();
    const id = idParam(req, "id");
    if (id === res.locals.userId) throw new HttpError(400, "bad_request", "You can't remove yourself.");
    if (!db.prepare("SELECT 1 FROM users WHERE id = ?").get(id)) throw notFound();
    const files = db.prepare("SELECT stored_name, thumb_name FROM photos WHERE owner_id = ?").all(id) as { stored_name: string; thumb_name: string | null }[];
    tx(db, () => { db.prepare("DELETE FROM users WHERE id = ?").run(id); });
    store.remove(files.flatMap((f) => [f.stored_name, f.thumb_name]));
    logSecurityEvent(db, "user_deleted", ctx(req, res), { removedUserId: id, photos: files.length });
    res.json({ ok: true });
  });

  return r;
}
