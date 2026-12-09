"use strict";
/**
 * Phone notifications through ntfy (ntfy.sh or your own ntfy server), per person. The same rules as MyParcels'
 * and CV Matcher's notify.ts:
 * - the ntfy server is the person's choice, so it is checked like any outbound URL [A01-4]: http(s) only, no
 *   credentials, server only (no path), and after DNS no unspecified, link-local (incl. cloud metadata) or
 *   multicast addresses. LAN addresses stay allowed on purpose (a self-hosted ntfy on the Umbrel). Redirects are
 *   refused; calls time out after 15 s.
 * - the ntfy token is stored encrypted (AES-GCM, settings key).
 */
const dns = require("node:dns/promises");
const net = require("node:net");
const { HttpError } = require("./security/http");

const TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TOKEN_RE = /^tk_[A-Za-z0-9]{10,100}$/;
const DEFAULT_NTFY = "https://ntfy.sh";

function blockedAddress(ip) {
  if (net.isIPv4(ip)) { const [a = 0, b = 0] = ip.split(".").map(Number); return a === 0 || (a === 169 && b === 254) || a >= 224; }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return blockedAddress(v.slice(7));
  return v === "::" || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
}
async function checkHost(u, what) {
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host.length > 253) throw new HttpError(400, `The ${what} address has no host name.`);
  let addresses;
  try { addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address); }
  catch { throw new HttpError(400, `Can't find "${host}". Check the ${what} address.`); }
  if (!addresses.length || addresses.some(blockedAddress)) throw new HttpError(400, `That address can't be used for ${what}.`);
}
async function checkNtfyServer(raw) {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch { throw new HttpError(400, "Enter the ntfy server, for example https://ntfy.sh."); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new HttpError(400, "The ntfy server must start with http:// or https://.");
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) throw new HttpError(400, "Enter only the ntfy server address, without a path or topic.");
  await checkHost(u, "ntfy");
  return `${u.protocol}//${u.host}`;
}
const header = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
const defaultFetch = async (url, init) => { const r = await fetch(url, init); await r.body?.cancel(); return { status: r.status }; };

function makeNotify({ db, cipher, logger }) {
  let fetcher = defaultFetch;
  const q = {
    get: db.prepare("SELECT * FROM notify_settings WHERE user_id = ?"),
    upsert: db.prepare(`INSERT INTO notify_settings (user_id, ntfy_server, ntfy_topic, lang) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET ntfy_server = excluded.ntfy_server, ntfy_topic = excluded.ntfy_topic, lang = excluded.lang`),
    token: db.prepare("UPDATE notify_settings SET ntfy_token = ? WHERE user_id = ?"),
  };
  const open = (v) => { if (!v) return null; try { return cipher.decrypt(v); } catch { return null; } };
  function read(userId) {
    const r = q.get.get(userId);
    return { ntfyServer: r ? r.ntfy_server : DEFAULT_NTFY, ntfyTopic: r ? r.ntfy_topic : "", ntfyTokenSet: Boolean(r && r.ntfy_token),
      lang: r && r.lang === "pt" ? "pt" : "en" };
  }
  async function save(userId, body) {
    const b = body && typeof body === "object" ? body : {};
    const allowed = new Set(["ntfyServer", "ntfyTopic", "ntfyToken", "lang"]);
    for (const k of Object.keys(b)) if (!allowed.has(k)) throw new HttpError(400, "Unknown field.");
    const topic = String(b.ntfyTopic ?? "").trim();
    if (topic && !TOPIC_RE.test(topic)) throw new HttpError(400, "Topics use letters, digits, - and _ only (up to 64).");
    if (b.lang !== "en" && b.lang !== "pt") throw new HttpError(400, "Pick a language.");
    const server = await checkNtfyServer(String(b.ntfyServer ?? "").slice(0, 300) || DEFAULT_NTFY);
    let token;
    if (b.ntfyToken !== undefined && b.ntfyToken !== null) { token = String(b.ntfyToken).trim(); if (!TOKEN_RE.test(token)) throw new HttpError(400, "ntfy access tokens start with tk_."); }
    q.upsert.run(userId, server, topic, b.lang);
    if (b.ntfyToken === null) q.token.run(null, userId); else if (token) q.token.run(cipher.encrypt(token), userId);
    return read(userId);
  }
  /** Sends one note through ntfy. Returns 1 when sent, 0 when ntfy isn't set up or failed; throws only when `strict`. */
  async function send(userId, note, strict = false) {
    const r = q.get.get(userId);
    if (!r || !r.ntfy_topic) { if (strict) throw new HttpError(409, "Choose an ntfy topic first."); return 0; }
    let sent = 0;
    const go = async (what, run) => {
      try {
        const res = await run();
        if (res.status >= 400) throw new HttpError(502, `${what} answered with an error (${res.status}).`);
        sent++;
      } catch (e) {
        logger.security("notification_failed", { userId, detail: { channel: what } });
        if (strict) throw e instanceof HttpError ? e : new HttpError(503, `${what} can't be reached.`);
      }
    };
    if (r.ntfy_topic) await go("ntfy", async () => {
      const base = await checkNtfyServer(r.ntfy_server);
      const token = open(r.ntfy_token);
      const headers = { Title: header(String(note.title).slice(0, 200)), Priority: "3", Tags: "tv", "Content-Type": "text/plain; charset=utf-8" };
      if (token) headers.Authorization = `Bearer ${token}`;
      return fetcher(`${base}/${encodeURIComponent(r.ntfy_topic)}`, { method: "POST", headers, body: String(note.message).slice(0, 2000), redirect: "error", signal: AbortSignal.timeout(15_000) });
    });
    if (sent) logger.security("notification_sent", { userId, detail: { channels: sent } });
    return sent;
  }
  return { read, save, send, lang: (userId) => read(userId).lang, useFetch: (f) => { fetcher = f; } };
}

module.exports = { makeNotify, checkNtfyServer, blockedAddress, DEFAULT_NTFY };
