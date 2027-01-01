/** A song's own sound file: add or replace, play, shift against the lyrics, remove. Each loads the song by its
 *  owner first, so someone else's is 404 like an unknown one [A01-2]. */
import { Router, type Response } from "express";
import { z } from "zod";
import { MAX_AUDIO, MAX_AUDIO_TOTAL, type AudioStore } from "../audio.js";
import type { DB } from "../db.js";
import { badRequest, ctx, HttpError, notFound } from "../security/http.js";
import { logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { idParam, parseBody } from "../validation.js";
import { oneLine, songView, type SongRow } from "./songs.js";

export function audioRouter(getDb: () => DB, store: AudioStore): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const load = (db: DB, res: Response, id: string): SongRow => {
    const s = db.prepare("SELECT * FROM songs WHERE id = ? AND owner_id = ?").get(id, me(res)) as unknown as SongRow | undefined;
    if (!s) throw notFound();
    return s;
  };

  r.put("/songs/:id/audio", rateLimit("audio", 60, 10 * 60_000), async (req, res) => {
    const db = getDb(), id = idParam(req, "id");
    load(db, res, id);
    const name = oneLine(200).safeParse(req.query.name ?? "");
    if (!name.success) throw badRequest("The file's name can't be used.");
    if (!req.is("application/octet-stream")) throw new HttpError(415, "bad_file", "Send the file itself.");
    if (Number(req.get("content-length") ?? 0) > MAX_AUDIO) throw new HttpError(413, "too_large", "A song file can be at most 60 MB.");
    const used = (db.prepare("SELECT COALESCE(SUM(audio_bytes), 0) AS n FROM songs WHERE owner_id = ? AND id <> ?").get(me(res), id) as { n: number }).n;
    const room = MAX_AUDIO_TOTAL - used;
    if (room <= 0) throw new HttpError(409, "too_many", "Your song files take up all the room this app gives them. Remove some first.");
    const f = await store.save(req, Math.min(MAX_AUDIO, room)).catch((e) => { res.setHeader("Connection", "close"); req.resume(); throw e; });
    // the song may have been deleted, or given another file, while this one came in
    const old = db.prepare("SELECT audio_id FROM songs WHERE id = ? AND owner_id = ?").get(id, me(res)) as { audio_id: string | null } | undefined;
    if (!old) { store.remove(f.id); throw notFound(); }
    try {
      db.prepare("UPDATE songs SET audio_id = ?, audio_name = ?, audio_mime = ?, audio_bytes = ?, audio_offset = 0, updated_at = ? WHERE id = ? AND owner_id = ?")
        .run(f.id, name.data, f.mime, f.bytes, Date.now(), id, me(res));
    } catch (e) { store.remove(f.id); throw e; }
    store.remove(old.audio_id);
    res.json({ song: songView(load(db, res, id)) });
  });

  r.get("/songs/:id/audio", (req, res, next) => {
    const s = load(getDb(), res, idParam(req, "id"));
    if (!s.audio_id) throw notFound();
    res.setHeader("Content-Type", s.audio_mime!);
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Content-Disposition", "inline");
    // sendFile answers Range requests, which players need to jump around in a song
    res.sendFile(store.path(s.audio_id), { cacheControl: false, lastModified: false, dotfiles: "allow" }, (e) => {
      if (!e || res.headersSent) return;
      next((e as NodeJS.ErrnoException).code === "ENOENT" ? notFound() : e);
    });
  });

  r.put("/songs/:id/audio/offset", (req, res) => {
    const db = getDb(), s = load(db, res, idParam(req, "id"));
    if (!s.audio_id) throw notFound();
    const b = parseBody(z.object({ offsetMs: z.number().int().min(-600_000).max(600_000) }).strict(), req.body);
    db.prepare("UPDATE songs SET audio_offset = ?, updated_at = ? WHERE id = ? AND owner_id = ?").run(b.offsetMs, Date.now(), s.id, me(res));
    res.json({ song: songView(load(db, res, s.id)) });
  });

  r.delete("/songs/:id/audio", (req, res) => {
    const db = getDb(), s = load(db, res, idParam(req, "id"));
    db.prepare("UPDATE songs SET audio_id = NULL, audio_name = '', audio_mime = NULL, audio_bytes = 0, audio_offset = 0, updated_at = ? WHERE id = ? AND owner_id = ?").run(Date.now(), s.id, me(res));
    store.remove(s.audio_id);
    if (s.audio_id) logSecurityEvent(db, "delete", ctx(req, res), { what: "song_file", songId: s.id });
    res.json({ song: songView(load(db, res, s.id)) });
  });
  return r;
}
