"use strict";
// Recommendation feedback and history, stored in SQLite. Validation happens here [A05-4].

const HttpError = require("./security/http").HttpError;
const stripControl = require("./text").stripControl;

const KINDS = new Set(["watched", "dislike", "like"]);
const TYPES = new Set(["tv", "movie"]);

function makeRecs({ db }) {
  const q = {
    list: db.prepare("SELECT type, tmdb_id, kind, name, genres, poster, year, ts FROM rec_feedback ORDER BY ts DESC LIMIT 2000"),
    upsert: db.prepare("INSERT INTO rec_feedback (type, tmdb_id, kind, name, genres, poster, year, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(type, tmdb_id) DO UPDATE SET kind = excluded.kind, name = excluded.name, genres = excluded.genres, poster = CASE WHEN excluded.poster <> '' THEN excluded.poster ELSE rec_feedback.poster END, year = CASE WHEN excluded.year <> '' THEN excluded.year ELSE rec_feedback.year END, ts = excluded.ts"),
    wlList: db.prepare("SELECT type, tmdb_id, name, poster, year, ts FROM watchlist ORDER BY ts DESC LIMIT 500"),
    wlAdd: db.prepare("INSERT INTO watchlist (type, tmdb_id, name, poster, year, ts) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(type, tmdb_id) DO UPDATE SET name = excluded.name, poster = excluded.poster, year = excluded.year"),
    wlDel: db.prepare("DELETE FROM watchlist WHERE type = ? AND tmdb_id = ?"),
    wlCount: db.prepare("SELECT COUNT(*) AS n FROM watchlist"),
    wlClear: db.prepare("DELETE FROM watchlist"),
    del: db.prepare("DELETE FROM rec_feedback WHERE type = ? AND tmdb_id = ?"),
    shown: db.prepare("INSERT OR IGNORE INTO rec_shown (day, type, tmdb_id) VALUES (?, ?, ?)"),
    recent: db.prepare("SELECT type, tmdb_id FROM rec_shown WHERE day < ? AND day >= ?"),
    prune: db.prepare("DELETE FROM rec_shown WHERE day < ?"),
    clearAll: db.prepare("DELETE FROM rec_feedback"),
    clearShown: db.prepare("DELETE FROM rec_shown"),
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
      return q.list.all().map((r) => ({ type: r.type, id: String(r.tmdb_id), kind: r.kind, name: r.name, genres: parseGenres(r.genres), poster: r.poster || null, year: r.year, ts: r.ts }));
    },
    setFeedback(body) {
      const type = body && body.type, kind = body && body.kind, id = Number(body && body.id);
      if (!TYPES.has(type)) throw new HttpError(400, "type must be tv or movie.");
      if (!KINDS.has(kind)) throw new HttpError(400, "kind must be watched, dislike or like.");
      if (!Number.isInteger(id) || id <= 0 || id > 1e10) throw new HttpError(400, "Invalid title id.");
      const { name, poster, year } = title(body);
      const genres = Array.isArray(body.genres) ? body.genres.filter((g) => Number.isInteger(g) && g > 0 && g < 100000).slice(0, 10) : [];
      q.upsert.run(type, id, kind, name, JSON.stringify(genres), poster, year, Date.now());
      if (kind === "watched") q.wlDel.run(type, id); // seen it: off the watch list
    },
    clearFeedback(type, id) {
      if (!TYPES.has(type) || !Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid title.");
      q.del.run(type, id);
    },
    /** Titles shown in the 14 days before `day`, as "type:id". */
    recent(day) {
      return new Set(q.recent.all(day, dayMinus(day, 14)).map((r) => `${r.type}:${r.tmdb_id}`));
    },
    markShown(day, items) {
      for (const it of items) q.shown.run(day, it.type, Number(it.id));
      q.prune.run(dayMinus(day, 60));
    },
    clearAll() { q.clearAll.run(); q.clearShown.run(); q.wlClear.run(); },
    watchlist() {
      return q.wlList.all().map((r) => ({ type: r.type, id: String(r.tmdb_id), name: r.name, poster: r.poster || null, year: r.year, ts: r.ts }));
    },
    addToWatchlist(body) {
      const t = title(body);
      if (q.wlCount.get().n >= 500) throw new HttpError(409, "Your watch list is full (500 titles).");
      q.wlAdd.run(t.type, t.id, t.name, t.poster, t.year, Date.now());
    },
    removeFromWatchlist(type, id) {
      if (!TYPES.has(type) || !Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid title.");
      q.wlDel.run(type, id);
    },
  };
}

module.exports = { makeRecs };
