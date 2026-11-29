"use strict";
// Recommendation feedback and history, stored in SQLite. Validation happens here [A05-4].

const HttpError = require("./security/http").HttpError;
const stripControl = require("./text").stripControl;

const KINDS = new Set(["watched", "dislike", "like"]);
const TYPES = new Set(["tv", "movie"]);

function makeRecs({ db }) {
  const q = {
    list: db.prepare("SELECT type, tmdb_id, kind, name, genres, ts FROM rec_feedback ORDER BY ts DESC LIMIT 500"),
    upsert: db.prepare("INSERT INTO rec_feedback (type, tmdb_id, kind, name, genres, ts) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(type, tmdb_id) DO UPDATE SET kind = excluded.kind, name = excluded.name, genres = excluded.genres, ts = excluded.ts"),
    del: db.prepare("DELETE FROM rec_feedback WHERE type = ? AND tmdb_id = ?"),
    shown: db.prepare("INSERT OR IGNORE INTO rec_shown (day, type, tmdb_id) VALUES (?, ?, ?)"),
    recent: db.prepare("SELECT type, tmdb_id FROM rec_shown WHERE day < ? AND day >= ?"),
    prune: db.prepare("DELETE FROM rec_shown WHERE day < ?"),
    clearAll: db.prepare("DELETE FROM rec_feedback"),
    clearShown: db.prepare("DELETE FROM rec_shown"),
  };
  const parseGenres = (t) => { try { const v = JSON.parse(t); return Array.isArray(v) ? v.filter(Number.isInteger) : []; } catch { return []; } };
  const dayMinus = (day, n) => new Date(Date.parse(day + "T00:00:00Z") - n * 86400e3).toISOString().slice(0, 10);

  return {
    feedback() {
      return q.list.all().map((r) => ({ type: r.type, id: String(r.tmdb_id), kind: r.kind, name: r.name, genres: parseGenres(r.genres), ts: r.ts }));
    },
    setFeedback(body) {
      const type = body && body.type, kind = body && body.kind, id = Number(body && body.id);
      if (!TYPES.has(type)) throw new HttpError(400, "type must be tv or movie.");
      if (!KINDS.has(kind)) throw new HttpError(400, "kind must be watched, dislike or like.");
      if (!Number.isInteger(id) || id <= 0 || id > 1e10) throw new HttpError(400, "Invalid title id.");
      const name = stripControl(typeof body.name === "string" ? body.name : "").slice(0, 200);
      const genres = Array.isArray(body.genres) ? body.genres.filter((g) => Number.isInteger(g) && g > 0 && g < 100000).slice(0, 10) : [];
      q.upsert.run(type, id, kind, name, JSON.stringify(genres), Date.now());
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
    clearAll() { q.clearAll.run(); q.clearShown.run(); },
  };
}

module.exports = { makeRecs };
