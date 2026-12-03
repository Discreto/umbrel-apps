"use strict";
// Availability lookups through TMDB's watch-provider data (powered by JustWatch).
// Every upstream response is untrusted [C-06]: values are type-checked, country codes validated,
// maps are Map objects (no prototype keys), links must be https, images go through our proxy.

const HttpError = require("./security/http").HttpError;
const vpnFor = require("./vpns").vpnFor;

const BASES = Object.freeze({ tmdb: "https://api.themoviedb.org/3", omdb: "https://www.omdbapi.com", sa: "https://streaming-availability.p.rapidapi.com", mdblist: "https://api.mdblist.com" });
const API_HOSTS = ["api.themoviedb.org", "www.omdbapi.com", "streaming-availability.p.rapidapi.com", "api.mdblist.com"];
const SA_HOST = "streaming-availability.p.rapidapi.com";

// Genres people pick for recommendations, mapped to TMDB's genre ids (movies and series use different ids).
const GENRES = Object.freeze({
  action: { label: "Action & adventure", movie: [28, 12], tv: [10759] },
  animation: { label: "Animation", movie: [16], tv: [16] },
  comedy: { label: "Comedy", movie: [35], tv: [35] },
  crime: { label: "Crime", movie: [80], tv: [80] },
  documentary: { label: "Documentary", movie: [99], tv: [99] },
  drama: { label: "Drama", movie: [18], tv: [18] },
  family: { label: "Family & kids", movie: [10751], tv: [10751, 10762] },
  scifi: { label: "Sci-fi & fantasy", movie: [878, 14], tv: [10765] },
  history: { label: "History & war", movie: [36, 10752], tv: [10768] },
  horror: { label: "Horror", movie: [27], tv: [] },
  mystery: { label: "Mystery & thriller", movie: [9648, 53], tv: [9648] },
  romance: { label: "Romance", movie: [10749], tv: [] },
  reality: { label: "Reality", movie: [], tv: [10764] },
  western: { label: "Western", movie: [37], tv: [37] },
});
const GENRE_NAMES = new Map(Object.entries({
  12: "Adventure", 14: "Fantasy", 16: "Animation", 18: "Drama", 27: "Horror", 28: "Action", 35: "Comedy", 36: "History", 37: "Western", 53: "Thriller",
  80: "Crime", 99: "Documentary", 878: "Sci-fi", 9648: "Mystery", 10402: "Music", 10749: "Romance", 10751: "Family", 10752: "War", 10759: "Action & adventure",
  10762: "Kids", 10763: "News", 10764: "Reality", 10765: "Sci-fi & fantasy", 10766: "Soap", 10767: "Talk", 10768: "War & politics", 10770: "TV movie",
}).map(([k, v]) => [Number(k), v]));
// Small, stable hash (FNV-1a) for the daily rotation of picks.
const hash = (text) => { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
const isEn = (code) => typeof code === "string" && /^en(g)?$/i.test(code);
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

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const providerKey = (name) =>
  str(name).toLowerCase().replace(/\s*plus\b/g, "+").replace(/^max$/, "hbo max").replace(/[^a-z0-9+]/g, "");

/**
 * fetchJson(url, {headers}, label, ttlMs) -> parsed JSON | null (404); throws HttpError.
 * getSettings() -> { tmdbKey, homeCountry, myServices, vpnProvider, customVpnCountries, includeSpecials, hideChannels }
 */
function makeCore({ fetchJson, getSettings, bases = {} }) {
  const B = { ...BASES, ...bases };
  const SIX_H = 6 * 3600e3;
  const WEEK = 7 * 24 * 3600e3;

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

  /**
   * Is this movie in cinemas in the home country? From TMDB's release dates per country (type 2
   * limited and 3 theatrical; 4 digital, 5 physical, 6 TV). In cinemas: a theatrical release in the
   * last 90 days. Coming: a theatrical release in the next 180 days. TMDB doesn't know the actual
   * cinema schedule, so this is "probably in cinemas", not a listing.
   */
  async function cinema(id, home, now = Date.now()) {
    const r = await tmdb(`/movie/${id}/release_dates`);
    const entry = arr(r && r.results).find((x) => x && str(x.iso_3166_1, 4).toUpperCase() === home);
    if (!entry) return null;
    const day = 24 * 3600e3;
    const dates = (types) => arr(entry.release_dates)
      .filter((d) => d && types.includes(d.type)).map((d) => Date.parse(str(d.release_date, 30))).filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
    const theatrical = dates([2, 3]);
    const past = theatrical.filter((t) => t <= now).pop();
    const next = theatrical.find((t) => t > now);
    const iso = (t) => new Date(t).toISOString().slice(0, 10);
    if (past !== undefined && now - past <= 90 * day) return { status: "now", date: iso(past), country: home };
    if (next !== undefined && next - now <= 180 * day) return { status: "soon", date: iso(next), country: home };
    return null;
  }

  /**
   * Movies that came out in cinemas in the home country in the last 6 weeks, most popular first
   * (TMDB discover with the country's own theatrical release dates), each with its local date.
   */
  async function cinemaReleases(now = Date.now()) {
    const home = getSettings().homeCountry;
    const iso = (t) => new Date(t).toISOString().slice(0, 10);
    const r = await tmdb("/discover/movie", {
      region: home, with_release_type: "2|3", "release_date.gte": iso(now - 42 * 864e5), "release_date.lte": iso(now),
      sort_by: "popularity.desc", include_adult: "false", language: "en-US", page: "1",
    });
    const top = arr(r && r.results).filter((m) => m && Number.isInteger(m.id) && m.id > 0).slice(0, 12);
    const movies = await Promise.all(top.map(async (m) => {
      const local = await cinema(m.id, home, now).catch(() => null);
      return {
        id: String(m.id), name: str(m.title, 200), year: str(m.release_date, 4), poster: tmdbImage("w185", m.poster_path),
        rating: Number.isFinite(m.vote_average) && m.vote_count > 0 ? Math.round(m.vote_average * 10) / 10 : null,
        since: local && local.status === "now" ? local.date : null, overview: str(m.overview, 300),
      };
    }));
    // newest local release first; ones without a confirmed local date at the end
    movies.sort((a, b) => (b.since || "").localeCompare(a.since || ""));
    return { country: home, movies };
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
    const extraWarnings = [];
    const [rt, en, cine] = await Promise.all([
      ratings(type, id, title).catch((e) => { if (e.code === "no_key") throw e; extraWarnings.push(e.message); return null; }),
      english(type, id).catch((e) => { if (e.code === "no_key") throw e; extraWarnings.push(e.message); return null; }),
      type === "movie" ? cinema(id, home).catch(() => null) : null,
    ]);
    // TMDB often lists a service only for the whole series, not per season (RTP Play in Portugal): those count
    // for every season that has aired
    let byShow = new Map();
    if (type === "tv") {
      try { const r = await tmdb(`/tv/${id}/watch/providers`); byShow = providersByCountry(r && r.results, s.hideChannels); }
      catch (e) { if (e.code === "no_key" || /rejected/.test(e.message)) throw e; }
    }
    const rows = await Promise.all(units.map(async (u) => {
      const path = type === "tv" ? `/tv/${id}/season/${u.season}/watch/providers` : `/movie/${id}/watch/providers`;
      let byCountry = new Map();
      try { const r = await tmdb(path); byCountry = providersByCountry(r && r.results, s.hideChannels); }
      catch (e) { if (e.code === "no_key" || /rejected/.test(e.message)) throw e; failed++; }
      if (byShow.size && u.airDate && Date.parse(u.airDate) <= now) {
        for (const [cc, list] of byShow) {
          const have = byCountry.get(cc) || [];
          const add = list.filter((p) => !have.some((q) => q.name === p.name)).map((p) => ({ ...p }));
          if (add.length) byCountry.set(cc, [...have, ...add].sort((a, b) => a.priority - b.priority));
        }
      }
      for (const [cc, list] of byCountry) for (const p of list) { p.mine = isMine(p); p.english = englishFor(en, cc, p); }
      const aired = u.airDate && Date.parse(u.airDate) <= now;
      const homeList = byCountry.get(home);
      const sorted = (list) => list.sort((a, b) => b.mine - a.mine || b.vpn - a.vpn || a.country.localeCompare(b.country));
      if (homeList) {
        // Streams at home, but one of your subscriptions has it only abroad (RTP Play in Portugal, from the
        // Netherlands): list those countries too, with just those subscriptions, so Home's pick isn't lost here.
        const atHome = new Set(homeList.map((p) => p.key));
        const mineAbroad = sorted([...byCountry].filter(([country]) => country !== home)
          .map(([country, providers]) => ({ country, providers: providers.filter((p) => p.mine && !atHome.has(p.key)), vpn: covered(country), mine: true }))
          .filter((x) => x.providers.length));
        return { season: u.season, airDate: u.airDate, status: "home", home: { country: home, providers: homeList }, elsewhere: mineAbroad };
      }
      const elsewhere = sorted([...byCountry].map(([country, providers]) => ({ country, providers, vpn: covered(country), mine: providers.some((p) => p.mine) })));
      return { season: u.season, airDate: u.airDate, status: elsewhere.length ? "elsewhere" : aired ? "nowhere" : "unaired", elsewhere };
    }));

    const nextEpisode = show.next_episode_to_air && Number.isInteger(show.next_episode_to_air.season_number)
      ? { season: show.next_episode_to_air.season_number, date: str(show.next_episode_to_air.air_date, 10) } : null;
    return {
      type, id, name: title, year: firstDate.slice(0, 4), poster: tmdbImage("w185", show.poster_path),
      status: str(show.status, 40) || null, nextEpisode, homeCountry: home,
      vpn: vpn ? { id: vpn.id, name: vpn.name } : null,
      warning: failed ? `TMDB didn't answer for ${failed} of ${units.length} ${type === "tv" ? "seasons" : "lookups"}. Try again later.` : null,
      ratings: rt, englishChecked: Boolean(en), extraWarnings, cinema: cine,
      homeAny: rows.some((r) => r.status === "home"),
      seasons: rows,
    };
  }


  // IMDb id of a title (OMDb and the Streaming Availability API both look titles up by it).
  async function imdbId(type, id) {
    const r = await tmdb(`/${type}/${id}/external_ids`);
    const v = str(r && r.imdb_id, 12);
    return /^tt\d{5,10}$/.test(v) ? v : null;
  }

  function omdb(params, keyOverride = null) {
    const key = keyOverride || getSettings().omdbKey;
    if (!key) throw new HttpError(400, "Add your OMDb key in Settings first.", "no_key");
    const url = new URL(B.omdb + "/");
    for (const [k, v] of Object.entries({ ...params, apikey: key })) url.searchParams.set(k, v);
    return fetchJson(url.toString(), { headers: { accept: "application/json" } }, "OMDb", WEEK);
  }
  async function checkOmdbKey(candidate) {
    const r = await omdb({ i: "tt0111161" }, candidate);
    if (!r || r.Response !== "True") throw new HttpError(400, "OMDb didn't accept this key. Copy it again from the e-mail OMDb sent you.", "bad_key");
    return true;
  }
  /** MDBList: one lookup gives the Rotten Tomatoes critics and audience scores and IMDb, also for many series OMDb has no score for. */
  function mdblist(type, imdb, keyOverride = null) {
    const key = keyOverride || getSettings().mdblistKey;
    if (!key) throw new HttpError(400, "Add your MDBList key in Settings first.", "no_key");
    const url = new URL(`${B.mdblist}/imdb/${type === "tv" ? "show" : "movie"}/${imdb}`);
    url.searchParams.set("apikey", key);
    return fetchJson(url.toString(), { headers: { accept: "application/json" } }, "MDBList", WEEK);
  }
  async function checkMdblistKey(candidate) {
    const r = await mdblist("movie", "tt0111161", candidate); // throws on a rejected key
    if (!r || typeof r !== "object" || r.error || !Array.isArray(r.ratings)) throw new HttpError(400, "MDBList didn't accept this key. Copy it again from mdblist.com → Preferences → API key.", "bad_key");
    return true;
  }
  const pct = (v) => { const n = typeof v === "number" ? v : Number.parseFloat(str(v, 8)); return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : null; };
  const tenth = (v) => { const n = typeof v === "number" ? v : Number.parseFloat(str(v, 8)); return Number.isFinite(n) && n > 0 && n <= 10 ? Math.round(n * 10) / 10 : null; };
  // a Rotten Tomatoes page: a full https URL, or the path MDBList gives ("/m/the_matrix", "tv/severance")
  const rtPage = (v) => {
    const raw = str(v, 300).trim();
    const path = raw.match(/^\/?((?:m|tv)\/[a-z0-9_-]+(?:\/s\d{2})?)\/?$/i);
    if (path) return `https://www.rottentomatoes.com/${path[1].toLowerCase()}`;
    const u = httpsUrl(raw); return u && /^https:\/\/(www\.)?rottentomatoes\.com\/(m|tv)\//.test(u) ? u : null;
  };
  /** {rottenTomatoes, rtAudience, imdb, rtUrl}, from MDBList's "ratings" list: [{source: "tomatoes" | "tomatoesaudience" | "popcorn" | "imdb", value, url}]. */
  function fromMdblist(r) {
    const find = (...names) => arr(r && r.ratings).find((x) => x && names.includes(str(x.source, 30).toLowerCase()));
    const rt = find("tomatoes"), aud = find("tomatoesaudience", "popcorn"), im = find("imdb");
    return { rottenTomatoes: rt ? pct(rt.value) : null, rtAudience: aud ? pct(aud.value) : null, imdb: im ? tenth(im.value) : null, rtUrl: rt ? rtPage(rt.url) : null };
  }
  /** {rottenTomatoes, imdb, rtUrl} from OMDb (tomatoes=true asks for its extra tomatoMeter / tomatoURL fields). */
  function fromOmdb(r) {
    if (!r || r.Response !== "True") return null;
    const rt = arr(r.Ratings).find((x) => x && x.Source === "Rotten Tomatoes");
    const score = pct(rt ? Number.parseInt(str(rt.Value, 8), 10) : NaN) ?? pct(Number.parseInt(str(r.tomatoMeter, 8), 10));
    return { rottenTomatoes: score, imdb: tenth(r.imdbRating), rtUrl: rtPage(r.tomatoURL) };
  }
  /** Rotten Tomatoes (critics, audience) and IMDb scores from OMDb and/or MDBList, whichever keys are set; null without either. */
  async function ratings(type, id, title) {
    const s = getSettings();
    if (!s.omdbKey && !s.mdblistKey) return null;
    const imdb = await imdbId(type, id);
    if (!imdb) return null;
    const errors = [];
    const soft = (e) => { if (e.code === "no_key") throw e; errors.push(e); return null; };
    const [o, m] = await Promise.all([
      s.omdbKey ? omdb({ i: imdb, tomatoes: "true" }).then(fromOmdb).catch(soft) : null,
      s.mdblistKey ? mdblist(type, imdb).then((r) => (r ? fromMdblist(r) : null)).catch(soft) : null,
    ]);
    if (!o && !m && errors.length) throw errors[0];
    const q = encodeURIComponent(str(title, 200));
    const pick = (k) => (m && m[k] != null ? m[k] : o && o[k] != null ? o[k] : null);
    return {
      rottenTomatoes: pick("rottenTomatoes"), rtAudience: m ? m.rtAudience : null,
      rtUrl: pick("rtUrl") || `https://www.rottentomatoes.com/search?search=${q}`,
      imdb: pick("imdb"), imdbUrl: `https://www.imdb.com/title/${imdb}/`,
      sources: [o && "OMDb", m && "MDBList"].filter(Boolean),
    };
  }

  function sa(pathname, keyOverride = null) {
    const key = keyOverride || getSettings().saKey;
    if (!key) throw new HttpError(400, "Add your Streaming Availability key in Settings first.", "no_key");
    const url = new URL(B.sa + pathname);
    url.searchParams.set("series_granularity", "show");
    url.searchParams.set("output_language", "en");
    return fetchJson(url.toString(), { headers: { accept: "application/json", "x-rapidapi-key": key, "x-rapidapi-host": SA_HOST } }, "Streaming Availability", 24 * 3600e3);
  }
  async function checkSaKey(candidate) {
    await sa("/shows/tt0111161", candidate); // throws on a rejected key
    return true;
  }
  /** Map<country, Map<providerKey, {audio, subs}>>: English audio and subtitles per country and service. */
  async function english(type, id) {
    if (!getSettings().saKey) return null;
    const imdb = await imdbId(type, id);
    if (!imdb) return null;
    const r = await sa(`/shows/${imdb}`);
    const out = new Map();
    for (const [rawCc, options] of entries(r && r.streamingOptions)) {
      const cc = str(rawCc, 4).toUpperCase();
      if (!CC_RE.test(cc)) continue;
      const byService = new Map();
      for (const o of arr(options)) {
        const name = str(o && o.service && o.service.name, 80);
        if (!name) continue;
        const key = providerKey(name);
        const prev = byService.get(key) || { audio: false, subs: false };
        byService.set(key, {
          audio: prev.audio || arr(o.audios).some((a) => a && isEn(a.language)),
          subs: prev.subs || arr(o.subtitles).some((t) => t && t.locale && isEn(t.locale.language)),
        });
      }
      if (byService.size) out.set(cc, byService);
    }
    return out;
  }
  const englishFor = (map, cc, p) => {
    const byService = map && map.get(cc);
    if (!byService) return null;
    for (const [k, v] of byService) if (k === p.key || k.includes(p.key) || p.key.includes(k)) return v;
    return null;
  };

  const card = (type, r, service) => ({
    type, id: String(r.id), name: str(r.name || r.title, 200), year: str(r.first_air_date || r.release_date, 4),
    overview: str(r.overview, 400), poster: tmdbImage("w185", r.poster_path),
    rating: Number.isFinite(r.vote_average) ? Math.round(r.vote_average * 10) / 10 : null,
    genres: arr(r.genre_ids).filter((g) => Number.isInteger(g)).slice(0, 8),
    genreNames: arr(r.genre_ids).map((g) => GENRE_NAMES.get(g)).filter(Boolean).slice(0, 3),
    service,
  });

  /**
   * One movie and one series per subscription, available in the home country, matching the saved tastes.
   * feedback: [{type, id, kind: "watched"|"dislike"|"like", genres}], recent: Set("type:id") shown on earlier days.
   * Picks rotate daily (hash of day + title among the best candidates); feedback removes or boosts titles.
   */
  /** salts: {serviceName: n} bumped by "new picks" for one service; only: just that service; skip: "type:id" to leave out. */
  async function recommendations({ day, feedback = [], recent = new Set(), salts = {}, only = null, skip = new Set() }) {
    const s = getSettings();
    if (!s.recOnboarded) return { needsSetup: true, services: [] };
    const home = s.homeCountry;
    const lists = await Promise.all(["tv", "movie"].map((t) => tmdb(`/watch/providers/${t}`, { watch_region: home, language: "en-US" })));
    const byKey = new Map();
    for (const list of lists) for (const p of arr(list && list.results)) {
      const name = str(p && p.provider_name, 80);
      if (!name || !Number.isInteger(p.provider_id)) continue;
      const key = providerKey(name);
      if (!byKey.has(key)) byKey.set(key, { id: p.provider_id, name, logo: tmdbImage("w92", p.logo_path) });
    }
    const findService = (want) => {
      const k = providerKey(want);
      return byKey.get(k) || [...byKey.entries()].find(([key]) => key.includes(k) || k.includes(key))?.[1] || null;
    };
    // A subscription that doesn't stream in your home country (RTP Play from the Netherlands): picks come from a
    // country where it does, preferring one your VPN reaches, then where TMDB ranks it highest.
    const vpn = vpnFor(s);
    let everywhere = null;
    const findAbroad = async (want) => {
      everywhere ??= await Promise.all(["tv", "movie"].map((t) => tmdb(`/watch/providers/${t}`, { language: "en-US" }).catch((e) => { if (e.code === "no_key") throw e; return null; })));
      const k = providerKey(want);
      const all = everywhere.flatMap((l) => arr(l && l.results)).filter((p) => p && Number.isInteger(p.provider_id) && str(p.provider_name, 80));
      const p = all.find((x) => providerKey(x.provider_name) === k) || all.find((x) => { const key = providerKey(x.provider_name); return key && (key.includes(k) || k.includes(key)); });
      if (!p) return null;
      const regions = Object.entries(p.display_priorities && typeof p.display_priorities === "object" ? p.display_priorities : {})
        .filter(([cc, n]) => CC_RE.test(cc) && Number.isFinite(n)).sort((a, b) => Number(Boolean(vpn && vpn.covers(b[0]))) - Number(Boolean(vpn && vpn.covers(a[0]))) || a[1] - b[1]);
      if (!regions.length) return null;
      return { id: p.provider_id, name: str(p.provider_name, 80), logo: tmdbImage("w92", p.logo_path), region: regions[0][0] };
    };
    const excluded = new Set(feedback.filter((f) => f.kind !== "like").map((f) => `${f.type}:${f.id}`));
    const dislikedGenres = new Map();
    for (const f of feedback) if (f.kind === "dislike") for (const g of arr(f.genres)) dislikedGenres.set(g, (dislikedGenres.get(g) || 0) + 1);
    // "More like this": TMDB's own recommendations for the titles you liked (newest five).
    const boosted = new Set();
    for (const f of feedback.filter((x) => x.kind === "like").slice(0, 5)) {
      try { for (const r of arr((await tmdb(`/${f.type}/${f.id}/recommendations`, { language: "en-US" }))?.results)) if (Number.isInteger(r && r.id)) boosted.add(`${f.type}:${r.id}`); }
      catch (e) { if (e.code === "no_key") throw e; }
    }
    const ids = (type, slugs) => [...new Set(slugs.flatMap((g) => (GENRES[g] ? GENRES[g][type] : [])))];
    const used = new Set();
    async function pick(type, service) {
      const params = {
        watch_region: service.region || home, with_watch_providers: String(service.id), with_watch_monetization_types: "flatrate|free|ads",
        sort_by: "popularity.desc", include_adult: "false", language: "en-US", "vote_count.gte": type === "movie" ? "100" : "40",
      };
      const like = ids(type, s.recGenres), avoid = ids(type, s.recAvoid);
      if (like.length) params.with_genres = like.join("|");
      if (avoid.length) params.without_genres = avoid.join(",");
      if (s.recMinRating) params["vote_average.gte"] = String(s.recMinRating);
      if (s.recSince) params[type === "movie" ? "primary_release_date.gte" : "first_air_date.gte"] = `${s.recSince}-01-01`;
      const pages = await Promise.all([1, 2].map((page) => tmdb(`/discover/${type}`, { ...params, page: String(page) }).catch((e) => { if (e.code === "no_key") throw e; return null; })));
      const seen = new Set();
      const candidates = pages.flatMap((p) => arr(p && p.results))
        .filter((r) => r && Number.isInteger(r.id) && r.id > 0 && !seen.has(r.id) && seen.add(r.id))
        .filter((r) => !excluded.has(`${type}:${r.id}`) && !used.has(`${type}:${r.id}`) && !skip.has(`${type}:${r.id}`))
        .map((r) => {
          const k = `${type}:${r.id}`;
          let score = Number.isFinite(r.vote_average) ? r.vote_average : 5;
          if (boosted.has(k)) score += 3;
          for (const g of arr(r.genre_ids)) score -= 1.5 * (dislikedGenres.get(g) || 0);
          if (recent.has(k)) score -= 6; // shown on an earlier day: make room for something new
          return { r, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 12);
      if (!candidates.length) return null;
      const salt = salts[service.name] || 0;
      const h = (id) => hash(salt ? `${day}|${salt}|${type}|${id}` : `${day}|${type}|${id}`);
      const chosen = candidates.reduce((best, c) => (h(c.r.id) < h(best.r.id) ? c : best));
      used.add(`${type}:${chosen.r.id}`);
      return card(type, chosen.r, service.name);
    }
    const services = [];
    for (const name of s.myServices.slice(0, 20)) {
      if (only && providerKey(only) !== providerKey(name)) continue;
      const service = findService(name) || await findAbroad(name);
      if (!service) { services.push({ name, missing: true, movie: null, tv: null }); continue; }
      const [movie, tv] = [await pick("movie", service), await pick("tv", service)];
      // region: the country the picks come from when it isn't yours; vpn: whether your VPN can take you there
      services.push({ name: service.name, logo: service.logo, movie, tv, region: service.region || null, vpn: service.region ? Boolean(vpn && vpn.covers(service.region)) : null });
    }
    return { day, homeCountry: home, services };
  }

  /**
   * New seasons and sequels for what you watched: series with an episode coming (or out in the last 45 days),
   * and later movies in the same collection that you haven't marked as watched. At most 40 watched titles are
   * looked at (newest first), six TMDB calls at a time; TMDB answers are cached.
   */
  async function returning({ feedback = [], today = new Date().toISOString().slice(0, 10) }) {
    const watched = feedback.filter((f) => f.kind === "watched").slice(0, 40);
    const done = new Set(feedback.filter((f) => f.kind === "watched" || f.kind === "dislike").map((f) => `${f.type}:${f.id}`));
    const daysFrom = (d) => Math.round((Date.parse(d + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400e3);
    const out = [], collections = new Set();
    const one = async (f) => {
      try {
        if (f.type === "tv") {
          const t = await tmdb(`/tv/${Number(f.id)}`, { language: "en-US" });
          if (!t) return;
          const next = t.next_episode_to_air, last = t.last_episode_to_air;
          const base = { type: "tv", id: String(t.id), name: str(t.name, 200), year: str(t.first_air_date, 4), poster: tmdbImage("w185", t.poster_path) };
          if (next && DATE_RE.test(str(next.air_date, 10))) {
            out.push({ ...base, date: str(next.air_date, 10), season: Number(next.season_number) || null, episode: Number(next.episode_number) || null, reason: daysFrom(str(next.air_date, 10)) <= 0 ? "out" : "soon" });
          } else if (last && DATE_RE.test(str(last.air_date, 10)) && daysFrom(str(last.air_date, 10)) >= -45) {
            out.push({ ...base, date: str(last.air_date, 10), season: Number(last.season_number) || null, episode: Number(last.episode_number) || null, reason: "out" });
          }
        } else {
          const m = await tmdb(`/movie/${Number(f.id)}`, { language: "en-US" });
          const cid = m && m.belongs_to_collection && Number(m.belongs_to_collection.id);
          if (!Number.isInteger(cid) || collections.has(cid)) return;
          collections.add(cid);
          const c = await tmdb(`/collection/${cid}`, { language: "en-US" });
          const seenDate = str(m.release_date, 10);
          for (const p of arr(c && c.parts)) {
            const d = str(p && p.release_date, 10);
            if (!Number.isInteger(p && p.id) || done.has(`movie:${p.id}`) || !DATE_RE.test(d) || (seenDate && d <= seenDate)) continue;
            out.push({ type: "movie", id: String(p.id), name: str(p.title, 200), year: d.slice(0, 4), poster: tmdbImage("w185", p.poster_path), date: d, season: null, episode: null,
              reason: daysFrom(d) > 0 ? "soon" : "out", after: str(m.title, 200) });
          }
        }
      } catch (e) { if (e.code === "no_key") throw e; /* one title failing doesn't stop the rest */ }
    };
    for (let i = 0; i < watched.length; i += 6) await Promise.all(watched.slice(i, i + 6).map(one));
    const seen = new Set();
    return out.filter((x) => !seen.has(`${x.type}:${x.id}`) && seen.add(`${x.type}:${x.id}`))
      .sort((a, b) => (a.reason === b.reason ? (a.reason === "soon" ? (a.date < b.date ? -1 : 1) : (a.date < b.date ? 1 : -1)) : a.reason === "out" ? -1 : 1))
      .slice(0, 30);
  }

  /**
   * Is it streaming anywhere (any country, any subscription or free service)? A movie, or one season of a
   * series. { countries, services } with the services seen most often first; null when nowhere yet.
   */
  async function streamsAnywhere(type, id, season) {
    const path = type === "tv" ? `/tv/${id}/season/${season}/watch/providers` : `/movie/${id}/watch/providers`;
    const r = await tmdb(path);
    const byCountry = providersByCountry(r && r.results, false);
    if (!byCountry.size) return null;
    const count = new Map();
    for (const list of byCountry.values()) for (const p of list) count.set(p.name, (count.get(p.name) || 0) + 1);
    return { countries: [...byCountry.keys()], services: [...count].sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, 4) };
  }

  return { search, report, cinema, cinemaReleases, providers, streamsAnywhere, checkKey, checkOmdbKey, checkSaKey, checkMdblistKey, ratings, english, recommendations, returning };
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

module.exports = { makeCore, BASES, API_HOSTS, IMAGE_HOSTS, GENRES, providerKey, httpsUrl, tmdbImage, extractKey };
