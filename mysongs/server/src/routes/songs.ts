/**
 * Songs: list, add, read, edit, line timings, delete. Every route is behind the session and CSRF middleware
 * (app.ts), and every query is scoped to the signed-in person: someone else's song is 404 [A01-2].
 */
import { Router, type Response } from "express";
import { z } from "zod";
import type { AudioStore } from "../audio.js";
import type { DB } from "../db.js";
import { newId } from "../security/crypto.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { keepTimings, MAX_LINE, MAX_LINES, MAX_LYRICS, sungLines } from "../shared/lyrics.js";
import { idParam, parseBody } from "../validation.js";

const MAX_SONGS = 2000;
const HOUR = 3_600_000;

export interface SongRow {
  id: string; owner_id: string; title: string; artist: string; lyrics: string; song_key: string; bpm: number | null; note: string; tags: string;
  mode: "learned" | "steady" | "hand"; lpm: number | null; duration_ms: number | null; timings: string; audio_id: string | null; audio_name: string; audio_mime: string | null; audio_bytes: number; audio_offset: number; capo: number; created_at: number; updated_at: number;
}

const summary = (s: SongRow) => ({
  id: s.id, title: s.title, artist: s.artist, key: s.song_key, bpm: s.bpm, capo: s.capo, tags: JSON.parse(s.tags) as string[], mode: s.mode, lpm: s.lpm, durationMs: s.duration_ms,
  lines: sungLines(s.lyrics).length, timed: (JSON.parse(s.timings) as unknown[]).some((t) => t !== null), updatedAt: s.updated_at,
  audio: s.audio_id ? { id: s.audio_id, name: s.audio_name, bytes: s.audio_bytes, offsetMs: s.audio_offset } : null,
});
export const songSummary = summary;
export const songView = (s: SongRow) => ({ ...summary(s), lyrics: s.lyrics, note: s.note, timings: JSON.parse(s.timings) as (number | null)[] });

/** One line of plain text. It is only ever shown as text; control characters never belong in it. */
export const oneLine = (max: number) => z.string().trim().max(max).regex(/^[^\u0000-\u001f\u007f]*$/, "Use plain text.");
export const manyLines = (max: number) => z.string().max(max).regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/, "Use plain text.").transform((s) => s.replace(/\r\n?/g, "\n").trimEnd());

const songSchema = z.object({
  title: oneLine(150).min(1, "Enter the title."),
  artist: oneLine(150).default(""),
  lyrics: manyLines(MAX_LYRICS).refine((l) => { const all = l.split("\n"); return all.length <= MAX_LINES && all.every((x) => x.length <= MAX_LINE); }, `Lyrics can have ${MAX_LINES} lines of ${MAX_LINE} characters.`).default(""),
  key: oneLine(12).default(""),
  bpm: z.number().int().min(20).max(400).nullable().default(null),
  capo: z.number().int().min(0).max(11).default(0),
  note: manyLines(2000).default(""),
  tags: z.array(oneLine(30).min(1)).max(10).default([]),
  mode: z.enum(["learned", "steady", "hand"]).default("steady"),
  lpm: z.number().int().min(2).max(120).nullable().default(null),
  durationMs: z.number().int().min(1000).max(HOUR).nullable().default(null),
}).strict();

const timingsSchema = z.array(z.number().int().min(0).max(HOUR).nullable()).max(MAX_LINES)
  .refine((t) => { const set = t.filter((x) => x !== null); return set.every((x, i) => i === 0 || x >= set[i - 1]!); }, "Each line must start after the one before it.");
const withTimings = songSchema.extend({ timings: timingsSchema.default([]) });
const timingSchema = z.object({ timings: timingsSchema, durationMs: z.number().int().min(1000).max(HOUR).nullable() }).strict();

export function songsRouter(getDb: () => DB, store: AudioStore): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const load = (db: DB, res: Response, id: string): SongRow => {
    const s = db.prepare("SELECT * FROM songs WHERE id = ? AND owner_id = ?").get(id, me(res)) as unknown as SongRow | undefined;
    if (!s) throw notFound();
    return s;
  };
  const fits = (lyrics: string, timings: unknown[]) => {
    if (timings.length && timings.length !== sungLines(lyrics).length) throw new HttpError(400, "bad_request", "The timing doesn't match the number of lines. Reload the song and try again.");
  };

  r.get("/songs", (_req, res) => {
    const rows = getDb().prepare("SELECT * FROM songs WHERE owner_id = ? ORDER BY title COLLATE NOCASE, artist COLLATE NOCASE").all(me(res)) as unknown as SongRow[];
    res.json({ songs: rows.map(summary) });
  });

  /** Add a song; an import may bring its line timings along (LRC files). */
  r.post("/songs", (req, res) => {
    const db = getDb();
    const b = parseBody(withTimings, req.body);
    fits(b.lyrics, b.timings);
    if ((db.prepare("SELECT COUNT(*) AS n FROM songs WHERE owner_id = ?").get(me(res)) as { n: number }).n >= MAX_SONGS)
      throw new HttpError(409, "too_many", "That's the most songs this app keeps. Delete some first.");
    const id = newId(), now = Date.now();
    db.prepare(`INSERT INTO songs (id, owner_id, title, artist, lyrics, song_key, bpm, capo, note, tags, mode, lpm, duration_ms, timings, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, me(res), b.title, b.artist, b.lyrics, b.key, b.bpm, b.capo, b.note, JSON.stringify([...new Set(b.tags)]), b.mode, b.lpm, b.durationMs, JSON.stringify(b.timings), now, now);
    res.status(201).json({ song: songView(load(db, res, id)) });
  });

  r.get("/songs/:id", (req, res) => {
    const db = getDb();
    const s = load(db, res, idParam(req, "id"));
    const setlists = db.prepare("SELECT DISTINCT l.id, l.name FROM setlists l JOIN setlist_items i ON i.setlist_id = l.id WHERE i.song_id = ? AND l.owner_id = ? ORDER BY l.name COLLATE NOCASE").all(s.id, me(res));
    res.json({ song: songView(s), setlists });
  });

  /** Edit the song. When the words change, lines that are still there keep their time. */
  r.put("/songs/:id", (req, res) => {
    const db = getDb();
    const s = load(db, res, idParam(req, "id"));
    const b = parseBody(songSchema, req.body);
    const old = JSON.parse(s.timings) as (number | null)[];
    const timings = old.length && b.lyrics !== s.lyrics ? keepTimings(s.lyrics, b.lyrics, old) : old;
    db.prepare(`UPDATE songs SET title = ?, artist = ?, lyrics = ?, song_key = ?, bpm = ?, capo = ?, note = ?, tags = ?, mode = ?, lpm = ?, duration_ms = ?, timings = ?, updated_at = ? WHERE id = ? AND owner_id = ?`)
      .run(b.title, b.artist, b.lyrics, b.key, b.bpm, b.capo, b.note, JSON.stringify([...new Set(b.tags)]), b.mode, b.lpm, b.durationMs, JSON.stringify(timings.some((t) => t !== null) ? timings : []), Date.now(), s.id, me(res));
    res.json({ song: songView(load(db, res, s.id)) });
  });

  /** Save the taught timing (and use it from now on), or clear it with an empty list. */
  r.put("/songs/:id/timing", (req, res) => {
    const db = getDb();
    const s = load(db, res, idParam(req, "id"));
    const b = parseBody(timingSchema, req.body);
    fits(s.lyrics, b.timings);
    const taught = b.timings.some((t) => t !== null);
    db.prepare("UPDATE songs SET timings = ?, duration_ms = ?, mode = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
      .run(JSON.stringify(taught ? b.timings : []), b.durationMs, taught ? "learned" : s.mode === "learned" ? "steady" : s.mode, Date.now(), s.id, me(res));
    res.json({ song: songView(load(db, res, s.id)) });
  });

  /** Deleting a song takes it out of every setlist too. */
  r.delete("/songs/:id", (req, res) => {
    const db = getDb();
    const s = load(db, res, idParam(req, "id"));
    db.prepare("DELETE FROM songs WHERE id = ? AND owner_id = ?").run(s.id, me(res));
    store.remove(s.audio_id);
    logSecurityEvent(db, "delete", ctx(req, res), { what: "song", songId: s.id });
    res.json({ ok: true });
  });

  return r;
}
