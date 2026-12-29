/**
 * Setlists: list, add, read, edit (name, date, note and the whole order at once), the stage copy with every
 * song's lyrics, delete. Scoped to the signed-in person like the songs [A01-2].
 */
import { Router, type Response } from "express";
import { z } from "zod";
import { tx, type DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { idParam, parseBody } from "../validation.js";
import { manyLines, oneLine, songSummary, songView, type SongRow } from "./songs.js";

const MAX_SETLISTS = 300;
const MAX_ITEMS = 200;

export interface SetlistRow { id: string; owner_id: string; name: string; gig_date: string | null; note: string; created_at: number; updated_at: number }
interface ItemRow { song_id: string | null; break_minutes: number | null }

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date as YYYY-MM-DD.")
  .refine((d) => { const t = Date.parse(`${d}T00:00:00Z`); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; }, "That date doesn't exist.");
const details = { name: oneLine(120).min(1, "Enter a name."), date: day.nullable().default(null), note: manyLines(2000).default("") };
const item = z.union([z.object({ songId: z.uuid() }).strict(), z.object({ breakMinutes: z.number().int().min(1).max(180) }).strict()]);
const createSchema = z.object({ ...details, items: z.array(item).max(MAX_ITEMS).default([]) }).strict();
const editSchema = z.object({ ...details, items: z.array(item).max(MAX_ITEMS) }).strict();

function songRows(db: DB, setlistId: string): { row: ItemRow; song: SongRow | null }[] {
  const items = db.prepare("SELECT song_id, break_minutes FROM setlist_items WHERE setlist_id = ? ORDER BY position").all(setlistId) as unknown as ItemRow[];
  const songs = new Map((db.prepare("SELECT s.* FROM songs s WHERE s.id IN (SELECT song_id FROM setlist_items WHERE setlist_id = ?)").all(setlistId) as unknown as SongRow[]).map((s) => [s.id, s]));
  return items.map((row) => ({ row, song: row.song_id ? songs.get(row.song_id) ?? null : null }));
}
export const itemsOf = (db: DB, id: string) => songRows(db, id).map(({ row, song }) => (song ? { song: songSummary(song), breakMinutes: null } : { song: null, breakMinutes: row.break_minutes }));

export function setlistsRouter(getDb: () => DB): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const load = (db: DB, res: Response, id: string): SetlistRow => {
    const l = db.prepare("SELECT * FROM setlists WHERE id = ? AND owner_id = ?").get(id, me(res)) as unknown as SetlistRow | undefined;
    if (!l) throw notFound();
    return l;
  };
  const head = (l: SetlistRow) => ({ id: l.id, name: l.name, date: l.gig_date, note: l.note, updatedAt: l.updated_at });
  const view = (db: DB, l: SetlistRow) => ({ ...head(l), items: itemsOf(db, l.id) });
  type Items = z.infer<typeof item>[];
  const checkSongs = (db: DB, res: Response, items: Items) => {
    const mine = new Set((db.prepare("SELECT id FROM songs WHERE owner_id = ?").all(me(res)) as { id: string }[]).map((s) => s.id));
    if (items.some((i) => "songId" in i && !mine.has(i.songId))) throw new HttpError(400, "bad_request", "A song in this setlist no longer exists. Reload the setlist and try again.");
  };
  const writeItems = (db: DB, id: string, items: Items) => {
    db.prepare("DELETE FROM setlist_items WHERE setlist_id = ?").run(id);
    const add = db.prepare("INSERT INTO setlist_items (setlist_id, position, song_id, break_minutes) VALUES (?, ?, ?, ?)");
    items.forEach((i, n) => add.run(id, n, "songId" in i ? i.songId : null, "songId" in i ? null : i.breakMinutes));
  };

  r.get("/setlists", (_req, res) => {
    const rows = getDb().prepare(`SELECT l.*, COUNT(i.song_id) AS songs, COALESCE(SUM(s.duration_ms), 0) + COALESCE(SUM(i.break_minutes), 0) * 60000 AS total_ms, COUNT(i.song_id) - COUNT(s.duration_ms) AS unknown_length
      FROM setlists l LEFT JOIN setlist_items i ON i.setlist_id = l.id LEFT JOIN songs s ON s.id = i.song_id
      WHERE l.owner_id = ? GROUP BY l.id ORDER BY l.gig_date IS NULL, l.gig_date DESC, l.created_at DESC`).all(me(res)) as unknown as (SetlistRow & { songs: number; total_ms: number; unknown_length: number })[];
    res.json({ setlists: rows.map((l) => ({ ...head(l), songs: l.songs, totalMs: l.total_ms, unknownLength: l.unknown_length })) });
  });

  r.post("/setlists", (req, res) => {
    const db = getDb();
    const b = parseBody(createSchema, req.body);
    checkSongs(db, res, b.items);
    if ((db.prepare("SELECT COUNT(*) AS n FROM setlists WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_SETLISTS)
      throw new HttpError(409, "too_many", "That's the most setlists this app keeps. Delete old ones first.");
    const id = newId(), now = Date.now();
    tx(db, () => {
      db.prepare("INSERT INTO setlists (id, owner_id, name, gig_date, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, me(res), b.name, b.date, b.note, now, now);
      writeItems(db, id, b.items);
    });
    res.status(201).json({ setlist: view(db, load(db, res, id)) });
  });

  r.get("/setlists/:id", (req, res) => {
    const db = getDb();
    res.json({ setlist: view(db, load(db, res, idParam(req, "id"))) });
  });

  /** Everything the stage needs in one answer: the browser keeps it for a gig without internet. */
  r.get("/setlists/:id/stage", (req, res) => {
    const db = getDb();
    const l = load(db, res, idParam(req, "id"));
    res.json({ setlist: { ...head(l), items: songRows(db, l.id).map(({ row, song }) => (song ? { song: songView(song), breakMinutes: null } : { song: null, breakMinutes: row.break_minutes })) } });
  });

  r.put("/setlists/:id", (req, res) => {
    const db = getDb();
    const l = load(db, res, idParam(req, "id"));
    const b = parseBody(editSchema, req.body);
    checkSongs(db, res, b.items);
    tx(db, () => {
      db.prepare("UPDATE setlists SET name = ?, gig_date = ?, note = ?, updated_at = ? WHERE id = ? AND owner_id = ?").run(b.name, b.date, b.note, Date.now(), l.id, me(res));
      writeItems(db, l.id, b.items);
    });
    res.json({ setlist: view(db, load(db, res, l.id)) });
  });

  r.delete("/setlists/:id", (req, res) => {
    const db = getDb();
    const l = load(db, res, idParam(req, "id"));
    db.prepare("DELETE FROM setlists WHERE id = ? AND owner_id = ?").run(l.id, me(res));
    logSecurityEvent(db, "delete", ctx(req, res), { what: "setlist", setlistId: l.id });
    res.json({ ok: true });
  });

  return r;
}
