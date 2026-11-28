"use strict";
// JSON client for the fixed upstream APIs, built on the SSRF-safe fetch, with a small bounded cache.

const HttpError = require("./security/http").HttpError;

// A 502 whose message is safe and useful to show (no internals).
function upstreamError(message) {
  const e = new HttpError(502, message);
  e.userMessage = true;
  return e;
}

function makeUpstream({ safeFetch, logger, maxEntries = 500 }) {
  const cache = new Map();

  function remember(key, data, ttl) {
    if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
    cache.set(key, { exp: Date.now() + ttl, data });
  }

  async function fetchJson(url, { method = "GET", headers = {}, body = null } = {}, label, ttl) {
    const key = method + " " + url + " " + (headers.authorization || "") + " " + (body || "");
    const hit = cache.get(key);
    if (hit && hit.exp > Date.now()) return hit.data;
    let res;
    try {
      res = await safeFetch(url, { method, headers: { ...headers, "user-agent": "StreamScout/2 (+self-hosted)" }, body, timeoutMs: 20_000, maxBytes: 5 * 1024 * 1024 });
    } catch (e) {
      logger.warn("upstream request failed", { upstream: label, code: e.code, error: e.message });
      throw upstreamError(e.code === "timeout" ? `${label}: no answer after 20 seconds.` : `${label}: could not connect.`);
    }
    if (res.status === 401 || res.status === 403) throw upstreamError(`${label} rejected the key. Check it in Settings.`);
    if (res.status === 429) throw upstreamError(`${label}: rate limit reached. Try again later.`);
    if (res.status === 404) return null;
    if (res.status >= 400) throw upstreamError(`${label}: error ${res.status}.`);
    let data;
    try { data = JSON.parse(res.body.toString("utf8")); } catch { throw upstreamError(`${label}: unexpected response.`); }
    remember(key, data, ttl);
    return data;
  }

  return { fetchJson, clear: () => cache.clear() };
}

module.exports = { makeUpstream };
