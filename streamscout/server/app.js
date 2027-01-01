"use strict";
// HTTP app. Middleware order (as in My Finances):
//   requestId → securityHeaders → csrfGuard → requireSession → bodyLimit → routes → errorHandler
// Every route is declared below with its access level; anything not listed is denied [A01-1, A01-3].

const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const H = require("./security/http");
const makeRateLimiter = require("./security/ratelimit").makeRateLimiter;
const stripControl = require("./text").stripControl;
const SCHEMA = require("./settings").SCHEMA;
const vpnCatalog = require("./vpns").catalog;
const { cleanPublicAddress, makePublicAddress } = require("./security/public-address");
const { runAs } = require("./people");

const { HttpError } = H;
const BODY_LIMIT = 1024 * 1024; // 1 MB: the app has no uploads
// The built UI (npm run build → web/dist). Read once at startup into a fixed map of routes, so a request
// can only ever get one of these files: no path from the URL touches the file system [A01-6].
const WEB_DIR = path.join(__dirname, "..", "web", "dist");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml",
  ".woff2": "font/woff2", ".png": "image/png", ".webmanifest": "application/manifest+json", ".json": "application/json",
};
function loadStatic(dir) {
  if (!fs.existsSync(path.join(dir, "index.html"))) throw new Error(`The UI isn't built: ${dir}/index.html is missing. Run "npm run build" first.`);
  const map = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      const type = TYPES[path.extname(e.name).toLowerCase()];
      if (!type) continue;
      const rel = "/" + path.relative(dir, full).split(path.sep).join("/");
      const hashed = rel.startsWith("/assets/");
      map.set(rel === "/index.html" ? "/" : rel, { buf: fs.readFileSync(full), type, cache: hashed ? "public, max-age=31536000, immutable" : "no-cache" });
    }
  };
  walk(dir);
  return map;
}
// Unauthenticated API paths. Keep this list short; it is tested.
const PUBLIC_API = new Set(["GET /api/auth/status", "POST /api/auth/setup", "POST /api/auth/login", "POST /api/auth/recover",
  "POST /api/auth/signup", "POST /api/auth/owner-reset/start", "POST /api/auth/owner-reset/finish",
  // Sign in with Pocket ID (security/sso.js): each checks its own state cookie or ticket
  "POST /api/auth/oidc/begin", "GET /api/auth/oidc/callback", "GET /api/auth/oidc/pending", "POST /api/auth/oidc/request"]);

const TYPE_RE = /^(tv|movie)$/;
const ID_RE = /^\d{1,10}$/;

function createApp({ config, logger, auth, sso, settings, core, images, recs, notify, alerts, myKeys = { sync: async () => false }, state }) {
  const staticFiles = loadStatic(WEB_DIR);
  let paFor = null, pa = null;
  const publicAddress = () => { if (!state.db) return null; if (paFor !== state.db) { pa = makePublicAddress(state.db); paFor = state.db; } return pa; };
  const limits = {
    setup: makeRateLimiter({ windowMs: 15 * 60_000, max: 10 }),
    search: makeRateLimiter({ windowMs: 60_000, max: 30 }),
    title: makeRateLimiter({ windowMs: 60_000, max: 20 }),
    img: makeRateLimiter({ windowMs: 60_000, max: 600 }),
    extras: makeRateLimiter({ windowMs: 60_000, max: 120 }),
    settings: makeRateLimiter({ windowMs: 60_000, max: 30 }),
    signup: makeRateLimiter({ windowMs: 15 * 60_000, max: 5 }),
    ownerReset: makeRateLimiter({ windowMs: 15 * 60_000, max: 12 }),
    sso: makeRateLimiter({ windowMs: 60_000, max: 30 }),
    notifyTest: makeRateLimiter({ windowMs: 10 * 60_000, max: 10 }),
  };
  // per-day "new picks" counters per service (memory only: a restart brings back the day's first picks)
  const salts = { day: "", by: {} };
  const saltsFor = (day, userId) => { if (salts.day !== day) { salts.day = day; salts.by = {}; } return (salts.by[userId] ||= {}); }; // per person
  const limit = (name, key, req) => {
    const wait = limits[name].check(key);
    if (wait) {
      logger.security("rate_limited", { ip: req.ip, requestId: req.id, detail: { what: name } });
      const e = new HttpError(429, "Too many requests. Wait a moment and try again.");
      e.retryAfter = wait;
      throw e;
    }
  };
  const json = (res, status, body, cookie) => H.sendJson(res, status, body, cookie ? { "Set-Cookie": cookie } : {});

  // ---- route table: [method, pattern, handler] — all need a session unless listed in PUBLIC_API ----
  const routes = [
    ["GET", "/api/auth/status", (req, res) => json(res, 200, auth.status(req.session, sso.enabled()))],
    // ---- Sign in with Pocket ID (security/sso.js)
    ["POST", "/api/auth/oidc/begin", async (req, res) => { limit("sso", req.ip, req); const r = await sso.begin(req, req.session, req.body); json(res, 200, { url: r.url }, r.cookie); }],
    ["GET", "/api/auth/oidc/callback", async (req, res) => {
      limit("sso", req.ip, req);
      const r = await sso.callback(req, req.session);
      res.writeHead(302, { Location: r.location, "Set-Cookie": r.cookies, "Cache-Control": "no-store" });
      res.end();
    }],
    ["GET", "/api/auth/oidc/pending", (req, res) => json(res, 200, sso.pending(req))],
    ["POST", "/api/auth/oidc/request", (req, res) => { limit("signup", req.ip, req); const r = sso.request(req); json(res, 202, r.body, r.cookie); }],
    ["POST", "/api/auth/oidc/claim", (req, res) => { const r = sso.claim(req, req.session); json(res, 200, r.body, r.cookie); }],
    ["DELETE", "/api/auth/oidc/link", (req, res) => json(res, 200, sso.unlinkSelf(req, req.session))],
    ["GET", "/api/admin/sso", (req, res) => { auth.requireAdmin(req, req.session); json(res, 200, sso.adminView(req)); }],
    ["PUT", "/api/admin/sso", async (req, res) => { auth.requireAdmin(req, req.session); auth.requireRecentReauth(req.session); json(res, 200, await sso.adminSave(req, req.session, req.body)); }],
    ["DELETE", /^\/api\/admin\/users\/(\d{1,12})\/sso$/, (req, res, m) => { auth.requireAdmin(req, req.session); auth.requireRecentReauth(req.session); json(res, 200, sso.adminUnlink(req, req.session, m[1])); }],
    ["POST", "/api/auth/setup", async (req, res) => {
      limit("setup", req.ip, req);
      const r = await auth.setup(req, req.body);
      json(res, 201, { ok: true, recoveryCodes: r.recoveryCodes }, r.cookie);
    }],
    ["POST", "/api/auth/login", async (req, res) => {
      const r = await auth.login(req, req.body);
      json(res, 200, r.recoveryCodes ? { ok: true, recoveryCodes: r.recoveryCodes } : { ok: true }, r.cookie);
    }],
    ["POST", "/api/auth/signup", async (req, res) => { limit("signup", req.ip, req); json(res, 202, await auth.signup(req, req.body)); }],
    ["POST", "/api/auth/owner-reset/start", (req, res) => { limit("ownerReset", req.ip, req); json(res, 200, auth.ownerResetStart(req, req.body)); }],
    ["POST", "/api/auth/owner-reset/finish", async (req, res) => {
      limit("ownerReset", req.ip, req);
      const r = await auth.ownerResetFinish(req, req.body);
      json(res, 200, { ok: true, username: r.username, recoveryCodes: r.recoveryCodes }, r.cookie);
    }],
    // ---- people: admins only (auth.js checks the role on every call)
    ["GET", "/api/admin/users", (req, res) => json(res, 200, auth.listUsers(req, req.session))],
    ["POST", "/api/admin/users", async (req, res) => json(res, 201, await auth.addUser(req, req.session, req.body))],
    ["PATCH", /^\/api\/admin\/users\/(\d{1,12})$/, (req, res, m) => { json(res, 200, auth.changeUser(req, req.session, m[1], req.body)); settings.forget(Number(m[1])); }],
    ["POST", /^\/api\/admin\/users\/(\d{1,12})\/password$/, async (req, res, m) => json(res, 200, await auth.setUserPassword(req, req.session, m[1], req.body))],
    ["DELETE", /^\/api\/admin\/users\/(\d{1,12})$/, (req, res, m) => { json(res, 200, auth.deleteUser(req, req.session, m[1])); settings.forget(Number(m[1])); }],
    ["PUT", "/api/admin/signup", (req, res) => json(res, 200, auth.setSignupOpen(req, req.session, req.body))],
    ["POST", "/api/auth/recover", async (req, res) => {
      const r = await auth.recover(req, req.body);
      json(res, 200, { ok: true, codesLeft: r.codesLeft }, r.cookie);
    }],
    ["POST", "/api/auth/logout", (req, res) => { auth.logout(req, req.session); json(res, 200, { ok: true }, auth.clearCookie(req.isHttps)); }],
    ["POST", "/api/auth/reauth", async (req, res) => json(res, 200, await auth.reauth(req, req.session, req.body))],
    ["POST", "/api/auth/password", async (req, res) => { const r = await auth.changePassword(req, req.session, req.body); json(res, 200, { ok: true }, r.cookie); }],
    ["POST", "/api/auth/recovery-codes", (req, res) => json(res, 200, auth.regenerateCodes(req, req.session))],
    ["GET", "/api/me", (req, res) => json(res, 200, { username: req.session.username, role: req.session.role, codesLeft: auth.codesLeft(req.session) })],
    ["GET", "/api/sessions", (req, res) => json(res, 200, { sessions: auth.listSessions(req.session) })],
    ["POST", "/api/sessions/revoke-others", (req, res) => json(res, 200, auth.revokeOthers(req, req.session))],
    ["DELETE", /^\/api\/sessions\/(\d{1,12})$/, (req, res, m) => {
      const id = Number(m[1]);
      auth.revokeSession(req, req.session, id);
      json(res, 200, { ok: true }, id === req.session.id ? auth.clearCookie(req.isHttps) : undefined);
    }],
    ["GET", "/api/security/events", (req, res) => {
      const limitN = intParam(req.query.get("limit"), 50, 1, 100);
      const page = intParam(req.query.get("page"), 0, 0, 10000);
      // admins see everyone's activity (with who), others only their own
      const admin = req.session.role === "admin";
      const rows = admin
        ? state.db.prepare("SELECT e.id, e.ts, e.event, e.ip, e.request_id, e.detail, e.user_id, u.username FROM security_events e LEFT JOIN users u ON u.id = e.user_id ORDER BY e.id DESC LIMIT ? OFFSET ?").all(limitN + 1, page * limitN)
        : state.db.prepare("SELECT id, ts, event, ip, request_id, detail, user_id, '' AS username FROM security_events WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?").all(req.session.userId, limitN + 1, page * limitN);
      json(res, 200, { events: rows.slice(0, limitN).map((r) => ({ id: r.id, ts: r.ts, event: r.event, ip: r.ip, requestId: r.request_id, detail: safeParse(r.detail), userId: r.user_id, username: r.username || "" })), page, hasMore: rows.length > limitN });
    }],
    ["GET", "/api/settings", (req, res) => json(res, 200, settings.publicView())],
    // Where the keys come from, for admins. Asks MyKeys first, so a key added there a moment ago is here.
    ["GET", "/api/settings/apis", async (req, res) => {
      auth.requireAdmin(req, req.session);
      limit("search", req.session.id, req);
      await myKeys.sync();
      json(res, 200, settings.apisView());
    }],
    // RapidAPI has one key for all its services, but a subscription for each: one title shows whether it works here.
    ["POST", "/api/settings/apis/rapidapi/check", async (req, res) => {
      auth.requireAdmin(req, req.session);
      limit("settings", req.session.id, req);
      const key = settings.get().saKey;
      if (!key) throw new HttpError(409, "There's no RapidAPI key yet.");
      await core.checkSaKey(key);
      json(res, 200, { ok: true });
    }],
    // The address the app is published at (e.g. a Cloudflare tunnel), and whether local opens go there.
    ["GET", "/api/settings/public-address", (req, res) => json(res, 200, publicAddress().read())],
    ["PUT", "/api/settings/public-address", (req, res) => {
      auth.requireAdmin(req, req.session);
      auth.requireRecentReauth(req.session);
      const b = req.body;
      if (!b || typeof b.url !== "string" || typeof b.redirect !== "boolean" || Object.keys(b).some((k) => k !== "url" && k !== "redirect")) throw new HttpError(400, "Send url (text) and redirect (true or false).");
      const url = cleanPublicAddress(b.url);
      if (url === null) throw new HttpError(400, "Enter an https address like https://app.example.com (no path).");
      const out = publicAddress().save(url, b.redirect);
      logger.security("settings_change", { ip: req.ip, requestId: req.id, userId: req.session.userId, detail: { settingKeys: ["public_address", "public_address_redirect"], redirect: out.redirect } });
      json(res, 200, out);
    }],
    ["POST", "/api/settings", async (req, res) => {
      limit("settings", req.session.id, req);
      // the API keys are app-wide: only admins (checked before any key is tried against its service)
      if (["tmdbKey", "omdbKey", "mdblistKey", "saKey", "clear"].some((k) => req.body && req.body[k] !== undefined && req.body[k] !== "")) { auth.requireAdmin(req, req.session); settings.refuseWhenManaged(); }
      // New keys are tried against their service first, so a wrong key is caught right away.
      if (typeof req.body.tmdbKey === "string" && req.body.tmdbKey.trim()) {
        const key = SCHEMA.tmdbKey(req.body.tmdbKey);
        await core.checkKey(key);
        req.body = { ...req.body, tmdbKey: key };
      }
      if (typeof req.body.omdbKey === "string" && req.body.omdbKey.trim()) {
        const key = SCHEMA.omdbKey(req.body.omdbKey);
        await core.checkOmdbKey(key);
        req.body = { ...req.body, omdbKey: key };
      }
      if (typeof req.body.mdblistKey === "string" && req.body.mdblistKey.trim()) {
        const key = SCHEMA.mdblistKey(req.body.mdblistKey);
        await core.checkMdblistKey(key);
        req.body = { ...req.body, mdblistKey: key };
      }
      if (typeof req.body.saKey === "string" && req.body.saKey.trim()) {
        const key = SCHEMA.saKey(req.body.saKey);
        await core.checkSaKey(key);
        req.body = { ...req.body, saKey: key };
      }
      json(res, 200, settings.update(req, req.session, req.body));
    }],
    ["POST", "/api/data/delete-all", (req, res) => {
      auth.requireRecentReauth(req.session);
      // your own preferences and lists; the app-wide keys and other people's lists stay
      settings.deleteMine(req.session.userId); recs.clearAll();
      if (req.session.role === "admin") { images.clear(); state.clearCaches(); }
      logger.security("delete_all", { ip: req.ip, requestId: req.id, userId: req.session.userId });
      json(res, 200, { ok: true });
    }],
    ["GET", "/api/vpns", (req, res) => json(res, 200, vpnCatalog())],
    ["GET", "/api/providers", async (req, res) => {
      limit("search", req.session.id, req);
      json(res, 200, await core.providers());
    }],
    ["GET", "/api/search", async (req, res) => {
      limit("search", req.session.id, req);
      const q = stripControl(req.query.get("q") || "").trim();
      if (!q || q.length > 100) throw new HttpError(400, "Search for 1 to 100 characters.");
      json(res, 200, await core.search(q));
    }],
    ["GET", /^\/api\/title\/([a-z]{2,5})\/([a-z0-9]{1,20})$/, async (req, res, m) => {
      if (!TYPE_RE.test(m[1]) || !ID_RE.test(m[2])) throw new HttpError(400, "Invalid title.");
      limit("title", req.session.id, req);
      json(res, 200, await core.report(m[1], m[2]));
    }],
    // Recommendations: one movie and one series per subscription, new picks every day.
    ["GET", "/api/home", async (req, res) => {
      limit("title", req.session.id, req);
      const day = new Date().toISOString().slice(0, 10);
      const r = await core.recommendations({ day, feedback: recs.feedback(), recent: recs.recent(day), salts: saltsFor(day, req.session.userId) });
      recs.markShown(day, r.services.flatMap((x) => [x.movie, x.tv]).filter(Boolean));
      json(res, 200, r);
    }],
    // "New picks" for one service: other titles for today, kept until tomorrow.
    ["POST", "/api/home/regenerate", async (req, res) => {
      limit("title", req.session.id, req);
      const service = stripControl(String((req.body && req.body.service) || "")).slice(0, 80);
      if (!service || !settings.get().myServices.includes(service)) throw new HttpError(400, "Pick one of your services.");
      const day = new Date().toISOString().slice(0, 10), salts = saltsFor(day, req.session.userId);
      const before = await core.recommendations({ day, feedback: recs.feedback(), recent: recs.recent(day), salts, only: service });
      const avoid = new Set(before.services.flatMap((x) => [x.movie, x.tv]).filter(Boolean).map((x) => `${x.type}:${x.id}`));
      salts[service] = (salts[service] || 0) + 1;
      const r = await core.recommendations({ day, feedback: recs.feedback(), recent: recs.recent(day), salts, only: service, skip: avoid });
      recs.markShown(day, r.services.flatMap((x) => [x.movie, x.tv]).filter(Boolean));
      json(res, 200, { service: r.services[0] || null });
    }],
    ["GET", "/api/returning", async (req, res) => {
      limit("title", req.session.id, req);
      // series you marked as seen stay away until a later episode or season comes
      const seen = recs.seasonsSeen();
      const items = (await core.returning({ feedback: recs.feedback() })).filter((x) => x.type !== "tv" || !seen.has(x.id) || x.date > seen.get(x.id));
      json(res, 200, { items });
    }],
    ["POST", "/api/returning/seen", (req, res) => { recs.markSeasonSeen(req.body); json(res, 200, { ok: true }); }],
    // "tell me when it streams" and where notifications go: each person's own
    ["GET", "/api/alerts", (req, res) => json(res, 200, { alerts: alerts.list(req.session.userId) })],
    ["POST", "/api/alerts", (req, res) => json(res, 200, { alerts: alerts.add(req.session.userId, req.body) })],
    ["DELETE", /^\/api\/alerts\/(tv|movie)\/(\d{1,10})\/(-1|\d{1,3})$/, (req, res, m) => { alerts.remove(req.session.userId, m[1], Number(m[2]), Number(m[3])); json(res, 200, { ok: true }); }],
    ["GET", "/api/notifications", (req, res) => json(res, 200, notify.read(req.session.userId))],
    // where notes go decides who reads them: the password again
    ["PUT", "/api/notifications", async (req, res) => {
      auth.requireRecentReauth(req.session);
      const out = await notify.save(req.session.userId, req.body);
      logger.security("settings_change", { ip: req.ip, requestId: req.id, userId: req.session.userId, detail: { what: "notifications" } });
      json(res, 200, out);
    }],
    ["POST", "/api/notifications/test", async (req, res) => {
      limit("notifyTest", req.session.id, req);
      const pt = notify.lang(req.session.userId) === "pt";
      const sent = await notify.send(req.session.userId, pt
        ? { title: "StreamScout", message: "As notificações funcionam. Vai recebê-las quando um título que segue começar a dar em streaming." }
        : { title: "StreamScout", message: "Notifications work. You'll get them when a title you follow starts streaming." }, true);
      json(res, 200, { sent });
    }],
    ["GET", "/api/library", (req, res) => json(res, 200, { watched: recs.feedback().filter((f) => f.kind === "watched"), watchlist: recs.watchlist() })],
    ["POST", "/api/watchlist", (req, res) => { recs.addToWatchlist(req.body); json(res, 200, { ok: true }); }],
    ["DELETE", /^\/api\/watchlist\/(tv|movie)\/(\d{1,10})$/, (req, res, m) => { recs.removeFromWatchlist(m[1], Number(m[2])); json(res, 200, { ok: true }); }],
    ["GET", "/api/cinema", async (req, res) => {
      limit("title", req.session.id, req);
      json(res, 200, await core.cinemaReleases());
    }],
    ["GET", "/api/feedback", (req, res) => json(res, 200, { feedback: recs.feedback() })],
    ["POST", "/api/feedback", (req, res) => { recs.setFeedback(req.body); json(res, 200, { ok: true }); }],
    ["DELETE", /^\/api\/feedback\/(tv|movie)\/(\d{1,10})$/, (req, res, m) => { recs.clearFeedback(m[1], Number(m[2])); json(res, 200, { ok: true }); }],
    ["GET", /^\/api\/extras\/([a-z]{2,5})\/([a-z0-9]{1,20})$/, async (req, res, m) => {
      if (!TYPE_RE.test(m[1]) || !ID_RE.test(m[2])) throw new HttpError(400, "Invalid title.");
      limit("extras", req.session.id, req);
      const name = stripControl(req.query.get("name") || "").slice(0, 200);
      json(res, 200, { ratings: await core.ratings(m[1], m[2], name) });
    }],
    ["GET", "/api/img", async (req, res) => {
      limit("img", req.session.id, req);
      const { type, buf } = await images.get(req.query.get("u"));
      res.writeHead(200, { "Content-Type": type, "Content-Length": buf.length, "Cache-Control": "private, max-age=86400", "Content-Disposition": "inline" });
      res.end(buf);
    }],
  ];

  function match(method, pathname) {
    let pathMatched = false;
    for (const [m, pattern, handler] of routes) {
      const hit = typeof pattern === "string" ? (pattern === pathname ? [pathname] : null) : pathname.match(pattern);
      if (!hit) continue;
      pathMatched = true;
      if (m === method) return { handler, params: hit };
    }
    return pathMatched ? { methodNotAllowed: true } : null;
  }

  async function handle(req, res) {
    // 1. requestId
    H.requestId(req, res);
    const info = H.clientInfo(req, config.trustProxy);
    req.ip = info.ip; req.isHttps = info.https;
    let url;
    try { url = new URL(req.url, "http://localhost"); } catch { url = new URL("/", "http://localhost"); }
    req.pathname = url.pathname; req.query = url.searchParams;
    // 2. securityHeaders
    H.securityHeaders(req, res);
    try {
      // opened through Umbrel's local link while a public address (tunnel) is set: go there
      const to = publicAddress()?.target(req) ?? null;
      if (to) { res.writeHead(302, { Location: to, "Cache-Control": "no-store" }); return res.end(); }
      if (req.pathname === "/health") {
        if (req.method !== "GET") throw new HttpError(405, "Method not allowed.");
        return json(res, state.degraded ? 503 : 200, { ok: !state.degraded });
      }
      if (!req.pathname.startsWith("/api/")) {
        const f = req.method === "GET" || req.method === "HEAD" ? staticFiles.get(req.pathname) : null;
        if (!f) throw new HttpError(404, "Not found.");
        res.writeHead(200, { "Content-Type": f.type, "Content-Length": f.buf.length, "Cache-Control": f.cache });
        return res.end(req.method === "HEAD" ? undefined : f.buf);
      }
      if (state.degraded) throw new HttpError(503, "Storage is unavailable. StreamScout is retrying; check the disk if this persists.", "degraded");
      // 3. csrfGuard
      if (!H.csrfOk(req)) {
        logger.security("csrf_refused", { ip: req.ip, requestId: req.id, detail: { method: req.method, path: req.pathname } });
        throw new HttpError(403, "Request refused: it did not come from this app's page.", "csrf");
      }
      // 4. requireSession (deny by default)
      req.session = auth.loadSession(req);
      const key = `${req.method} ${req.pathname}`;
      if (!PUBLIC_API.has(key) && !req.session) {
        logger.security("auth_refused", { ip: req.ip, requestId: req.id, detail: { method: req.method, path: req.pathname } });
        throw new HttpError(401, "Sign in first.", "auth");
      }
      // 5. bodyLimit
      req.body = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) ? await H.readJsonBody(req, BODY_LIMIT) : {};
      // 6. routes
      const r = match(req.method, req.pathname);
      if (!r) throw new HttpError(404, "Not found.");
      if (r.methodNotAllowed) throw new HttpError(405, "Method not allowed.");
      // personal data (preferences, lists) is read for the signed-in person only [A01-2]
      if (req.session) await runAs(req.session.userId, () => r.handler(req, res, r.params));
      else await r.handler(req, res, r.params);
    } catch (err) {
      // 7. errorHandler
      if (err && err.code === "reauth") err.expose = true;
      H.errorHandler(err, req, res, logger);
    }
  }

  const server = http.createServer((req, res) => { handle(req, res).catch((e) => H.errorHandler(e, req, res, logger)); });
  server.headersTimeout = 20_000;
  server.requestTimeout = 60_000;
  server.keepAliveTimeout = 5_000;
  return { server, handle, PUBLIC_API, routes };
}

function intParam(v, def, min, max) {
  if (v === null || v === undefined || v === "") return def;
  // 1–6 ASCII digits (plain character check, no regex on request input)
  if (v.length > 6 || ![...v].every((c) => c >= "0" && c <= "9")) throw new HttpError(400, "Invalid number.");
  const n = Number(v);
  if (n < min || n > max) throw new HttpError(400, `Number must be between ${min} and ${max}.`);
  return n;
}
function safeParse(s) { try { return JSON.parse(s); } catch { return {}; } }

module.exports = { createApp, PUBLIC_API, BODY_LIMIT };
