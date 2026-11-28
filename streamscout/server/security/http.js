"use strict";
// Request plumbing: request IDs, security headers, CSRF guard, body limits, errors [A01-5, A02-2, A06-3, A10-2].

const crypto = require("node:crypto");

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
    this.expose = true;
  }
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

function firstHeader(v) {
  return String(Array.isArray(v) ? v[0] : v || "").split(",")[0].trim();
}

// Client IP and scheme. Behind Umbrel's app_proxy (trustProxy) we use the hop the proxy added.
function clientInfo(req, trustProxy) {
  let ip = req.socket.remoteAddress || "";
  let https = Boolean(req.socket.encrypted);
  if (trustProxy) {
    const xff = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (xff.length) ip = xff[xff.length - 1];
    if (firstHeader(req.headers["x-forwarded-proto"]) === "https") https = true;
  }
  return { ip: ip.replace(/^::ffff:/, "").slice(0, 64), https };
}

function requestId(req, res) {
  req.id = crypto.randomBytes(8).toString("hex");
  res.setHeader("X-Request-Id", req.id);
}

function securityHeaders(req, res) {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  if (req.isHttps) res.setHeader("Strict-Transport-Security", "max-age=31536000");
}

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Returns true when the request may proceed. Anything missing or unclear is refused [A10-1].
function csrfOk(req) {
  if (!STATE_CHANGING.has(req.method)) return true;
  const sfs = firstHeader(req.headers["sec-fetch-site"]).toLowerCase();
  if (sfs === "same-origin") return true;
  if (sfs && sfs !== "none" && sfs !== "") return false; // same-site, cross-site
  const origin = firstHeader(req.headers.origin);
  if (!origin || origin === "null") return false;
  let originHost;
  try { originHost = new URL(origin).host.toLowerCase(); } catch { return false; }
  const hosts = [firstHeader(req.headers.host), firstHeader(req.headers["x-forwarded-host"])].filter(Boolean).map((h) => h.toLowerCase());
  return hosts.includes(originHost);
}

// Reads a JSON body with a size cap. Non-JSON bodies are refused with 415.
function readJsonBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] || 0);
    if (declared > limitBytes) { req.resume(); return reject(new HttpError(413, "Request too large.")); }
    const type = firstHeader(req.headers["content-type"]).split(";")[0].toLowerCase();
    const chunks = [];
    let size = 0, tooBig = false;
    req.on("data", (c) => {
      size += c.length;
      if (size > limitBytes) { tooBig = true; return; }
      chunks.push(c);
    });
    req.on("end", () => {
      if (tooBig) return reject(new HttpError(413, "Request too large."));
      if (size === 0) return resolve({});
      if (type !== "application/json") return reject(new HttpError(415, "Send JSON (Content-Type: application/json)."));
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return reject(new HttpError(400, "Expected a JSON object."));
        resolve(parsed);
      } catch { reject(new HttpError(400, "Invalid JSON.")); }
    });
    req.on("error", () => reject(new HttpError(400, "Could not read request.")));
  });
}

function sendJson(res, status, body, extraHeaders = {}) {
  if (res.headersSent) return;
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders });
  res.end(JSON.stringify(body));
}

// Generic message plus request ID to the client; details only in the log [A10-2].
function errorHandler(err, req, res, logger) {
  const status = err && err.expose && err.status ? err.status : 500;
  if (status >= 500 && !(err && err.userMessage)) logger.error("request failed", { requestId: req.id, method: req.method, path: req.pathname, error: err && err.message, stack: err && err.stack });
  // 5xx details stay in the log, except upstream messages written for the user (err.userMessage).
  const body = { error: status >= 500 && !(err && err.userMessage) ? "Something went wrong. Try again in a moment." : err.message, requestId: req.id };
  if (err && err.code) body.code = err.code;
  const headers = {};
  if (err && err.retryAfter) headers["Retry-After"] = String(err.retryAfter);
  sendJson(res, status, body, headers);
}

module.exports = { HttpError, CSP, clientInfo, requestId, securityHeaders, csrfOk, readJsonBody, sendJson, errorHandler, firstHeader };
