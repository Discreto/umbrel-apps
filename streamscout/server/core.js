"use strict";
// Availability lookups through TMDB's watch-provider data (powered by JustWatch).
// Every upstream response is untrusted [C-06]: values are type-checked, country codes validated,
// maps are Map objects (no prototype keys), links must be https, images go through our proxy.

const HttpError = require("./security/http").HttpError;
const vpnFor = require("./vpns").vpnFor;

const BASES = Object.freeze({ tmdb: "https://api.themoviedb.org/3" });
const API_HOSTS = ["api.themoviedb.org"];
const IMAGE_HOSTS = ["image.tmdb.org"];

const CC_RE = /^[A-Z]{2}$/;
const str = (v, max = 300) => (typeof v === "string" ? v.slice(0, max) : v == null ? "" : String(v).slice(0, max));
const httpsUrl = (v) => {
  if (typeof v !== "string" || v.length > 2000) return null;
  try { const u = new URL(v); return u.protocol === "https:" ? u.toString() : null; } catch { return null; }
};
const entries = (obj) => (obj && typeof obj === "object" && !Array.isArray(obj) ? Object.entries(obj) : []);
const arr = (v) => (Array.isArray(v) ? v : []);
// TMDB image paths look like "/abc123.jpg".
const tmdbImage = (size, p) => (typeof p === "string" && /^\/[A-Za-z0-9_-]{1,100}\.(jpg|jpeg|png|webp)$/.test(p) ? `/api/img?u=${encodeURIComponent(`https://image.tmdb.org/t/p/${size}${p}`)}` : null);

const providerKey = (name) =>
  str(name).toLowerCase().replace(/\s*plus\b/g, "+").replace(/^max$/, "hbo max").replace(/[^a-z0-9+]/g, "");

/**
 * fetchJson(url, {headers}, label, ttlMs) -> parsed JSON | null (404); throws HttpError.
 * getSettings() -> { tmdbKey, homeCountry, myServices, vpnProvider, customVpnCountries, includeSpecials, hideChannels }
 */
function makeCore({ fetchJson, getSettings, bases = {} }) {
  const B = { ...BASES, ...bases };
  const SIX_H = 6 * 3600e3;

  function tmdb(pathname, params = {}, keyOverride = null) {
    const s = keyOverride ? { tmdbKey: keyOverride } : getSettings();
    if (!s.tmdbKey) throw new HttpError(400, "Add your TMDB key in Settings first.", "no_key");
    const url = new URL(B.tmdb + pathname);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const headers = { accept: "application/json" };
    // v4 read access tokens are long JWTs (sent as a header); v3 API keys are 32 hex characters.
    if (s.tmdbKey.length > 40) headers.authorization = `Bearer ${s.tmdbKey}`;
    else url.searchParams.set("api_key", s.tmdbKey);
    return fetchJson(url.toString(), { headers }, "TMDB", SIX_H);
  }

  // Map<countryCode, provider[]> from a TMDB watch/providers "results" object.
  function providersByCountry(results, hideChannels) {
    const map = new Map();
    for (const [rawCc, data] of entries(results)) {
      const cc = str(rawCc, 4).toUpperCase();
      if (!CC_RE.test(cc) || !data || typeof data !== "object") continue;
      const seen = new Set();
      const list = [];
      for (const type of ["flatrate", "free", "ads"]) {
        for (const p of arr(data[type])) {
          const name = str(p && p.provider_name, 80);
          if (!name || seen.has(name) || (hideChannels && /channel/i.test(name))) continue;
          seen.add(name);
          list.push({ key: providerKey(name), name, type, logo: tmdbImage("w92", p.logo_path), link: httpsUrl(data.link), priority: Number.isFinite(p.display_priority) ? p.display_priority : 999 });
        }
      }
      if (list.length) map.set(cc, list.sort((a, b) => a.priority - b.priority));
    }
    return map;
  }

  // Asks TMDB whether a key works before it is saved.
  async function checkKey(candidate) {
    const r = await tmdb("/authentication", {}, candidate);
    if (!r || r.success !== true) throw new HttpError(400, "TMDB didn't accept this key. Copy it again from themoviedb.org → Settings → API.", "bad_key");
    return true;
  }

  // Every streaming service TMDB knows (series + movies, all regions), for the subscription picker.
  async function providers() {
    const lists = await Promise.all(["tv", "movie"].map((t) => tmdb(`/watch/providers/${t}`, { language: "en-US" })));
    const byKey = new Map();
    for (const list of lists) for (const p of arr(list && list.results)) {
      const name = str(p && p.provider_name, 80);
      if (!name || /[<>]/.test(name)) continue;
      const key = providerKey(name);
      if (!key || byKey.has(key)) continue;
      const regions = p.display_priorities && typeof p.display_priorities === "object" ? Object.keys(p.display_priorities).filter((c) => CC_RE.test(c)) : [];
      byKey.set(key, { key, name, logo: tmdbImage("w92", p.logo_path), regions: regions.length, channel: /channel/i.test(name) });
    }
    return { providers: [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" })).slice(0, 2000) };
  }

  async function search(q) {
    const data = await tmdb("/search/multi", { query: q, include_adult: "false" });
    return {
      results: arr(data && data.results)
        .filter((r) => r && (r.media_type === "tv" || r.media_type === "movie") && Number.isInteger(r.id) && r.id > 0)
        .slice(0, 15)
        .map((r) => ({
          type: r.media_type, id: String(r.id), name: str(r.name || r.title, 200),
          year: str(r.first_air_date || r.release_date, 4), overview: str(r.overview, 400), poster: tmdbImage("w92", r.poster_path),
        })),
    };
  }

  async function report(type, id) {
    const s = getSettings();
    const home = s.homeCountry;
    const vpn = vpnFor(s);
    const covered = (cc) => Boolean(vpn && vpn.covers(cc));
    const mine = s.myServices.map(providerKey).filter(Boolean);
    const isMine = (p) => mine.some((m) => p.key.includes(m) || m.includes(p.key));

    const show = await tmdb(`/${type}/${id}`);
    if (!show) throw new HttpError(404, "Title not found.");
    const title = str(show.name || show.title, 200);
    const firstDate = str(show.first_air_date || show.release_date, 10);
    const units = (type === "tv"
      ? arr(show.seasons).filter((x) => x && Number.isInteger(x.season_number) && x.season_number >= 0 && x.season_number < 200 && (s.includeSpecials || x.season_number > 0))
          .map((x) => ({ season: x.season_number, airDate: str(x.air_date, 10) }))
      : [{ season: null, airDate: str(show.release_date, 10) }]).slice(0, 60);

    const now = Date.now();
    let failed = 0;
    const rows = await Promise.all(units.map(async (u) => {
      const path = type === "tv" ? `/tv/${id}/season/${u.season}/watch/providers` : `/movie/${id}/watch/providers`;
      let byCountry = new Map();
      try { const r = await tmdb(path); byCountry = providersByCountry(r && r.results, s.hideChannels); }
      catch (e) { if (e.code === "no_key" || /rejected/.test(e.message)) throw e; failed++; }
      for (const list of byCountry.values()) for (const p of list) p.mine = isMine(p);
      const aired = u.airDate && Date.parse(u.airDate) <= now;
      const homeList = byCountry.get(home);
      if (homeList) return { season: u.season, airDate: u.airDate, status: "home", home: { country: home, providers: homeList } };
      const elsewhere = [...byCountry].map(([country, providers]) => ({ country, providers, vpn: covered(country), mine: providers.some((p) => p.mine) }))
        .sort((a, b) => b.mine - a.mine || b.vpn - a.vpn || a.country.localeCompare(b.country));
      return { season: u.season, airDate: u.airDate, status: elsewhere.length ? "elsewhere" : aired ? "nowhere" : "unaired", elsewhere };
    }));

    const nextEpisode = show.next_episode_to_air && Number.isInteger(show.next_episode_to_air.season_number)
      ? { season: show.next_episode_to_air.season_number, date: str(show.next_episode_to_air.air_date, 10) } : null;
    return {
      type, id, name: title, year: firstDate.slice(0, 4), poster: tmdbImage("w185", show.poster_path),
      status: str(show.status, 40) || null, nextEpisode, homeCountry: home,
      vpn: vpn ? { id: vpn.id, name: vpn.name } : null,
      warning: failed ? `TMDB didn't answer for ${failed} of ${units.length} ${type === "tv" ? "seasons" : "lookups"}. Try again later.` : null,
      seasons: rows,
    };
  }

  return { search, report, providers, checkKey };
}

// Picks the TMDB key out of pasted text: a Read Access Token (JWT) or a 32-character API key.
function extractKey(text) {
  const s = String(text || "").trim().replace(/^bearer\s+/i, "");
  const jwt = s.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
  if (jwt) return jwt[0];
  const v3 = s.match(/\b[0-9A-Za-z]{32}\b/);
  if (v3) return v3[0];
  return s;
}

module.exports = { makeCore, BASES, API_HOSTS, IMAGE_HOSTS, providerKey, httpsUrl, tmdbImage, extractKey };
