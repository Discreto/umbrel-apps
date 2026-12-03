"use strict";
/**
 * "Tell me when it streams": a movie, or one season of a series, that isn't on any streaming service anywhere
 * yet. Every 6 hours each open alert is checked against TMDB (as its owner, with the app's TMDB key); the first
 * time it streams somewhere, the owner gets a phone notification (notify.js) and the alert is marked done.
 * Per person at most MAX_ALERTS; one check looks at most MAX_CHECK alerts (the oldest checked first).
 */
const { HttpError } = require("./security/http");
const { runAs } = require("./people");
const { stripControl } = require("./text");
const countryName = (cc, lang) => { try { return new Intl.DisplayNames([lang === "pt" ? "pt-PT" : "en-GB"], { type: "region" }).of(cc) || cc; } catch { return cc; } };

const MAX_ALERTS = 100, MAX_CHECK = 200;
const EVERY = 6 * 3600e3;

function makeAlerts({ db, core, notify, logger }) {
  const q = {
    mine: db.prepare("SELECT type, tmdb_id, season, name, created_at, checked_at, notified_at, found FROM stream_alerts WHERE user_id = ? ORDER BY notified_at IS NULL DESC, created_at DESC"),
    count: db.prepare("SELECT COUNT(*) AS n FROM stream_alerts WHERE user_id = ? AND notified_at IS NULL"),
    add: db.prepare(`INSERT INTO stream_alerts (user_id, type, tmdb_id, season, name, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, type, tmdb_id, season) DO UPDATE SET name = excluded.name, notified_at = NULL, checked_at = NULL, found = ''`),
    del: db.prepare("DELETE FROM stream_alerts WHERE user_id = ? AND type = ? AND tmdb_id = ? AND season = ?"),
    open: db.prepare("SELECT user_id, type, tmdb_id, season, name FROM stream_alerts WHERE notified_at IS NULL ORDER BY checked_at IS NOT NULL, checked_at LIMIT ?"),
    checked: db.prepare("UPDATE stream_alerts SET checked_at = ? WHERE user_id = ? AND type = ? AND tmdb_id = ? AND season = ?"),
    done: db.prepare("UPDATE stream_alerts SET checked_at = ?, notified_at = ?, found = ? WHERE user_id = ? AND type = ? AND tmdb_id = ? AND season = ?"),
  };
  const view = (r) => ({ type: r.type, id: String(r.tmdb_id), season: r.season < 0 ? null : r.season, name: r.name, createdAt: r.created_at, checkedAt: r.checked_at, notifiedAt: r.notified_at, found: r.found });

  function parse(body) {
    const b = body && typeof body === "object" ? body : {};
    for (const k of Object.keys(b)) if (!["type", "id", "season", "name"].includes(k)) throw new HttpError(400, "Unknown field.");
    if (b.type !== "movie" && b.type !== "tv") throw new HttpError(400, "Pick a movie or a series.");
    const id = Number(b.id);
    if (!Number.isInteger(id) || id <= 0 || id > 1e10) throw new HttpError(400, "Invalid title.");
    let season = -1;
    if (b.type === "tv") { season = Number(b.season); if (!Number.isInteger(season) || season < 0 || season > 199) throw new HttpError(400, "Pick a season."); }
    else if (b.season !== undefined && b.season !== null) throw new HttpError(400, "Movies have no seasons.");
    const name = stripControl(String(b.name ?? "")).replace(/[<>]/g, "").trim().slice(0, 200);
    return { type: b.type, id, season, name };
  }

  function note(a, found, lang) {
    const where = found.services.join(", ");
    const n = found.countries.length;
    const what = a.type === "tv" ? (lang === "pt" ? `${a.name}, temporada ${a.season}` : `${a.name}, season ${a.season}`) : a.name;
    const countries = n === 1 ? countryName(found.countries[0], lang) : (lang === "pt" ? `${n} países` : `${n} countries`);
    return lang === "pt"
      ? { title: `Já está em streaming: ${what}`, message: `Em ${where} (${countries}). Abra o StreamScout para ver onde e se precisa de VPN.` }
      : { title: `Now streaming: ${what}`, message: `On ${where} (${countries}). Open StreamScout to see where, and whether you need a VPN.` };
  }

  /** Checks the open alerts; returns how many were found streaming (and notified). */
  async function check(now = Date.now()) {
    let found = 0;
    for (const a of q.open.all(MAX_CHECK)) {
      try {
        const hit = await runAs(a.user_id, () => core.streamsAnywhere(a.type, a.tmdb_id, a.season));
        if (!hit) { q.checked.run(now, a.user_id, a.type, a.tmdb_id, a.season); continue; }
        q.done.run(now, now, hit.services.join(", ").slice(0, 200), a.user_id, a.type, a.tmdb_id, a.season);
        found++;
        await notify.send(a.user_id, note(a, hit, notify.lang(a.user_id))).catch(() => 0);
      } catch (e) {
        // no TMDB key yet, or TMDB down: try again next time
        q.checked.run(now, a.user_id, a.type, a.tmdb_id, a.season);
        if (e && e.code === "no_key") break;
      }
    }
    return found;
  }

  let timer = null;
  return {
    list: (userId) => q.mine.all(userId).map(view),
    add(userId, body) {
      const a = parse(body);
      if (q.count.get(userId).n >= MAX_ALERTS) throw new HttpError(409, `You can follow up to ${MAX_ALERTS} titles. Remove one first.`);
      q.add.run(userId, a.type, a.id, a.season, a.name, Date.now());
      return q.mine.all(userId).map(view);
    },
    remove(userId, type, id, season) { q.del.run(userId, type, id, season); },
    check,
    start() {
      if (timer) return;
      const tick = () => { check().catch((e) => logger.error("alerts check failed", { error: e && e.message })); };
      timer = setInterval(tick, EVERY); timer.unref?.();
      setTimeout(tick, 10 * 60_000).unref?.();
    },
    stop() { clearInterval(timer); timer = null; },
  };
}

module.exports = { makeAlerts, MAX_ALERTS };
