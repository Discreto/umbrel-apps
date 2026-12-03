"use strict";
// Rotten Tomatoes scores (OMDb), English audio/subtitles (Streaming Availability) and recommendations.

const _test = require("node:test");
const test = _test.test;
const before = _test.before;
const after = _test.after;
const assert = require("node:assert/strict");
const _helpers = require("./helpers");

const FAKE_OMDB = "fakeomdb1";                       // fictional keys [C-05]
const FAKE_SA = "fakesa0000000000000000000000";
const FAKE_MDB = "fakemdblist0000000000";

let up, env, c;
before(async () => {
  up = await _helpers.startUpstream();
  env = await _helpers.startApp({ upstreamPort: up.port });
  c = _helpers.client(env.base);
  await _helpers.setupAccount(c);
});
after(async () => { if (env) await env.app.stop(); up.server.closeAllConnections(); up.server.close(); });

test("without OMDb or Streaming Availability keys the report has no extras and no errors", async () => {
  const r = await c.get("/api/title/tv/1");
  assert.equal(r.status, 200);
  assert.equal(r.json.ratings, null);
  assert.equal(r.json.englishChecked, false);
  assert.deepEqual(r.json.extraWarnings, []);
  assert.equal(r.json.homeAny, true, "season 1 streams in the home country (NL)");
});

test("wrong extra keys are refused before they are saved; the settings never return them", async () => {
  assert.equal((await c.post("/api/settings", { omdbKey: "wrongkey1" })).status, 502);
  assert.equal((await c.post("/api/settings", { saKey: "wrong000000000000000000000" })).status, 502);
  assert.equal((await c.post("/api/settings", { omdbKey: "has spaces!" })).status, 400);
  const ok = await c.post("/api/settings", { omdbKey: FAKE_OMDB, saKey: FAKE_SA });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.hasOmdbKey, true);
  assert.equal(ok.json.hasSaKey, true);
  assert.ok(!JSON.stringify(ok.json).includes(FAKE_OMDB) && !JSON.stringify(ok.json).includes(FAKE_SA), "keys are write-only");
});

test("the report shows the Rotten Tomatoes score and English audio and subtitles per country", async () => {
  const r = await c.get("/api/title/tv/1");
  assert.equal(r.status, 200);
  assert.equal(r.json.ratings.rottenTomatoes, 93);
  assert.equal(r.json.ratings.imdb, 7.4);
  assert.equal(r.json.ratings.rtUrl, "https://www.rottentomatoes.com/tv/matlock_2024", "the exact Rotten Tomatoes page when OMDb has it");
  assert.ok(up.calls.some((x) => x.url.includes("tomatoes=true")));
  assert.equal(r.json.englishChecked, true);
  const nl = r.json.seasons.find((s) => s.season === 1).home.providers.find((p) => p.name === "Netflix");
  assert.deepEqual(nl.english, { audio: true, subs: true });
  const fr = r.json.seasons.find((s) => s.season === 2).elsewhere.find((x) => x.country === "FR").providers[0];
  assert.deepEqual(fr.english, { audio: false, subs: false });
  const sa = up.calls.find((x) => x.url.startsWith("/sa/shows/tt1234567"));
  assert.equal(sa.headers["x-rapidapi-host"], "streaming-availability.p.rapidapi.com");
});

test("MDBList: wrong key refused before saving; its Rotten Tomatoes critics and audience scores win over OMDb", async () => {
  assert.equal((await c.post("/api/settings", { mdblistKey: "wrongmdblist00" })).status, 502);
  assert.equal((await c.post("/api/settings", { mdblistKey: "bad key!" })).status, 400);
  const ok = await c.post("/api/settings", { mdblistKey: FAKE_MDB });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.hasMdblistKey, true);
  assert.ok(!JSON.stringify(ok.json).includes(FAKE_MDB), "key is write-only");
  const r = await c.get("/api/title/tv/1");
  assert.equal(r.status, 200);
  assert.equal(r.json.ratings.rottenTomatoes, 95, "MDBList first");
  assert.equal(r.json.ratings.rtAudience, 81);
  assert.equal(r.json.ratings.imdb, 7.5);
  assert.equal(r.json.ratings.rtUrl, "https://www.rottentomatoes.com/tv/matlock_2024");
  assert.deepEqual(r.json.ratings.sources, ["OMDb", "MDBList"]);
  assert.ok(up.calls.some((x) => x.url.startsWith("/mdb/imdb/show/tt1234567")), "series are looked up as shows");
  // with only MDBList, scores still come
  assert.equal((await c.post("/api/settings", { clear: ["omdbKey"] })).status, 200);
  const only = await c.get("/api/title/tv/1");
  assert.equal(only.json.ratings.rottenTomatoes, 95);
  assert.deepEqual(only.json.ratings.sources, ["MDBList"]);
  assert.equal((await c.post("/api/settings", { omdbKey: FAKE_OMDB })).status, 200);
});

test("a bad IMDb id from upstream is ignored (no lookup with it)", async () => {
  const r = await c.get("/api/title/movie/2");
  assert.equal(r.status, 200);
  assert.equal(r.json.ratings, null);
  assert.ok(!up.calls.some((x) => x.url.includes("javascript")));
});

test("recommendations wait for the first-run tastes, then give a movie and a series per subscription", async () => {
  const first = await c.get("/api/home");
  assert.equal(first.status, 200);
  assert.equal(first.json.needsSetup, true);
  assert.equal((await c.post("/api/settings", { recGenres: ["comedy", "nope"] })).status, 400);
  assert.equal((await c.post("/api/settings", { recMinRating: 9 })).status, 400);
  const s = await c.post("/api/settings", { recGenres: ["comedy", "drama"], recAvoid: ["horror"], recMinRating: 6, recSince: 2015, recOnboarded: true, myServices: ["Netflix", "Unknown Service"] });
  assert.equal(s.status, 200);
  const r = await c.get("/api/home");
  assert.equal(r.status, 200);
  const nf = r.json.services.find((x) => x.name === "Netflix");
  assert.ok(nf.movie && nf.tv, "one movie and one series");
  assert.equal(nf.movie.type, "movie");
  assert.equal(nf.tv.type, "tv");
  assert.equal(r.json.services.find((x) => x.name === "Unknown Service").missing, true);
  const disc = up.calls.find((x) => x.url.startsWith("/3/discover/movie"));
  const q = new URL(disc.url, "http://x").searchParams;
  assert.equal(q.get("watch_region"), "NL");
  assert.equal(q.get("with_watch_providers"), "8");
  assert.equal(q.get("with_genres"), "35|18");
  assert.equal(q.get("without_genres"), "27");
  assert.equal(q.get("vote_average.gte"), "6");
  assert.equal(q.get("primary_release_date.gte"), "2015-01-01");
});

test("watched and not-for-me titles disappear; feedback can be undone; bad feedback is refused", async () => {
  const before = (await c.get("/api/home")).json.services.find((x) => x.name === "Netflix").movie;
  assert.equal((await c.post("/api/feedback", { type: before.type, id: before.id, kind: "watched", name: before.name, genres: before.genres })).status, 200);
  const after = (await c.get("/api/home")).json.services.find((x) => x.name === "Netflix").movie;
  assert.notEqual(after && after.id, before.id);
  const list = (await c.get("/api/feedback")).json.feedback;
  assert.equal(list[0].id, before.id);
  assert.equal(list[0].kind, "watched");
  assert.equal((await c.del(`/api/feedback/movie/${before.id}`)).status, 200);
  assert.equal((await c.get("/api/feedback")).json.feedback.length, 0);
  for (const bad of [{ type: "game", id: 1, kind: "like" }, { type: "tv", id: -1, kind: "like" }, { type: "tv", id: 1, kind: "love" }, { type: "tv", id: "1 OR 1=1", kind: "like" }]) {
    assert.equal((await c.post("/api/feedback", bad)).status, 400, JSON.stringify(bad));
  }
});

test("'more like this' asks TMDB for similar titles; recommendation routes need a session", async () => {
  assert.equal((await c.post("/api/feedback", { type: "movie", id: 101, kind: "like", name: "Movie A", genres: [35] })).status, 200);
  assert.equal((await c.get("/api/home")).status, 200);
  assert.ok(up.calls.some((x) => x.url.startsWith("/3/movie/101/recommendations")));
  const anon = _helpers.client(env.base, { ip: "10.9.9.9" });
  for (const [m, p] of [["get", "/api/home"], ["get", "/api/feedback"], ["post", "/api/feedback"], ["get", "/api/extras/tv/1"]]) {
    assert.equal((await anon[m](p)).status, 401, p);
  }
});

test("extras give a card's Rotten Tomatoes score", async () => {
  const r = await c.get("/api/extras/tv/1?name=Matlock");
  assert.equal(r.status, 200);
  assert.equal(r.json.ratings.rottenTomatoes, 95, "MDBList (saved above) comes before OMDb");
  assert.equal((await c.get("/api/extras/game/1")).status, 400);
});

test("watch list: add, list, remove; marking watched takes it off; posters must be TMDB images", async () => {
  const poster = "/api/img?u=" + encodeURIComponent("https://image.tmdb.org/t/p/w185/abc123.jpg");
  assert.equal((await c.post("/api/watchlist", { type: "movie", id: "501", name: "Atlas", poster, year: "2024" })).status, 200);
  assert.equal((await c.post("/api/watchlist", { type: "tv", id: "502", name: "Lighthouse", poster: "https://evil.example/x.jpg", year: "20x4" })).status, 200);
  let lib = (await c.get("/api/library")).json;
  const atlas = lib.watchlist.find((t) => t.id === "501"), light = lib.watchlist.find((t) => t.id === "502");
  assert.equal(atlas.poster, poster);
  assert.equal(light.poster, null, "a poster from anywhere else is dropped");
  assert.equal(light.year, "", "a year must be four digits");
  // watched: off the watch list, onto the watched list with its poster
  assert.equal((await c.post("/api/feedback", { type: "movie", id: "501", kind: "watched", name: "Atlas", poster, year: "2024" })).status, 200);
  lib = (await c.get("/api/library")).json;
  assert.equal(lib.watchlist.some((t) => t.id === "501"), false);
  assert.equal(lib.watched.find((t) => t.id === "501").poster, poster);
  assert.equal((await c.del("/api/watchlist/tv/502")).status, 200);
  assert.equal((await c.get("/api/library")).json.watchlist.length, 0);
  // negative: bad type / id, wrong method
  assert.equal((await c.post("/api/watchlist", { type: "book", id: "1" })).status, 400);
  assert.equal((await c.post("/api/watchlist", { type: "tv", id: "-3" })).status, 400);
  assert.equal((await c.del("/api/watchlist/book/1")).status, 404);
});

test("new picks for one service only for your own services; library and returning need a session", async () => {
  assert.equal((await c.post("/api/home/regenerate", { service: "Not My Service" })).status, 400);
  assert.equal((await c.post("/api/home/regenerate", {})).status, 400);
  const anon = _helpers.client(env.base);
  for (const p of ["/api/library", "/api/returning"]) assert.equal((await anon.get(p)).status, 401, p);
  assert.equal((await anon.post("/api/watchlist", { type: "movie", id: "1" })).status, 401);
  const r = await c.get("/api/returning");
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.items));
});

test("a subscription not offered at home (RTP Play from NL) still gets picks, from a country where it streams", async () => {
  assert.equal((await c.post("/api/settings", { myServices: ["Netflix", "RTP Play"] })).status, 200);
  const r = await c.get("/api/home");
  assert.equal(r.status, 200);
  const rtp = r.json.services.find((x) => x.name === "RTP Play");
  assert.ok(rtp && !rtp.missing, "not shown as missing");
  assert.equal(rtp.region, "PT");
  assert.equal(r.json.services.find((x) => x.name === "Netflix").region, null, "home services need no other country");
  const disc = up.calls.filter((x) => x.url.startsWith("/3/discover/")).map((x) => new URL(x.url, "http://x").searchParams).find((q) => q.get("with_watch_providers") === "452");
  assert.equal(disc.get("watch_region"), "PT");
});
