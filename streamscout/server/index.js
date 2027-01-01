"use strict";
// Entry point: validate config, open storage (with retries and a visible degraded state), start, shut down cleanly.

process.umask(0o077); // files we create are readable by this user only

const _config = require("./config");
const loadConfig = _config.loadConfig;
const ConfigError = _config.ConfigError;
const makeLogger = require("./security/log").makeLogger;
const openDatabase = require("./db").openDatabase;
const _crypto = require("./security/crypto");
const loadSecretKey = _crypto.loadSecretKey;
const makeCipher = _crypto.makeCipher;
const deriveKey = _crypto.deriveKey;
const { makeAuth, MAX_USERS, MAX_PENDING } = require("./security/auth");
const { makeSso } = require("./security/sso");
const makeSafeFetch = require("./security/safefetch").makeSafeFetch;
const makeSettings = require("./settings").makeSettings;
const makeUpstream = require("./upstream").makeUpstream;
const _core = require("./core");
const { makeNotify } = require("./notify");
const { makeAlerts } = require("./alerts");
const makeCore = _core.makeCore;
const API_HOSTS = _core.API_HOSTS;
const IMAGE_HOSTS = _core.IMAGE_HOSTS;
const makeImages = require("./images").makeImages;
const makeRecs = require("./recs").makeRecs;
const createApp = require("./app").createApp;

async function start(env = process.env, { silent = false } = {}) {
  const logger = makeLogger({ silent });
  let config;
  try {
    config = { ...loadConfig(env), trustProxy: env.TRUST_PROXY === "1" };
  } catch (e) {
    if (e instanceof ConfigError) { logger.error(e.message); if (require.main === module) process.exit(1); }
    throw e;
  }

  const state = { db: null, degraded: true, clearCaches: () => {} };
  const services = {};

  const policy = { allowedHosts: new Set([...API_HOSTS, ...IMAGE_HOSTS]) };
  let bases = {};
  if (config.testBases) {
    bases = config.testBases.bases || {};
    policy.httpHosts = new Set(config.testBases.httpHosts || []);
    policy.allowAddress = (ip) => ip === "127.0.0.1" || ip === "::1";
  }
  const safeFetch = makeSafeFetch(policy);
  // the MyKeys client is the same code as in the other apps, which are ES modules
  const [client, host] = await Promise.all([import("./mykeys/client.mjs"), import("./mykeys/host.mjs")]);
  host.useLogger(logger);

  function initStorage() {
    const db = openDatabase(config.dataDir);
    const masterKey = loadSecretKey(config);
    const cipher = makeCipher(masterKey);
    const keysKey = deriveKey(masterKey, "mykeys"); // "mykeys" is the key's purpose, not a secret
    logger.attachDb(db);
    const settings = makeSettings({ db, cipher, logger, defaults: { homeCountry: config.homeCountry },
      keys: { shared: (s) => client.sharedKey(db, keysKey, s), forget: (s) => client.forgetShared(db, s), state: () => client.myKeysState(db) } });
    if (services.myKeys) services.myKeys.stop();
    const myKeys = new client.MyKeysLink({ db, settingsKey: keysKey, own: settings.ownKeys(), config: client.myKeysConfig(env), onChange: () => settings.keysChanged() });
    myKeys.start();
    const upstream = makeUpstream({ safeFetch, logger });
    const core = makeCore({ fetchJson: upstream.fetchJson, getSettings: settings.get, bases });
    const images = makeImages({ dataDir: config.dataDir, safeFetch, logger });
    const auth = makeAuth({ db, logger, dataDir: config.dataDir });
    const sso = makeSso({ db, cipher, logger, auth, limits: { maxUsers: MAX_USERS, maxPending: MAX_PENDING } });
    const recs = makeRecs({ db });
    const notify = makeNotify({ db, cipher, logger });
    const alerts = makeAlerts({ db, core, notify, logger });
    if (services.alerts) services.alerts.stop();
    alerts.start();
    Object.assign(services, { db, settings, core, images, auth, sso, recs, notify, alerts, myKeys });
    state.db = db;
    state.clearCaches = () => upstream.clear();
    state.degraded = false;
  }

  // Lazy proxies so the HTTP server can start (and report "degraded") before storage is ready.
  const lazy = (name) => new Proxy({}, { get: (_t, prop) => { const s = services[name]; const v = s[prop]; return typeof v === "function" ? v.bind(s) : v; } });
  const app = createApp({ config, logger, auth: lazy("auth"), sso: lazy("sso"), settings: lazy("settings"), core: lazy("core"), images: lazy("images"), recs: lazy("recs"), notify: lazy("notify"), alerts: lazy("alerts"), myKeys: lazy("myKeys"), state });

  let attempt = 0;
  const tryInit = () => {
    try {
      initStorage();
      logger.security("startup", { detail: { port: config.port } });
    } catch (e) {
      attempt++;
      const wait = Math.min(60, 2 ** Math.min(attempt, 6));
      logger.error("storage unavailable; retrying", { attempt, retryInSeconds: wait, error: e.message });
      if (attempt === 1) logger.security("degraded", { detail: { reason: e.code || "storage" } });
      state.retryTimer = setTimeout(tryInit, wait * 1000);
      state.retryTimer.unref?.();
    }
  };
  tryInit();

  await new Promise((resolve) => app.server.listen(config.port, config.host, resolve));
  logger.info("StreamScout listening", { port: app.server.address().port });

  let stopping = false;
  async function stop(signal = "stop") {
    if (stopping) return;
    stopping = true;
    clearTimeout(state.retryTimer);
    if (services.alerts) services.alerts.stop();
    if (services.myKeys) services.myKeys.stop();
    await new Promise((resolve) => { app.server.close(() => resolve()); app.server.closeAllConnections?.(); });
    if (state.db) {
      try { logger.security("shutdown", { detail: { signal } }); } catch { /* ignore */ }
      try { state.db.close(); } catch { /* already closed */ }
    }
  }
  return { server: app.server, stop, config, state, services };
}

if (require.main === module) {
  start().then(({ stop }) => {
    for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => stop(sig).then(() => process.exit(0)));
  }).catch(() => process.exit(1));
}

module.exports = { start };
