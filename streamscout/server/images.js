"use strict";
// Image proxy for posters and service logos, so the page can keep img-src 'self'.
// Allowlisted hosts only, magic-byte type check, size cap, sha256 file names under /data/cache/img [A05-6, A01-4, A01-6].

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const HttpError = require("./security/http").HttpError;
const IMAGE_HOSTS = require("./core").IMAGE_HOSTS;

const MAX_BYTES = 2 * 1024 * 1024;
const CACHE_LIMIT = 200 * 1024 * 1024;

function sniff(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.toString("ascii", 0, 6))) return "image/gif";
  return null;
}

function makeImages({ dataDir, safeFetch, logger }) {
  const dir = path.join(dataDir, "cache", "img");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const resolvedDir = fs.realpathSync(dir);
  let pruning = false;

  function fileFor(url) {
    const p = path.resolve(resolvedDir, crypto.createHash("sha256").update(url).digest("hex"));
    if (path.dirname(p) !== resolvedDir) throw new HttpError(400, "Invalid image."); // stays inside /data/cache/img
    return p;
  }

  function prune() {
    if (pruning) return;
    pruning = true;
    setImmediate(() => {
      try {
        const files = fs.readdirSync(resolvedDir).map((f) => { const p = path.join(resolvedDir, f); const st = fs.statSync(p); return { p, size: st.size, t: st.mtimeMs }; });
        let total = files.reduce((a, f) => a + f.size, 0);
        files.sort((a, b) => a.t - b.t);
        while (total > CACHE_LIMIT && files.length) { const f = files.shift(); fs.rmSync(f.p, { force: true }); total -= f.size; }
      } catch (e) { logger.warn("image cache prune failed", { error: e.message }); }
      pruning = false;
    });
  }

  return {
    async get(rawUrl) {
      if (typeof rawUrl !== "string" || rawUrl.length > 1000) throw new HttpError(400, "Invalid image.");
      let u;
      try { u = new URL(rawUrl); } catch { throw new HttpError(400, "Invalid image."); }
      if (u.protocol !== "https:" || !IMAGE_HOSTS.includes(u.hostname) || u.port) throw new HttpError(400, "Image host not allowed.");
      const url = u.toString();
      const file = fileFor(url);
      try {
        const buf = fs.readFileSync(file);
        const type = sniff(buf);
        if (type) return { type, buf };
      } catch { /* not cached */ }
      let res;
      try { res = await safeFetch(url, { timeoutMs: 15_000, maxBytes: MAX_BYTES }); }
      catch (e) { throw new HttpError(502, "Image unavailable."); }
      if (res.status !== 200) throw new HttpError(404, "Image unavailable.");
      const type = sniff(res.body);
      if (!type) throw new HttpError(415, "Not a supported image.");
      fs.writeFileSync(file, res.body, { mode: 0o600 });
      prune();
      return { type, buf: res.body };
    },
    clear() { fs.rmSync(resolvedDir, { recursive: true, force: true }); fs.mkdirSync(resolvedDir, { recursive: true, mode: 0o700 }); },
  };
}

module.exports = { makeImages, sniff };
