"use strict";
// Test helpers: a fake upstream (JustWatch GraphQL, TMDB, images) and a server started in test mode.

const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const start = require("../server/index").start;

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5e2b8fa0000000049454e44ae426082", "hex");

const FAKE_KEY = "fake0000000000000000000000000000"; // fictional test key [C-05]
// Fictional JWT-shaped token (header.payload.signature of made-up values) [C-05].
const FAKE_JWT = "eyJ" + "hbGciOiJub25lIn0" + ".eyJ" + "zdWIiOiJ0ZXN0In0" + ".fakesignaturefakesignature";

const prov = (id, name) => ({ provider_id: id, provider_name: name, logo_path: `/logo${id}.png`, display_priority: id });
const TMDB = {
  "/3/search/multi": { results: [
    { media_type: "tv", id: 1, name: "Matlock <img src=x onerror=alert(1)>", first_air_date: "2024-09-22", overview: "Legal drama", poster_path: "/poster1.jpg" },
    { media_type: "movie", id: 2, title: "Sample Movie", release_date: "2020-05-01", overview: "x", poster_path: "../../etc/passwd" },
    { media_type: "person", id: 3, name: "Someone" },
    { media_type: "tv", id: "1; DROP TABLE", name: "bad id" },
  ] },
  "/3/tv/1": { id: 1, name: "Matlock", first_air_date: "2024-09-22", status: "Returning Series", poster_path: "/p.jpg",
    next_episode_to_air: { air_date: "2099-02-01", season_number: 3, episode_number: 1 },
    seasons: [{ season_number: 0, air_date: "2024-01-01" }, { season_number: 1, air_date: "2024-09-22" }, { season_number: 2, air_date: "2025-10-12" }, { season_number: 3, air_date: "2099-02-01" }] },
  "/3/tv/1/season/1/watch/providers": { results: { NL: { link: "https://www.themoviedb.org/tv/1/watch?locale=NL", flatrate: [prov(8, "Netflix"), prov(72, "Videoland")], buy: [prov(2, "Apple TV")] }, US: { flatrate: [prov(531, "Paramount Plus")] } } },
  "/3/tv/1/season/2/watch/providers": { results: JSON.parse(JSON.stringify({
    FR: { flatrate: [prov(8, "Netflix")] },
    US: { flatrate: [prov(531, "Paramount Plus"), prov(582, "Paramount+ Amazon Channel")] },
    SA: { flatrate: [prov(9, "Shahid")] },
    NL: { buy: [prov(2, "Apple TV")] },
    BE: { link: "javascript:alert(1)", flatrate: [prov(99, "Evil TV")] },
    XYZ: { flatrate: [prov(98, "Bad country")] },
  })) },
  "/3/tv/1/season/3/watch/providers": { results: {} },
  // the whole series: RTP Play in Portugal only here, not per season
  "/3/tv/1/watch/providers": { results: { PT: { link: "https://www.themoviedb.org/tv/1/watch?locale=PT", flatrate: [prov(452, "RTP Play")] } } },
  "/3/authentication": { success: true, status_code: 1, status_message: "Success." },
  "/3/watch/providers/tv": { results: [
    { provider_id: 8, provider_name: "Netflix", logo_path: "/nf.jpg", display_priorities: { NL: 1, FR: 2 } },
    { provider_id: 337, provider_name: "Disney Plus", logo_path: "/dp.jpg", display_priorities: { NL: 3 } },
    { provider_id: 1899, provider_name: "HBO Max", logo_path: "/max.jpg", display_priorities: { NL: 4, PT: 2 } },
    { provider_id: 1773, provider_name: "SkyShowtime", logo_path: "/sst.jpg", display_priorities: { NL: 5, PT: 6 } },
    { provider_id: 452, provider_name: "RTP Play", logo_path: "/rtp.jpg", display_priorities: { PT: 1 } },
    { provider_id: 582, provider_name: "Paramount+ Amazon Channel", logo_path: "/pac.jpg", display_priorities: { US: 9 } },
    { provider_id: 666, provider_name: "<script>x</script>", logo_path: "/x.jpg" },
  ] },
  "/3/watch/providers/movie": { results: [
    { provider_id: 8, provider_name: "Netflix", logo_path: "/nf.jpg", display_priorities: { NL: 1 } },
    { provider_id: 10, provider_name: "Amazon Video", logo_path: "/av.jpg", display_priorities: { NL: 9 } },
  ] },
  "/3/movie/2": { id: 2, title: "Sample Movie", release_date: "2020-05-01" },
  // in cinemas in NL since 10 days ago, coming to BE in 20 days, long ago in GB
  "/3/movie/2/release_dates": { id: 2, results: [
    { iso_3166_1: "NL", release_dates: [{ type: 3, release_date: new Date(Date.now() - 10 * 864e5).toISOString() }, { type: 1, release_date: "2020-01-01T00:00:00.000Z" }] },
    { iso_3166_1: "BE", release_dates: [{ type: 3, release_date: new Date(Date.now() + 20 * 864e5).toISOString() }] },
    { iso_3166_1: "GB", release_dates: [{ type: 3, release_date: "2020-05-01T00:00:00.000Z" }, { type: 4, release_date: "2020-08-01T00:00:00.000Z" }] },
  ] },
  "/3/movie/2/watch/providers": { results: { GB: { flatrate: [prov(337, "Disney Plus")] }, DE: { flatrate: [prov(337, "Disney Plus")] } } },
  "/3/tv/1/external_ids": { imdb_id: "tt1234567" },
  "/3/movie/2/external_ids": { imdb_id: "javascript:alert(1)" },
  "/3/discover/movie": { results: [
    { id: 101, title: "Movie A", release_date: "2023-01-01", vote_average: 7.9, genre_ids: [35, 18], overview: "a", poster_path: "/a.jpg" },
    { id: 102, title: "Movie B <b>", release_date: "2022-01-01", vote_average: 7.1, genre_ids: [27], overview: "b" },
    { id: 103, title: "Movie C", release_date: "2021-01-01", vote_average: 6.5, genre_ids: [35] },
  ] },
  "/3/discover/tv": { results: [
    { id: 201, name: "Series A", first_air_date: "2024-01-01", vote_average: 8.2, genre_ids: [18] },
    { id: 202, name: "Series B", first_air_date: "2020-01-01", vote_average: 7.4, genre_ids: [35] },
  ] },
  "/3/movie/101/recommendations": { results: [{ id: 103 }] },
};
const OMDB = { Response: "True", Title: "Matlock", imdbRating: "7.4", Ratings: [{ Source: "Internet Movie Database", Value: "7.4/10" }, { Source: "Rotten Tomatoes", Value: "93%" }], tomatoURL: "https://www.rottentomatoes.com/tv/matlock_2024" };
// MDBList's shape: a "ratings" list with one entry per source. Series 1 has a critics and audience score OMDb lacks.
const MDBLIST = { title: "Matlock", ratings: [
  { source: "imdb", value: 7.5, score: 75, votes: 1000 },
  { source: "tomatoes", value: 95, score: 95, url: "https://www.rottentomatoes.com/tv/matlock_2024" },
  { source: "tomatoesaudience", value: 81, score: 81 },
  { source: "tomatoes", value: "<script>", url: "javascript:alert(1)" },
] };
const SA = { streamingOptions: {
  nl: [{ service: { name: "Netflix" }, type: "subscription", audios: [{ language: "eng" }, { language: "nld" }], subtitles: [{ closedCaptions: false, locale: { language: "eng" } }] }],
  fr: [{ service: { name: "Netflix" }, type: "subscription", audios: [{ language: "fra" }], subtitles: [{ locale: { language: "fra" } }] }],
  __proto__x: [{ service: { name: "Polluter" } }],
} };
// A hostile response: a "__proto__" country key must not pollute anything.
TMDB["/3/tv/1/season/2/watch/providers"].results = Object.assign(JSON.parse('{"__proto__": {"flatrate": [{"provider_name": "Polluter"}]}}'), TMDB["/3/tv/1/season/2/watch/providers"].results);

function startUpstream() {
  const calls = [];
  const server = http.createServer((req, res) => {
    calls.push({ method: req.method, url: req.url, headers: req.headers });
    const u = new URL(req.url, "http://x");
    const send = (o, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (u.pathname.startsWith("/img/")) { res.writeHead(200, { "content-type": "image/png" }); return res.end(PNG); }
    if (u.pathname.startsWith("/notimg")) { res.writeHead(200, { "content-type": "image/png" }); return res.end("<svg onload=alert(1)>"); }
    if (u.pathname === "/omdb/") return String(u.searchParams.get("apikey") || "").startsWith("fake") ? send(OMDB) : send({ Response: "False", Error: "Invalid API key!" }, 401);
    if (u.pathname.startsWith("/mdb/imdb/")) {
      if (!String(u.searchParams.get("apikey") || "").startsWith("fake")) return send({ error: "Invalid API key!" }, 403);
      return /^\/mdb\/imdb\/(movie|show)\/tt\d+$/.test(u.pathname) ? send(MDBLIST) : send({ error: "bad path" }, 404);
    }
    if (u.pathname.startsWith("/sa/shows/")) return String(req.headers["x-rapidapi-key"] || "").startsWith("fake") ? send(SA) : send({ message: "You are not subscribed to this API." }, 403);
    // Fake TMDB accepts fictional keys only: any v3 key starting with "fake", or the fake JWT below.
    const authed = String(u.searchParams.get("api_key") || "").startsWith("fake") || req.headers.authorization === `Bearer ${FAKE_JWT}`;
    if (!authed) return send({ status_message: "Invalid API key" }, 401);
    const body = TMDB[u.pathname];
    if (!body) return send({ status_message: "not found" }, 404);
    // like TMDB: the service list for one country holds only the services offered there
    const region = u.searchParams.get("watch_region");
    if (region && /^\/3\/watch\/providers\//.test(u.pathname)) return send({ results: body.results.filter((p) => p.display_priorities && region in p.display_priorities) });
    send(body);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, calls, port: server.address().port })));
}

async function startApp({ dataDir, upstreamPort, env = {} } = {}) {
  dataDir ||= fs.mkdtempSync(path.join(os.tmpdir(), "streamscout-test-"));
  const app = await start({
    NODE_ENV: "test", PORT: "0", HOST: "127.0.0.1", DATA_DIR: dataDir, TRUST_PROXY: "1",
    STREAMSCOUT_TEST_BASES: JSON.stringify({ bases: { tmdb: `http://localhost:${upstreamPort}/3`, omdb: `http://localhost:${upstreamPort}/omdb`, sa: `http://localhost:${upstreamPort}/sa`, mdblist: `http://localhost:${upstreamPort}/mdb` }, httpHosts: ["localhost"] }),
    ...env,
  }, { silent: true });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return { app, base, dataDir };
}

// Small client that behaves like the browser page (same-origin header, cookie jar).
function client(base, { ip = "10.0.0.1" } = {}) {
  let cookie = "";
  async function call(method, p, body, extraHeaders = {}) {
    const headers = { "sec-fetch-site": "same-origin", "x-forwarded-for": ip, ...extraHeaders };
    if (cookie) headers.cookie = cookie;
    let payload;
    if (body !== undefined) { headers["content-type"] ??= "application/json"; payload = typeof body === "string" ? body : JSON.stringify(body); }
    const res = await fetch(base + p, { method, headers, body: payload, redirect: "manual" });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, headers: res.headers, setCookie: set };
  }
  return {
    get: (p, h) => call("GET", p, undefined, h), post: (p, b, h) => call("POST", p, b ?? {}, h), del: (p, h) => call("DELETE", p, undefined, h),
    raw: call, get cookie() { return cookie; }, set cookie(v) { cookie = v; },
  };
}

const PASSWORD = "correct horse battery staple";
async function setupAccount(c, username = "owner", password = PASSWORD) {
  const r = await c.post("/api/auth/setup", { username, password });
  if (r.status !== 201) throw new Error("setup failed: " + r.text);
  const k = await c.post("/api/settings", { tmdbKey: FAKE_KEY });
  if (k.status !== 200) throw new Error("key failed: " + k.text);
  return r.json.recoveryCodes;
}

module.exports = { startUpstream, startApp, client, setupAccount, PASSWORD, PNG, FAKE_KEY, FAKE_JWT };
