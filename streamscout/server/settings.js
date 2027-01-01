"use strict";
// Settings with a strict schema [A05-4]. The API keys are app-wide, for admins, encrypted at rest and
// write-only [A04-2]; everything else (home country, services, tastes…) is each person's own (user_settings),
// read for the signed-in person (people.js) [A01-2].

const HttpError = require("./security/http").HttpError;
const transaction = require("./db").transaction;
const hasControl = require("./text").hasControl;
const extractKey = require("./core").extractKey;
const GENRES = require("./core").GENRES;

const VPN = require("./vpns");
const { currentUser } = require("./people");
const PERSONAL_KEYS = new Set(require("./db").PERSONAL_KEYS);

// Kept for the 2.0 → 2.1 migration: 2.0 stored a "nordCountries" list.
const DEFAULT_NORD = VPN.NORD;

// Ticked by default for a new install.
const DEFAULT_SERVICES = Object.freeze(["Netflix", "Disney Plus", "HBO Max", "SkyShowtime", "RTP Play"]);

const SECRET_FIELDS = new Set(["tmdbKey", "omdbKey", "saKey", "mdblistKey"]);
/** What MyKeys calls each key. */
const SERVICES = Object.freeze({ tmdbKey: "tmdb", omdbKey: "omdb", saKey: "rapidapi", mdblistKey: "mdblist" });
const CC = /^[A-Z]{2}$/;

const SCHEMA = {
  tmdbKey: (v) => (typeof v === "string" && /^[A-Za-z0-9._-]{20,400}$/.test(extractKey(v)) ? extractKey(v) : bad("TMDB key: paste the API key or read access token exactly as shown on themoviedb.org.")),
  homeCountry: (v) => (typeof v === "string" && CC.test(v.toUpperCase()) ? v.toUpperCase() : bad("Home country must be a 2-letter country code.")),
  myServices: (v) => {
    if (!Array.isArray(v) || v.length > 100) return bad("Subscriptions: up to 100 services.");
    const out = v.map((s) => (typeof s === "string" ? s.trim() : "")).filter(Boolean);
    if (out.some((s) => s.length > 80 || hasControl(s) || /[<>]/.test(s))) return bad("Subscriptions: each name up to 80 plain characters.");
    return [...new Set(out)];
  },
  vpnProvider: (v) => (typeof v === "string" && VPN.IDS.has(v) ? v : bad("VPN: pick one from the list.")),
  customVpnCountries: (v) => {
    if (!Array.isArray(v) || v.length > 250) return bad("VPN countries: up to 250 codes.");
    const out = v.map((s) => (typeof s === "string" ? s.trim().toUpperCase() : ""));
    if (out.some((c) => !CC.test(c))) return bad("VPN countries must be 2-letter codes.");
    return [...new Set(out)];
  },
  includeSpecials: (v) => (typeof v === "boolean" ? v : bad("includeSpecials must be true or false.")),
  hideChannels: (v) => (typeof v === "boolean" ? v : bad("hideChannels must be true or false.")),
  omdbKey: (v) => (typeof v === "string" && /^[A-Za-z0-9]{6,40}$/.test(v.trim()) ? v.trim() : bad("OMDb key: paste the key from the e-mail OMDb sent you (letters and digits).")),
  mdblistKey: (v) => (typeof v === "string" && /^[A-Za-z0-9_-]{10,100}$/.test(v.trim()) ? v.trim() : bad("MDBList key: paste the API key from mdblist.com → Preferences (letters and digits).")),
  saKey: (v) => (typeof v === "string" && /^[A-Za-z0-9_-]{20,100}$/.test(v.trim()) ? v.trim() : bad("Streaming Availability key: paste your RapidAPI key exactly as shown.")),
  recGenres: (v) => genreList(v, "Genres you like"),
  recAvoid: (v) => genreList(v, "Genres to skip"),
  recMinRating: (v) => ([0, 5, 6, 7, 8].includes(v) ? v : bad("Minimum rating: 0, 5, 6, 7 or 8.")),
  recSince: (v) => (Number.isInteger(v) && (v === 0 || (v >= 1950 && v <= 2100)) ? v : bad("Released since: a year from 1950, or 0 for any year.")),
  recOnboarded: (v) => (typeof v === "boolean" ? v : bad("recOnboarded must be true or false.")),
};
const CLEARABLE = new Set(["tmdbKey", "omdbKey", "saKey", "mdblistKey"]);
function genreList(v, what) {
  if (!Array.isArray(v) || v.length > 20 || v.some((g) => typeof g !== "string" || !Object.hasOwn(GENRES, g))) return bad(`${what}: pick from the list.`);
  return [...new Set(v)];
}

function bad(msg) { throw new HttpError(400, msg); }

/** keys: the copies this app has from MyKeys ({ shared(service), forget(service), state() }), when it is set up (index.js). */
function makeSettings({ db, cipher, logger, defaults, keys = { shared: () => "", forget: () => {}, state: () => ({ managed: false, port: 0 }) } }) {
  const DEFAULTS = Object.freeze({
    tmdbKey: "", homeCountry: defaults.homeCountry, myServices: DEFAULT_SERVICES,
    vpnProvider: "nordvpn", customVpnCountries: [], includeSpecials: false, hideChannels: true,
    omdbKey: "", saKey: "", mdblistKey: "", recGenres: [], recAvoid: [], recMinRating: 0, recSince: 0, recOnboarded: false,
  });
  const q = {
    all: db.prepare("SELECT key, value, encrypted FROM settings"),
    mine: db.prepare("SELECT key, value, 0 AS encrypted FROM user_settings WHERE user_id = ?"),
    upsert: db.prepare("INSERT INTO settings (key, value, encrypted) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, encrypted = excluded.encrypted"),
    upsertMine: db.prepare("INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value"),
    del: db.prepare("DELETE FROM settings WHERE key = ?"),
    delMine: db.prepare("DELETE FROM user_settings WHERE user_id = ?"),
  };
  // one cached view per person (and one for "no one": app-wide keys with default preferences)
  const cache = new Map();

  function load() {
    const me = currentUser();
    const hit = cache.get(me ?? 0);
    if (hit) return hit;
    const s = { ...DEFAULTS };
    // app-wide rows give only the keys; preferences come from the person's own rows
    const rows = [...q.all.all().filter((r) => !PERSONAL_KEYS.has(r.key)), ...(me ? q.mine.all(me) : [])];
    migrateNord(s, rows);
    for (const row of rows) {
      if (!Object.hasOwn(SCHEMA, row.key)) continue;
      try {
        const raw = row.encrypted ? cipher.decrypt(row.value) : row.value;
        s[row.key] = SECRET_FIELDS.has(row.key) ? raw : JSON.parse(raw);
      } catch (e) {
        logger.error("could not read setting; using default", { setting: row.key, error: e.message });
      }
    }
    // a key from MyKeys comes before one saved here
    for (const [field, service] of Object.entries(SERVICES)) s[field] = keys.shared(service) || s[field];
    const out = Object.freeze(s);
    if (cache.size > 200) cache.clear();
    cache.set(me ?? 0, out);
    return out;
  }

  // 2.0 kept only "nordCountries". An edited list becomes the custom list (and stays selected);
  // the untouched default simply means NordVPN. Read-only: nothing is rewritten [U-11].
  function migrateNord(s, rows) {
    const old = rows.find((r) => r.key === "nordCountries" && !r.encrypted);
    if (!old || rows.some((r) => r.key === "vpnProvider" || r.key === "customVpnCountries")) return;
    try {
      const list = SCHEMA.customVpnCountries(JSON.parse(old.value));
      const same = list.length === DEFAULT_NORD.length && DEFAULT_NORD.every((c) => list.includes(c));
      if (!same) { s.vpnProvider = "custom"; s.customVpnCountries = list; }
    } catch (e) {
      logger.error("could not migrate the old NordVPN list; using NordVPN", { error: e.message });
    }
  }

  const ownKey = (field) => {
    const row = db.prepare("SELECT value, encrypted FROM settings WHERE key = ?").get(field);
    try { return row ? (row.encrypted ? cipher.decrypt(row.value) : row.value) : ""; } catch { return ""; }
  };
  /** While MyKeys looks after the keys, they can't be changed here. */
  function refuseWhenManaged() {
    if (keys.state().managed) throw new HttpError(409, "MyKeys looks after the keys now. Add or change them there.", "managed");
  }

  return {
    get: load,
    refuseWhenManaged,
    /** What MyKeys may ask of this app's own keys: read them to move them, and let go of them (mykeys/client.mjs). */
    ownKeys: () => Object.fromEntries(Object.entries(SERVICES).map(([field, service]) => [service, { read: () => ownKey(field), drop: () => q.del.run(field) }])),
    /** The keys changed outside this file (MyKeys): read them again. */
    keysChanged() { cache.clear(); },
    /** Settings → APIs, for admins: which keys there are, how they end and where they come from. Never the keys. */
    apisView() {
      const s = load();
      return { apis: Object.fromEntries(Object.entries(SERVICES).map(([field, service]) => [service, { keySet: Boolean(s[field]), keyHint: s[field] ? `…${s[field].slice(s[field].length >= 20 ? -4 : -2)}` : "", shared: Boolean(keys.shared(service)) }])), myKeys: keys.state() };
    },
    // What the browser may see: never the keys themselves.
    publicView() {
      const { tmdbKey, omdbKey, saKey, mdblistKey, ...rest } = load();
      return { ...rest, hasTmdbKey: Boolean(tmdbKey), hasOmdbKey: Boolean(omdbKey), hasSaKey: Boolean(saKey), hasMdblistKey: Boolean(mdblistKey), myKeys: keys.state() };
    },
    update(req, session, body) {
      const me = session.userId;
      const changes = [];
      const clears = [];
      for (const [k, v] of Object.entries(body)) {
        if (k === "clear") continue;
        if (!Object.hasOwn(SCHEMA, k)) bad(`Unknown setting: ${String(k).slice(0, 40)}`);
        if (SECRET_FIELDS.has(k) && v === "") continue; // empty = keep current key
        changes.push([k, SCHEMA[k](v)]);
      }
      if (body.clear !== undefined) {
        if (!Array.isArray(body.clear) || body.clear.some((k) => !CLEARABLE.has(k))) bad("clear can only list tmdbKey, omdbKey, saKey and mdblistKey.");
        clears.push(...body.clear);
      }
      // the API keys are the same for everyone (and cost the owner's quota): admins only [A01-1]
      const appWide = changes.some(([k]) => SECRET_FIELDS.has(k)) || clears.length > 0;
      if (appWide && session.role !== "admin") {
        logger.security("permission_denied", { ip: req.ip, requestId: req.id, userId: me, detail: { what: "api keys" } });
        throw new HttpError(403, "Only an admin can change the API keys.", "forbidden");
      }
      if (appWide) refuseWhenManaged();
      transaction(db, () => {
        for (const [k, v] of changes) {
          if (SECRET_FIELDS.has(k)) { keys.forget(SERVICES[k]); q.upsert.run(k, cipher.encrypt(v), 1); }
          else q.upsertMine.run(me, k, JSON.stringify(v));
        }
        for (const k of clears) { keys.forget(SERVICES[k]); q.del.run(k); }
      });
      if (appWide) cache.clear(); else { cache.delete(me); }
      logger.security("settings_change", { ip: req.ip, requestId: req.id, userId: session.userId, detail: { changed: changes.map(([k]) => k), cleared: clears } });
      return this.publicView();
    },
    /** Your own preferences back to the defaults (the app-wide keys stay). */
    deleteMine(userId) { q.delMine.run(userId); cache.delete(userId); },
    forget(userId) { cache.delete(userId); },
  };
}

module.exports = { makeSettings, DEFAULT_NORD, DEFAULT_SERVICES, SCHEMA };
