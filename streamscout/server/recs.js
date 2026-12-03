"use strict";
// Recommendation feedback and history, stored in SQLite. Validation happens here [A05-4]. Everything here is
// the signed-in person's own: every query is scoped to them (people.js) [A01-2].

const HttpError = require("./security/http").HttpError;
const stripControl = require("./text").stripControl;
const { requireUser } = require("./people");

const KINDS = new Set(["watched", "dislike", "like"]);
const TYPES = new Set(["tv", "movie"]);

function makeRecs({ db }) {
  const q = {
    list: db.prepare("SELECT type, tmdb_id, kind, name, genres, poster, year, ts FROM rec_feedback WHERE user_id = ? ORDER BY ts DESC LIMIT 2000"),
    upsert: db.prepare("INSERT INTO rec_feedback (user_id, type, tmdb_id, kind, name, genres, poster, year, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, type, tmdb_id) DO UPDATE SET kind = excluded.kind, name = excluded.name, genres = excluded.genres, poster = CASE WHEN excluded.poster <> '' THEN excluded.poster ELSE rec_feedback.poster END, year = CASE WHEN excluded.year <> '' THEN excluded.year ELSE rec_feedback.year END, ts = excluded.ts"),
    wlList: db.prepare("SELECT type, tmdb_id, name, poster, year, ts FROM watchlist WHERE user_id = ? ORDER BY ts DESC LIMIT 500"),
    wlAdd: db.prepare("INSERT INTO watchlist (user_id, type, tmdb_id, name, poster, year, ts) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, type, tmdb_id) DO UPDATE SET name = excluded.name, poster = excluded.poster, year = excluded.year"),
    wlDel: db.prepare("DELETE FROM watchlist WHERE user_id = ? AND type = ? AND tmdb_id = ?"),
    wlCount: db.prepare("SELECT COUNT(*) AS n FROM watchlist WHERE user_id = ?"),
    wlClear: db.prepare("DELETE FROM watchlist WHERE user_id = ?"),
    del: db.prepare("DELETE FROM rec_feedback WHERE user_id = ? AND type = ? AND tmdb_id = ?"),
    shown: db.prepare("INSERT OR IGNORE INTO rec_shown (user_id, day, type, tmdb_id) VALUES (?, ?, ?, ?)"),
    recent: db.prepare("SELECT type, tmdb_id FROM rec_shown WHERE user_id = ? AND day < ? AND day >= ?"),
    prune: db.prepare("DELETE FROM rec_shown WHERE user_id = ? AND day < ?"),
    clearAll: db.prepare("DELETE FROM rec_feedback WHERE user_id = ?"),
    clearShown: db.prepare("DELETE FROM rec_shown WHERE user_id = ?"),
    seenList: db.prepare("SELECT tmdb_id, through FROM season_seen WHERE user_id = ?"),
    seenSet: db.prepare("INSERT INTO season_seen (user_id, tmdb_id, through) VALUES (?, ?, ?) ON CONFLICT(user_id, tmdb_id) DO UPDATE SET through = excluded.through"),
    seenCount: db.prepare("SELECT COUNT(*) AS n FROM season_seen WHERE user_id = ?"),
    seenClear: db.prepare("DELETE FROM season_seen WHERE user_id = ?"),
  };
  // a poster is only ever a TMDB image URL (shown through the app's image proxy) [A05-3]
  const TMDB_IMG = /^https:\/\/image\.tmdb\.org\/t\/p\/w\d{2,3}\/[A-Za-z0-9_-]{1,100}\.(jpg|jpeg|png|webp)$/;
  const cleanPoster = (v) => {
    if (typeof v !== "string" || v.length > 300) return "";
    let u = v;
    if (v.startsWith("/api/img?u=")) { try { u = decodeURIComponent(v.slice("/api/img?u=".length)); } catch { return ""; } }
    return TMDB_IMG.test(u) ? `/api/img?u=${encodeURIComponent(u)}` : "";
  };
  const cleanYear = (v) => (typeof v === "string" && /^\d{4}$/.test(v) ? v : "");
  const title = (body) => {
    const type = body && body.type, id = Number(body && body.id);
    if (!TYPES.has(type)) throw new HttpError(400, "type must be tv or movie.");
    if (!Number.isInteger(id) || id <= 0 || id > 1e10) throw new HttpError(400, "Invalid title id.");
    return { type, id, name: stripControl(typeof body.name === "string" ? body.name : "").slice(0, 200), poster: cleanPoster(body.poster), year: cleanYear(body.year) };
  };
  const parseGenres = (t) => { try { const v = JSON.parse(t); return Array.isArray(v) ? v.filter(Number.isInteger) : []; } catch { return []; } };
  const dayMinus = (day, n) => new Date(Date.parse(day + "T00:00:00Z") - n * 86400e3).toISOString().slice(0, 10);

  return {
    feedback() {
      return q.list.all(requireUser()).map((r) => ({ type: r.type, id: String(r.tmdb_id), kind: r.kind, name: r.name, genres: parseGenres(r.genres), poster: r.poster || null, year: r.year, ts: r.ts }));
    },
    setFeedback(body) {
      const type = body && body.type, kind = body && body.kind, id = Number(body && body.id);
      if (!TYPES.has(type)) throw new HttpError(400, "type must be tv or movie.");
      if (!KINDS.has(kind)) throw new HttpError(400, "kind must be watched, dislike or like.");
      if (!Number.isInteger(id) || id <= 0 || id > 1e10) throw new HttpError(400, "Invalid title id.");
      const { name, poster, year } = title(body);
      const genres = Array.isArray(body.genres) ? body.genres.filter((g) => Number.isInteger(g) && g > 0 && g < 100000).slice(0, 10) : [];
      const me = requireUser();
      q.upsert.run(me, type, id, kind, name, JSON.stringify(genres), poster, year, Date.now());
      if (kind === "watched") q.wlDel.run(me, type, id); // seen it: off the watch list
    },
    clearFeedback(type, id) {
      if (!TYPES.has(type) || !Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid title.");
      q.del.run(requireUser(), type, id);
    },
    /** Titles shown in the 14 days before `day`, as "type:id". */
    recent(day) {
      return new Set(q.recent.all(requireUser(), day, dayMinus(day, 14)).map((r) => `${r.type}:${r.tmdb_id}`));
    },
    markShown(day, items) {
      const me = requireUser();
      for (const it of items) q.shown.run(me, day, it.type, Number(it.id));
      q.prune.run(me, dayMinus(day, 60));
    },
    clearAll() { const me = requireUser(); q.clearAll.run(me); q.clearShown.run(me); q.wlClear.run(me); q.seenClear.run(me); },
    watchlist() {
      return q.wlList.all(requireUser()).map((r) => ({ type: r.type, id: String(r.tmdb_id), name: r.name, poster: r.poster || null, year: r.year, ts: r.ts }));
    },
    addToWatchlist(body) {
      const t = title(body);
      const me = requireUser();
      if (q.wlCount.get(me).n >= 500) throw new HttpError(409, "Your watch list is full (500 titles).");
      q.wlAdd.run(me, t.type, t.id, t.name, t.poster, t.year, Date.now());
    },
    removeFromWatchlist(type, id) {
      if (!TYPES.has(type) || !Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid title.");
      q.wlDel.run(requireUser(), type, id);
    },
    /** New seasons you've marked as seen: series id -> the episode date you've caught up to. */
    seasonsSeen() {
      return new Map(q.seenList.all(requireUser()).map((r) => [String(r.tmdb_id), r.through]));
    },
    markSeasonSeen(body) {
      const id = Number(body && body.id), through = body && body.date;
      if (!Number.isInteger(id) || id <= 0 || id > 1e10) throw new HttpError(400, "Invalid title id.");
      if (typeof through !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(through)) throw new HttpError(400, "date must be YYYY-MM-DD.");
      const me = requireUser();
      if (q.seenCount.get(me).n >= 2000) throw new HttpError(409, "Too many series marked as seen.");
      q.seenSet.run(me, id, through);
    },
  };
}

module.exports = { makeRecs };
