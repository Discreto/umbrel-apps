"use strict";
/**
 * Phone notifications (ntfy.sh or your own ntfy server, and/or a Home Assistant webhook), per person. The same
 * rules as MyParcels' and CV Matcher's notify.ts:
 * - both addresses are the person's choice, so they are checked like any outbound URL [A01-4]: http(s) only, no
 *   credentials, a fixed shape (ntfy: server only; Home Assistant: /api/webhook/<id>), and after DNS no
 *   unspecified, link-local (incl. cloud metadata) or multicast addresses. LAN addresses stay allowed on purpose
 *   (a self-hosted ntfy or Home Assistant on the Umbrel). Redirects are refused; calls time out after 15 s.
 * - the ntfy token and the webhook address (its id is a secret) are stored encrypted (AES-GCM, settings key).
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
async function checkWebhook(raw) {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch { throw new HttpError(400, "Paste the webhook address from Home Assistant, like http://umbrel.local:8123/api/webhook/…"); }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || u.search || u.hash || !/^\/api\/webhook\/[A-Za-z0-9_-]{8,128}$/.test(u.pathname))
    throw new HttpError(400, "That isn't a Home Assistant webhook address (…/api/webhook/<id>).");
  await checkHost(u, "Home Assistant");
  return u.toString();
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
    webhook: db.prepare("UPDATE notify_settings SET ha_webhook = ?, ha_hint = ? WHERE user_id = ?"),
  };
  const open = (v) => { if (!v) return null; try { return cipher.decrypt(v); } catch { return null; } };
  function read(userId) {
    const r = q.get.get(userId);
    return { ntfyServer: r ? r.ntfy_server : DEFAULT_NTFY, ntfyTopic: r ? r.ntfy_topic : "", ntfyTokenSet: Boolean(r && r.ntfy_token),
      haWebhookSet: Boolean(r && r.ha_webhook), haWebhookHint: (r && r.ha_hint) || null, lang: r && r.lang === "pt" ? "pt" : "en" };
  }
  async function save(userId, body) {
    const b = body && typeof body === "object" ? body : {};
    const allowed = new Set(["ntfyServer", "ntfyTopic", "ntfyToken", "haWebhook", "lang"]);
    for (const k of Object.keys(b)) if (!allowed.has(k)) throw new HttpError(400, "Unknown field.");
    const topic = String(b.ntfyTopic ?? "").trim();
    if (topic && !TOPIC_RE.test(topic)) throw new HttpError(400, "Topics use letters, digits, - and _ only (up to 64).");
    if (b.lang !== "en" && b.lang !== "pt") throw new HttpError(400, "Pick a language.");
    const server = await checkNtfyServer(String(b.ntfyServer ?? "").slice(0, 300) || DEFAULT_NTFY);
    let token, webhook;
    if (b.ntfyToken !== undefined && b.ntfyToken !== null) { token = String(b.ntfyToken).trim(); if (!TOKEN_RE.test(token)) throw new HttpError(400, "ntfy access tokens start with tk_."); }
    if (b.haWebhook !== undefined && b.haWebhook !== null) webhook = await checkWebhook(String(b.haWebhook).slice(0, 400));
    q.upsert.run(userId, server, topic, b.lang);
    if (b.ntfyToken === null) q.token.run(null, userId); else if (token) q.token.run(cipher.encrypt(token), userId);
    if (b.haWebhook === null) q.webhook.run(null, null, userId); else if (webhook) q.webhook.run(cipher.encrypt(webhook), new URL(webhook).host, userId);
    return read(userId);
  }
  /** Sends to every channel that is set up. Returns how many got it; throws only when `strict`. */
  async function send(userId, note, strict = false) {
    const r = q.get.get(userId);
    const webhook = open(r && r.ha_webhook);
    if (!r || (!r.ntfy_topic && !webhook)) { if (strict) throw new HttpError(409, "Set up ntfy or a Home Assistant webhook first."); return 0; }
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
    if (webhook) await go("Home Assistant", async () => {
      const url = await checkWebhook(webhook);
      return fetcher(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: String(note.title).slice(0, 200), message: String(note.message).slice(0, 2000) }), redirect: "error", signal: AbortSignal.timeout(15_000) });
    });
    if (sent) logger.security("notification_sent", { userId, detail: { channels: sent } });
    return sent;
  }
  return { read, save, send, lang: (userId) => read(userId).lang, useFetch: (f) => { fetcher = f; } };
}

module.exports = { makeNotify, checkNtfyServer, checkWebhook, blockedAddress, DEFAULT_NTFY };
