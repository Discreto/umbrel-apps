"use strict";
// Public address: the https address the app is published at (e.g. a Cloudflare tunnel). When it's set and
// "open through it" is on, a page opened through any other address (Umbrel's local link) is sent there.
// Only page opens are redirected, never API calls or /health; requests that already came through
// Cloudflare are never redirected (no loops); "?local" in the address stays local (when the tunnel is
// down). The target is the owner's own setting, never taken from the request (no open redirect).

/** "https://host" from what the owner typed, "" to clear, null when it isn't a plain https address. */
function cleanPublicAddress(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (s.length > 300) return null;
  let u;
  try { u = new URL(s.includes("://") ? s : `https://${s}`); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".") || host.length > 253) return null;
  return `https://${host}`;
}

function makePublicAddress(db) {
  const get = db.prepare("SELECT value FROM settings WHERE key = ?");
  const put = db.prepare("INSERT INTO settings (key, value, encrypted) VALUES (?, ?, 0) ON CONFLICT(key) DO UPDATE SET value = excluded.value, encrypted = 0");
  const del = db.prepare("DELETE FROM settings WHERE key = ?");
  const read = () => ({ url: get.get("public_address")?.value ?? "", redirect: get.get("public_address_redirect")?.value === "1" });
  return {
    read,
    save(url, redirect) {
      if (url) put.run("public_address", url); else del.run("public_address");
      put.run("public_address_redirect", url && redirect ? "1" : "0");
      return read();
    },
    /** Where to send this request, or null to serve it here. req.pathname and req.query are set by the server. */
    target(req) {
      const pa = read();
      if (!pa.url || !pa.redirect) return null;
      if (req.method !== "GET" && req.method !== "HEAD") return null;
      if (req.pathname.startsWith("/api/") || req.pathname === "/health") return null;
      const h = (n) => { const v = req.headers[n]; return Array.isArray(v) ? v.join(",") : v || ""; };
      const mode = h("sec-fetch-mode");
      if (mode ? mode !== "navigate" : !h("accept").includes("text/html")) return null;
      if (h("cf-ray") || h("cf-connecting-ip") || h("cdn-loop").toLowerCase().includes("cloudflare")) return null;
      if (req.query.has("local")) return null;
      const t = new URL(pa.url);
      const host = h("host").split(":")[0].toLowerCase();
      const fwd = h("x-forwarded-host").split(",")[0].trim().split(":")[0].toLowerCase();
      if (host === t.hostname || fwd === t.hostname) return null;
      const path = req.url.startsWith("/") && !req.url.startsWith("//") ? req.url.slice(0, 2000) : "/";
      return t.origin + path;
    },
  };
}

module.exports = { cleanPublicAddress, makePublicAddress };
