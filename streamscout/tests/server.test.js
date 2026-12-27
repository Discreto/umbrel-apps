"use strict";
// Functional tests: availability report, settings encryption, persistence across restarts, migrations.

const _test = require("node:test");
const test = _test.test;
const before = _test.before;
const after = _test.after;
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const _helpers = require("./helpers");
const startUpstream = _helpers.startUpstream;
const startApp = _helpers.startApp;
const client = _helpers.client;
const setupAccount = _helpers.setupAccount;
const PASSWORD = _helpers.PASSWORD;
const FAKE_KEY = _helpers.FAKE_KEY;
const FAKE_JWT = _helpers.FAKE_JWT;
const checkPolicy = require("../server/security/passwords").checkPolicy;
const DatabaseSync = require("node:sqlite").DatabaseSync;

let up, env, c;
before(async () => {
  up = await startUpstream();
  env = await startApp({ upstreamPort: up.port });
  c = client(env.base);
  await setupAccount(c);
});
after(async () => { if (env) await env.app.stop(); up.server.closeAllConnections(); up.server.close(); });

test("password policy: length, common passwords, no composition rules", () => {
  assert.match(checkPolicy("short"), /at least 12/);
  assert.match(checkPolicy("x".repeat(129)), /at most 128/);
  assert.match(checkPolicy("password12345"), /common/);
  assert.match(checkPolicy("Password12345!!"), /common/i);
  assert.match(checkPolicy("aaaaaaaaaaaaaaaa"), /repeated/);
  assert.match(checkPolicy("my owner password", "owner"), /username/);
  assert.equal(checkPolicy("correct horse battery staple"), null);
  assert.equal(checkPolicy("ünïcödé pässwörd 🎬🎬"), null, "any characters allowed");
  assert.equal(checkPolicy("alllowercasebutlong"), null, "no symbol/upper rules");
});

test("a key TMDB rejects is refused when saving, with a clear message, and the old key stays", async () => {
  const r = await c.post("/api/settings", { tmdbKey: "wrong000000000000000000000000000" });
  assert.equal(r.status, 502);
  assert.match(r.json.error, /TMDB rejected the key/);
  assert.equal((await c.get("/api/search?q=matlock")).status, 200, "the working key is kept");
});

test("the key is picked out of pasted text (labels, Bearer prefix, both keys pasted together)", async () => {
  const extractKey = require("../server/core").extractKey;
  assert.equal(extractKey(`API Read Access Token\n\n${FAKE_JWT}\n\nAPI Key\n\n${FAKE_KEY}`), FAKE_JWT);
  assert.equal(extractKey(`Bearer ${FAKE_JWT}`), FAKE_JWT);
  assert.equal(extractKey(`  API Key: ${FAKE_KEY}  `), FAKE_KEY);
  const r = await c.post("/api/settings", { tmdbKey: `API Read Access Token\n${FAKE_JWT}` });
  assert.equal(r.status, 200, r.text);
  assert.equal((await c.get("/api/search?q=matlock")).status, 200, "JWT sent as a Bearer header works");
  await c.post("/api/settings", { tmdbKey: FAKE_KEY });
});

test("new installs have Netflix, Disney+, HBO Max, SkyShowtime and RTP Play ticked", async () => {
  const s = (await c.get("/api/settings")).json;
  assert.deepEqual(s.myServices, ["Netflix", "Disney Plus", "HBO Max", "SkyShowtime", "RTP Play"]);
});

test("the service list has every TMDB provider once, sorted, without markup names", async () => {
  const r = await c.get("/api/providers");
  assert.equal(r.status, 200);
  const names = r.json.providers.map((p) => p.name);
  assert.deepEqual(names, ["Amazon Video", "Disney Plus", "HBO Max", "Netflix", "Paramount+ Amazon Channel", "RTP Play", "SkyShowtime"]);
  assert.equal(r.json.providers.find((p) => p.name === "Netflix").regions, 2);
  assert.equal(r.json.providers.find((p) => p.name === "Paramount+ Amazon Channel").channel, true);
  assert.match(r.json.providers[0].logo, /^\/api\/img\?u=https%3A%2F%2Fimage\.tmdb\.org/);
  const many = Array.from({ length: 60 }, (_, i) => `Service ${i}`);
  assert.equal((await c.post("/api/settings", { myServices: many })).status, 200, "up to 100 services");
  assert.equal((await c.post("/api/settings", { myServices: Array.from({ length: 101 }, (_, i) => `S${i}`) })).status, 400);
  await c.post("/api/settings", { myServices: ["Netflix"] });
});

test("search and per-season report: home country first, otherwise every country", async () => {
  const s = await c.get("/api/search?q=matlock");
  assert.equal(s.status, 200);
  assert.equal(s.json.results[0].type, "tv");
  assert.match(s.json.results[0].poster, /^\/api\/img\?u=https%3A%2F%2Fimage\.tmdb\.org/);
  const r = await c.get("/api/title/tv/1");
  assert.equal(r.status, 200);
  const [s1, s2, s3] = r.json.seasons;
  assert.equal(s1.status, "home");
  assert.deepEqual(s1.home.providers.map((p) => p.name), ["Netflix", "Videoland"], "buy offers are ignored");
  assert.equal(s2.status, "elsewhere");
  // BE carries the fake upstream's hostile "Evil TV" entry: it may show, but its javascript: link must be gone.
  const evil = s2.elsewhere.find((e) => e.country === "BE");
  assert.equal(evil.providers[0].link, null);
  assert.deepEqual(s2.elsewhere.map((e) => e.country).filter((cc) => cc !== "BE"), ["FR", "PT", "US", "SA"], "your subscription first, then countries your VPN covers, then the rest");
  // RTP Play is listed by TMDB for the whole series only: it still shows for an aired season, not an unaired one
  assert.deepEqual(s2.elsewhere.find((e) => e.country === "PT").providers.map((p) => p.name), ["RTP Play"]);
  assert.equal(s2.elsewhere[0].mine, true);
  assert.equal(s2.elsewhere.find((e) => e.country === "SA").vpn, false);
  assert.equal(s2.elsewhere.find((e) => e.country === "US").vpn, true);
  assert.deepEqual(r.json.vpn, { id: "nordvpn", name: "NordVPN" }, "NordVPN is the default");
  assert.ok(!s2.elsewhere.find((e) => e.country === "US").providers.some((p) => /channel/i.test(p.name)), "add-on channels hidden");
  assert.equal(r.json.warning, null);
  assert.equal(s3.status, "unaired");
});

test("a season streaming at home still lists your subscription abroad (RTP Play in PT from NL), nothing else", async () => {
  assert.equal((await c.post("/api/settings", { myServices: ["Netflix", "RTP Play"] })).status, 200);
  const s1 = (await c.get("/api/title/tv/1")).json.seasons[0];
  assert.equal(s1.status, "home");
  assert.deepEqual(s1.home.providers.map((p) => p.name), ["Netflix", "Videoland"]);
  assert.deepEqual(s1.elsewhere.map((e) => [e.country, e.providers.map((p) => p.name)]), [["PT", ["RTP Play"]]],
    "only subscriptions not at home; Paramount Plus in the US is not yours");
  assert.equal(s1.elsewhere[0].vpn, true);
  await c.post("/api/settings", { myServices: ["Netflix"] });
  assert.deepEqual((await c.get("/api/title/tv/1")).json.seasons[0].elsewhere, [], "not a subscription: nothing abroad");
});

test("the VPN list covers many providers, each with valid country codes", async () => {
  const r = await c.get("/api/vpns");
  assert.equal(r.status, 200);
  assert.ok(r.json.vpns.length >= 30, `only ${r.json.vpns.length} VPNs`);
  const ids = r.json.vpns.map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
  for (const v of r.json.vpns) {
    assert.ok(v.all || v.countries.length >= 20, `${v.name} has too few countries`);
    for (const cc of v.countries) assert.match(cc, /^[A-Z]{2}$/, `${v.name}: ${cc}`);
    assert.equal(new Set(v.countries).size, v.countries.length, `${v.name} lists a country twice`);
  }
  assert.deepEqual(r.json.special.map((v) => v.id), ["custom", "none"]);
});

test("picking another VPN changes which countries are marked; unknown VPNs are refused", async () => {
  const sa = async () => (await c.get("/api/title/tv/1")).json.seasons[1].elsewhere.find((e) => e.country === "SA");
  assert.equal((await c.post("/api/settings", { vpnProvider: "pia" })).status, 200);
  assert.equal((await sa()).vpn, true, "PIA has Saudi Arabia, NordVPN doesn't");
  assert.equal((await c.post("/api/settings", { vpnProvider: "hma" })).status, 200);
  assert.equal((await sa()).vpn, true, "HMA covers every country");
  assert.equal((await c.post("/api/settings", { vpnProvider: "custom", customVpnCountries: ["fr"] })).json.customVpnCountries[0], "FR");
  const rep = (await c.get("/api/title/tv/1")).json;
  assert.deepEqual(rep.seasons[1].elsewhere.filter((e) => e.vpn).map((e) => e.country), ["FR"]);
  assert.equal((await c.post("/api/settings", { vpnProvider: "none" })).status, 200);
  const none = (await c.get("/api/title/tv/1")).json;
  assert.equal(none.vpn, null);
  assert.ok(none.seasons[1].elsewhere.every((e) => e.vpn === false));
  for (const body of [{ vpnProvider: "evilvpn" }, { vpnProvider: "__proto__" }, { vpnProvider: 1 }, { customVpnCountries: ["FRA"] }, { customVpnCountries: "FR" }, { nordCountries: ["FR"] }]) {
    assert.equal((await c.post("/api/settings", body)).status, 400, JSON.stringify(body));
  }
  await c.post("/api/settings", { vpnProvider: "nordvpn" });
});

test("2.0's NordVPN list migrates: an edited list becomes the custom list, the default means NordVPN", () => {
  const { makeSettings } = require("../server/settings");
  const { DatabaseSync: Db } = require("node:sqlite");
  const cipher = { encrypt: (v) => v, decrypt: (v) => v };
  const logger = { error() {}, security() {} };
  const make = (value) => {
    // a 2.0 database: the old list sits in settings; migration 4 moves it to the first account's own settings
    const db = new Db(":memory:");
    const { MIGRATIONS } = require("../server/db");
    db.exec(MIGRATIONS[0].sql);
    db.prepare("INSERT INTO users (username, password_hash, created_at, password_changed_at) VALUES ('owner', 'x', 0, 0)").run();
    if (value !== undefined) db.prepare("INSERT INTO settings VALUES ('nordCountries', ?, 0)").run(value);
    for (const m of MIGRATIONS.slice(1)) db.exec(m.sql);
    return require("../server/people").runAs(1, () => makeSettings({ db, cipher, logger, defaults: { homeCountry: "NL" } }).get());
  };
  assert.equal(make(undefined).vpnProvider, "nordvpn");
  assert.equal(make(JSON.stringify(require("../server/settings").DEFAULT_NORD)).vpnProvider, "nordvpn");
  const edited = make(JSON.stringify(["FR", "DE"]));
  assert.equal(edited.vpnProvider, "custom");
  assert.deepEqual(edited.customVpnCountries, ["FR", "DE"]);
  assert.equal(make("not json").vpnProvider, "nordvpn", "a broken old value falls back safely");
  assert.equal(make(JSON.stringify(["XYZ"])).vpnProvider, "nordvpn");
});

test("the UI's static files are served with the right types, the font included", async () => {
  const html = await (await fetch(env.base + "/")).text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(assets.some((a) => a.endsWith(".js")) && assets.some((a) => a.endsWith(".css")), "the built page links its script and stylesheet");
  const css = await (await fetch(env.base + assets.find((a) => a.endsWith(".css")))).text();
  const font = css.match(/url\((\/assets\/geist-variable[^)]*\.woff2)\)/);
  assert.ok(font, "the stylesheet bundles the Geist font");
  for (const [p, type] of [["/", /text\/html/], ...assets.map((a) => [a, a.endsWith(".js") ? /javascript/ : /css/]), [font[1], /^font\/woff2$/], ["/theme-init.js", /javascript/], ["/icon.svg", /svg/], ["/manifest.webmanifest", /manifest/], ...["icon-192", "icon-512", "icon-maskable-192", "icon-maskable-512", "apple-touch-icon"].map((n) => [`/${n}.png`, /^image\/png$/])]) {
    const r = await fetch(env.base + p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get("content-type"), type, p);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff", p);
  }
  // Android only offers "Install app" when the manifest names icons that exist, and gets past Umbrel's login with the visitor's cookies
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest" crossorigin="use-credentials">/);
  const manifest = await (await fetch(env.base + "/manifest.webmanifest")).json();
  for (const i of manifest.icons) assert.equal((await fetch(env.base + i.src)).headers.get("content-type"), i.type, i.src);
  assert.ok(!/<script>[^<]/.test(html), "no inline scripts (CSP script-src 'self')");
  assert.equal((await fetch(env.base + "/assets/../server/app.js")).status, 404, "no path traversal through the static map");
  assert.equal((await fetch(env.base + "/assets/../../package.json")).status, 404, "no path traversal through the static map");
});

test("new in cinemas: recent theatrical releases in the home country, asked with that country's dates", async () => {
  const r = await c.get("/api/cinema");
  assert.equal(r.status, 200);
  assert.equal(r.json.country, "NL");
  assert.deepEqual(r.json.movies.map((m) => m.name).sort(), ["Movie A", "Movie B <b>", "Movie C"], "names are data; React escapes them");
  const call = up.calls.filter((x) => x.url.startsWith("/3/discover/movie")).pop();
  const q = new URL(call.url, "http://x").searchParams;
  assert.equal(q.get("region"), "NL");
  assert.equal(q.get("with_release_type"), "2|3");
  assert.match(q.get("release_date.gte"), /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(r.json.movies.every((m) => m.poster === null || m.poster.startsWith("/api/img?u=")));
});

test("movies get a single row", async () => {
  const r = await c.get("/api/title/movie/2");
  assert.equal(r.status, 200);
  assert.equal(r.json.seasons.length, 1);
  assert.equal(r.json.seasons[0].season, null);
  assert.deepEqual(r.json.seasons[0].elsewhere.map((e) => e.country).sort(), ["DE", "GB"]);
  // in cinemas in the home country (NL) according to TMDB's release dates
  assert.equal(r.json.cinema.status, "now");
  assert.equal(r.json.cinema.country, "NL");
  assert.match(r.json.cinema.date, /^\d{4}-\d{2}-\d{2}$/);
});

test("the TMDB key is encrypted at rest and never returned", async () => {
  const key = "fakekeyfakekeyfakekeyfakekey0001";
  const r = await c.post("/api/settings", { tmdbKey: key, homeCountry: "be" });
  assert.equal(r.status, 200);
  assert.equal(r.json.hasTmdbKey, true);
  assert.equal(r.json.homeCountry, "BE");
  const soon = await c.get("/api/title/movie/2");
  assert.equal(soon.json.cinema.status, "soon", "coming to cinemas in Belgium");
  const series = await c.get("/api/title/tv/1");
  assert.equal(series.json.cinema, null, "only movies");
  assert.ok(!JSON.stringify(r.json).includes(key));
  assert.ok(!JSON.stringify((await c.get("/api/settings")).json).includes(key));
  const row = env.app.services.db.prepare("SELECT value, encrypted FROM settings WHERE key = 'tmdbKey'").get();
  assert.equal(row.encrypted, 1);
  assert.ok(!row.value.includes(key));
  assert.match(row.value, /^v1\./);
  // clearing the key works, and empty string keeps it
  assert.equal((await c.post("/api/settings", { tmdbKey: "" })).json.hasTmdbKey, true, "empty keeps the key");
  assert.equal((await c.post("/api/settings", { clear: ["tmdbKey"], homeCountry: "NL" })).json.hasTmdbKey, false);
  assert.equal((await c.get("/api/search?q=matlock")).json.code, "no_key", "search explains that a key is needed");
  assert.equal((await c.post("/api/settings", { rapidApiKey: "0123456789abcdef0123456789abcdef" })).status, 400, "removed options are refused");
  await c.post("/api/settings", { tmdbKey: FAKE_KEY });
});

test("delete all data needs re-auth and clears your own settings (the app-wide keys stay)", async () => {
  env.app.services.db.prepare("UPDATE sessions SET reauth_at = 0").run();
  assert.equal((await c.post("/api/data/delete-all", {})).status, 401);
  await c.post("/api/auth/reauth", { password: PASSWORD });
  await c.post("/api/settings", { homeCountry: "FR" });
  assert.equal((await c.post("/api/data/delete-all", {})).status, 200);
  const after = (await c.get("/api/settings")).json;
  assert.equal(after.hasTmdbKey, true);
  assert.notEqual(after.homeCountry, "FR");
});

test("security events are paginated with a maximum page size", async () => {
  const r = await c.get("/api/security/events?limit=2&page=0");
  assert.equal(r.status, 200);
  assert.equal(r.json.events.length, 2);
  assert.equal(r.json.hasMore, true);
  assert.equal((await c.get("/api/security/events?limit=101")).status, 400);
});

test("files in /data are private (umask 077) and the secret key is 0600", () => {
  const mode = (p) => fs.statSync(path.join(env.dataDir, p)).mode & 0o777;
  assert.equal(mode("secret.key"), 0o600);
  assert.equal(mode("streamscout.db") & 0o077, 0);
});

test("data persists across a restart; migrations are idempotent", async () => {
  await c.post("/api/settings", { homeCountry: "FR", tmdbKey: "fakekeyfakekeyfakekeyfakekey0001" });
  await env.app.stop();
  // restart twice on the same data dir
  for (let i = 0; i < 2; i++) {
    env = await startApp({ dataDir: env.dataDir, upstreamPort: up.port });
    c = client(env.base);
    assert.equal((await c.post("/api/auth/login", { username: "owner", password: PASSWORD })).status, 200);
    const s = (await c.get("/api/settings")).json;
    assert.equal(s.homeCountry, "FR");
    assert.equal(s.hasTmdbKey, true, "encrypted key still readable with the same secret");
    if (i === 0) await env.app.stop();
  }
  const db = new DatabaseSync(path.join(env.dataDir, "streamscout.db"));
  assert.deepEqual(db.prepare("SELECT version FROM schema_migrations").all().map((r) => r.version), [1, 2, 3, 4, 5, 6, 7]);
  db.close();
});

test("a different SECRET_KEY can't read stored keys (fails safe to defaults)", async () => {
  await env.app.stop();
  env = await startApp({ dataDir: env.dataDir, upstreamPort: up.port, env: { SECRET_KEY: "ab".repeat(32) } });
  c = client(env.base);
  await c.post("/api/auth/login", { username: "owner", password: PASSWORD });
  assert.equal((await c.get("/api/settings")).json.hasTmdbKey, false);
});

test("bad configuration is refused at startup with a clear message", () => {
  const { loadConfig } = require("../server/config");
  assert.throws(() => loadConfig({ PORT: "99999", DATA_DIR: "/tmp/x" }), /PORT must be/);
  assert.throws(() => loadConfig({ DATA_DIR: "relative/path" }), /absolute path/);
  assert.throws(() => loadConfig({ DATA_DIR: "/tmp/x", SECRET_KEY: "tooshort" }), /SECRET_KEY/);
  assert.throws(() => loadConfig({ DATA_DIR: "/tmp/x", STREAMSCOUT_TEST_BASES: "{}" }), /only allowed when NODE_ENV=test/);
  assert.throws(() => loadConfig({ DATA_DIR: "/tmp/x", HOME_COUNTRY: "Netherlands" }), /HOME_COUNTRY/);
});

test("storage failure gives a visible degraded state instead of a crash", async () => {
  const fsPath = path.join(env.dataDir, "..", "streamscout-blocked-" + process.pid);
  fs.writeFileSync(fsPath, "not a directory");
  const { start } = require("../server/index");
  // DATA_DIR exists as a file → config refuses it (clear message, no crash loop of half-started server)
  await assert.rejects(start({ NODE_ENV: "test", PORT: "0", HOST: "127.0.0.1", DATA_DIR: fsPath }, { silent: true }), /not writable/);
  fs.rmSync(fsPath);
});

test("image proxy serves real images with nosniff and refuses non-images", async () => {
  // Point the proxy at the fake upstream by calling the module directly (production host allowlist stays fixed).
  const { makeImages } = require("../server/images");
  const { makeSafeFetch } = require("../server/security/safefetch");
  const { makeLogger } = require("../server/security/log");
  const lookup = async () => ["127.0.0.1"];
  const port = up.port;
  const safeFetch = async (url, opts) => makeSafeFetch({ allowedHosts: new Set(), httpHosts: new Set(["image.tmdb.org"]), lookup, allowAddress: () => true })(url.replace("https://image.tmdb.org", `http://image.tmdb.org:${port}`), opts);
  const images = makeImages({ dataDir: env.dataDir, safeFetch, logger: makeLogger({ silent: true }) });
  const ok = await images.get("https://image.tmdb.org/img/a.png");
  assert.equal(ok.type, "image/png");
  await assert.rejects(images.get("https://image.tmdb.org/notimg/a.png"), { status: 415 });
  await assert.rejects(images.get("https://image.tmdb.org/../../etc/passwd"), (e) => e.status === 415 || e.status === 404 || e.status === 502);
});
