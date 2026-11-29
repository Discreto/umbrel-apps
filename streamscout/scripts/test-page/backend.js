"use strict";
// Test-page backend (inlined by scripts/build-test-page.js). Not used by the app itself.
// ---- Test-page backend: answers the UI's api/* calls by asking TMDB directly from this browser ----
(() => {
  window.STREAMSCOUT_TEST_PAGE = true;
  class HttpError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; this.expose = true; } }
  // server/core.js, wrapped by the build script so it runs unchanged in the browser.
  const Core = window.__streamscoutLoadCore(HttpError);
  delete window.__streamscoutLoadCore;

  const DEFAULTS = JSON.parse(document.getElementById("ss-defaults").textContent);
  const state = { tmdbKey: "", omdbKey: "", saKey: "", mdblistKey: "", demo: false, recGenres: [], recAvoid: [], recMinRating: 0, recSince: 0, recOnboarded: false, ...DEFAULTS };
  const feedback = [];   // recommendation marks, in memory only   // in memory only: gone when you close or reload the page
  const VPN = window.__streamscoutVpns;
  const getSettings = () => state;

  const cache = new Map();
  async function fetchJson(url, { headers = {} } = {}, label) {
    if (state.demo) {
      const u = new URL(url);
      return window.STREAMSCOUT_DEMO.answer(u.pathname.replace(/^\/3/, ""), u.searchParams);
    }
    if (window.__TMDB_BASE__) url = url.replace("https://api.themoviedb.org/3", window.__TMDB_BASE__);
    const key = url + (headers.authorization || "");
    if (cache.has(key)) return cache.get(key);
    let res;
    try { res = await fetch(url, { headers, credentials: "omit", referrerPolicy: "no-referrer" }); }
    catch { throw new HttpError(502, label + ": could not connect. If you pasted the long Read Access Token, try the short API key instead."); }
    // (the message above is matched when saving a key, to explain blocked preview windows)
    if (res.status === 401 || res.status === 403) throw new HttpError(502, label + " rejected the key. Check it in Settings.");
    if (res.status === 429) throw new HttpError(502, label + ": rate limit reached. Try again in a minute.");
    if (res.status === 404) return null;
    if (!res.ok) throw new HttpError(502, label + ": error " + res.status + ".");
    const data = await res.json();
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    cache.set(key, data);
    return data;
  }
  const core = Core.makeCore({ fetchJson, getSettings });

  // The app proxies images through its server; here the browser loads them from image.tmdb.org directly.
  const unproxy = (v) => {
    if (typeof v === "string" && v.startsWith("/api/img?u=")) return decodeURIComponent(v.slice(11));
    if (Array.isArray(v)) return v.map(unproxy);
    if (v && typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = unproxy(x); return o; }
    return v;
  };
  const view = () => { const { tmdbKey, omdbKey, saKey, mdblistKey, ...rest } = state; return { ...rest, hasTmdbKey: Boolean(tmdbKey) || state.demo, hasOmdbKey: Boolean(omdbKey), hasSaKey: Boolean(saKey), hasMdblistKey: Boolean(mdblistKey) }; };
  const json = (body, status = 200) => new Response(JSON.stringify(unproxy(body)), { status, headers: { "content-type": "application/json" } });
  const fail = (e) => json({ error: e.message, code: e.code }, e.status || 500);
  const CC = /^[A-Z]{2}$/;

  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opts = {}) => {
    const s = String(url);
    if (/^https?:/.test(s)) return realFetch(url, opts);
    const u = new URL(s, "https://test.local/");
    const route = (opts.method || "GET").toUpperCase() + " " + u.pathname.replace(/^\/+/, "");
    try {
      if (route === "GET api/auth/status") return json({ setupDone: true, signedIn: true });
      if (route === "GET api/me") return json({ username: "test", codesLeft: 10 });
      if (route === "GET api/settings") return json(view());
      if (route === "GET api/vpns") return json(VPN.catalog());
      // Demo mode: made-up titles, no TMDB key needed. Entering a real key leaves demo mode.
      if (route === "POST api/demo") { state.demo = true; state.tmdbKey = "demo-mode-no-key"; cache.clear(); return json(view()); }
      if (route === "POST api/settings") {
        const b = JSON.parse(opts.body || "{}");
        if (typeof b.tmdbKey === "string" && b.tmdbKey.trim()) {
          const key = Core.extractKey(b.tmdbKey);
          if (!/^[A-Za-z0-9._-]{20,400}$/.test(key)) throw new HttpError(400, "That doesn't look like a TMDB key. Paste the API Read Access Token (starts with eyJ) or the 32-character API key.");
          state.demo = false;
          try { await core.checkKey(key); }
          catch (e) {
            if (/could not connect/.test(e.message)) throw new HttpError(502, "This window couldn't reach TMDB. Open the file in Safari, Chrome or Firefox itself, not in a preview inside another app. If you pasted the long Read Access Token, try the short API key instead.");
            throw e;
          }
          state.tmdbKey = key; state.demo = false; cache.clear();
        }
        if (Array.isArray(b.clear) && b.clear.includes("tmdbKey")) { state.tmdbKey = ""; state.demo = false; }
        if (typeof b.homeCountry === "string" && CC.test(b.homeCountry)) state.homeCountry = b.homeCountry;
        if (Array.isArray(b.myServices)) state.myServices = b.myServices.map((x) => String(x).trim()).filter(Boolean).slice(0, 100);
        if (typeof b.vpnProvider === "string") {
          if (!VPN.IDS.has(b.vpnProvider)) throw new HttpError(400, "VPN: pick one from the list.");
          state.vpnProvider = b.vpnProvider;
        }
        if (Array.isArray(b.customVpnCountries)) state.customVpnCountries = [...new Set(b.customVpnCountries.map((x) => String(x).trim().toUpperCase()).filter((x) => CC.test(x)))].slice(0, 250);
        if (typeof b.hideChannels === "boolean") state.hideChannels = b.hideChannels;
        if (typeof b.includeSpecials === "boolean") state.includeSpecials = b.includeSpecials;
        if (typeof b.omdbKey === "string" && /^[A-Za-z0-9]{6,40}$/.test(b.omdbKey.trim())) { await core.checkOmdbKey(b.omdbKey.trim()); state.omdbKey = b.omdbKey.trim(); }
        if (typeof b.saKey === "string" && /^[A-Za-z0-9_-]{20,100}$/.test(b.saKey.trim())) { await core.checkSaKey(b.saKey.trim()); state.saKey = b.saKey.trim(); }
        if (typeof b.mdblistKey === "string" && /^[A-Za-z0-9_-]{10,100}$/.test(b.mdblistKey.trim())) { await core.checkMdblistKey(b.mdblistKey.trim()); state.mdblistKey = b.mdblistKey.trim(); }
        if (Array.isArray(b.clear)) { for (const k of ["omdbKey", "saKey", "mdblistKey"]) if (b.clear.includes(k)) state[k] = ""; }
        for (const k of ["recGenres", "recAvoid"]) if (Array.isArray(b[k])) state[k] = b[k].filter((g) => typeof g === "string").slice(0, 20);
        if (typeof b.recMinRating === "number") state.recMinRating = b.recMinRating;
        if (typeof b.recSince === "number") state.recSince = b.recSince;
        if (typeof b.recOnboarded === "boolean") state.recOnboarded = b.recOnboarded;
        return json(view());
      }
      if (route === "GET api/providers") return json(await core.providers());
      if (route === "GET api/search") {
        const q = (u.searchParams.get("q") || "").trim();
        if (!q || q.length > 100) throw new HttpError(400, "Search for 1 to 100 characters.");
        return json(await core.search(q));
      }
      const t = route.match(/^GET api\/title\/(tv|movie)\/(\d{1,10})$/);
      if (t) return json(await core.report(t[1], t[2]));
      if (route === "GET api/cinema") return json(await core.cinemaReleases());
      if (route === "GET api/home") return json(await core.recommendations({ day: new Date().toISOString().slice(0, 10), feedback, recent: new Set() }));
      if (route === "GET api/feedback") return json({ feedback });
      if (route === "POST api/feedback") {
        const b = JSON.parse(opts.body || "{}");
        if (!["tv", "movie"].includes(b.type) || !["watched", "dislike", "like"].includes(b.kind) || !/^\d{1,10}$/.test(String(b.id))) throw new HttpError(400, "Invalid feedback.");
        const i = feedback.findIndex((f) => f.type === b.type && f.id === String(b.id));
        if (i >= 0) feedback.splice(i, 1);
        feedback.unshift({ type: b.type, id: String(b.id), kind: b.kind, name: String(b.name || "").slice(0, 200), genres: Array.isArray(b.genres) ? b.genres.filter(Number.isInteger) : [], ts: Date.now() });
        return json({ ok: true });
      }
      const fb = route.match(/^DELETE api\/feedback\/(tv|movie)\/(\d{1,10})$/);
      if (fb) { const i = feedback.findIndex((f) => f.type === fb[1] && f.id === fb[2]); if (i >= 0) feedback.splice(i, 1); return json({ ok: true }); }
      const ex = route.match(/^GET api\/extras\/(tv|movie)\/(\d{1,10})$/);
      if (ex) return json({ ratings: await core.ratings(ex[1], ex[2], u.searchParams.get("name") || "") });
      if (route === "POST api/auth/logout") return json({ ok: true });
      throw new HttpError(404, "Not available in the test page.");
    } catch (e) { return fail(e); }
  };
})();
