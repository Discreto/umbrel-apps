"use strict";
// SSRF-safe outbound HTTP [A01-4, A04-5, A06-3]:
// - only hosts on an allowlist, https on port 443 (plain http only for explicit test hosts);
// - the address is checked after DNS resolution and pinned for the connection;
// - private, loopback, link-local, metadata, CGNAT, multicast and Docker ranges are blocked;
// - every redirect is re-checked (max 3); timeout and size cap; TLS verification stays on.

const dns = require("node:dns");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");

const BLOCKED = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) BLOCKED.addSubnet(addr, prefix, "ipv4");
for (const [addr, prefix] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2001:db8::", 32], ["100::", 64],
]) BLOCKED.addSubnet(addr, prefix, "ipv6");

function isBlockedAddress(ip) {
  const family = net.isIP(ip);
  if (!family) return true;
  if (family === 6) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return BLOCKED.check(mapped[1], "ipv4");
    return BLOCKED.check(ip, "ipv6");
  }
  return BLOCKED.check(ip, "ipv4");
}

class FetchError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

/**
 * policy = {
 *   allowedHosts: Set<string>,            // exact hostnames
 *   httpHosts?: Set<string>,              // test only: hosts allowed over http on any port
 *   lookup?: (host) => Promise<string[]>, // test only: custom resolver
 *   allowAddress?: (ip) => boolean,       // test only: extra allowed addresses
 * }
 */
// Connection-level failures where no request bytes reached the server.
const CONNECT_ERRORS = new Set(["ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "EADDRNOTAVAIL", "EAFNOSUPPORT"]);

function makeSafeFetch(policy) {
  const resolveAll = policy.lookup || (async (host) => (await dns.promises.lookup(host, { all: true, verbatim: true })).map((a) => a.address));

  async function checkUrl(raw) {
    let u;
    try { u = new URL(raw); } catch { throw new FetchError("Invalid URL", "bad_url"); }
    const host = u.hostname.toLowerCase();
    const testHttp = policy.httpHosts && policy.httpHosts.has(host);
    if (u.username || u.password) throw new FetchError("Credentials in URL are not allowed", "bad_url");
    if (u.protocol === "https:") {
      if (u.port && u.port !== "443" && !testHttp) throw new FetchError("Only port 443 is allowed", "bad_port");
    } else if (!(u.protocol === "http:" && testHttp)) {
      throw new FetchError("Only https is allowed", "bad_scheme");
    }
    if (!policy.allowedHosts.has(host) && !testHttp) throw new FetchError(`Host not allowed: ${host}`, "host_not_allowed");
    if (net.isIP(host)) throw new FetchError("Literal IP addresses are not allowed", "ip_literal");
    let addrs;
    try { addrs = await resolveAll(host); } catch { throw new FetchError(`Could not resolve ${host}`, "dns"); }
    const ok = addrs.filter((a) => !isBlockedAddress(a) || (policy.allowAddress && policy.allowAddress(a)));
    if (!ok.length || ok.length !== addrs.length) throw new FetchError(`Address of ${host} is not allowed`, "blocked_address");
    // IPv4 first: many home networks have no working IPv6 route. Every address was checked above,
    // so falling back to the next one on a connection error stays inside the policy.
    const ordered = [...ok.filter((a) => net.isIP(a) === 4), ...ok.filter((a) => net.isIP(a) === 6)];
    return { u, addresses: ordered };
  }

  function once({ u, address }, { method, headers, body, timeoutMs, maxBytes }) {
    return new Promise((resolve, reject) => {
      const mod = u.protocol === "https:" ? https : http;
      const req = mod.request({
        protocol: u.protocol, hostname: u.hostname, port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search, method, headers, servername: u.hostname,
        // Pin the connection to the address we already checked (no second DNS lookup).
        // Answered on the next tick: a synchronous answer lets connect errors (e.g. EAFNOSUPPORT on a
        // host without IPv6) fire before the request's error handler exists, crashing the process.
        lookup: (_h, opts, cb) => process.nextTick(() => (opts && opts.all ? cb(null, [{ address, family: net.isIP(address) }]) : cb(null, address, net.isIP(address)))),
        autoSelectFamily: false, family: net.isIP(address), // we choose the address ourselves
        rejectUnauthorized: true,
        timeout: timeoutMs,
      }, (res) => {
        const chunks = [];
        let size = 0;
        res.on("data", (c) => {
          size += c.length;
          if (size > maxBytes) { req.destroy(new FetchError("Response too large", "too_large")); return; }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on("error", reject);
      });
      const timer = setTimeout(() => req.destroy(new FetchError("Timed out", "timeout")), timeoutMs);
      req.on("timeout", () => req.destroy(new FetchError("Timed out", "timeout")));
      req.on("error", (e) => {
        clearTimeout(timer);
        if (e instanceof FetchError) return reject(e);
        const err = new FetchError(e.message, "network");
        err.connectFailed = CONNECT_ERRORS.has(e.code); // nothing was sent: safe to try the next address
        reject(err);
      });
      req.on("close", () => clearTimeout(timer));
      if (body) req.write(body);
      req.end();
    });
  }

  return async function safeFetch(url, { method = "GET", headers = {}, body = null, timeoutMs = 20_000, maxBytes = 5 * 1024 * 1024, maxRedirects = 3 } = {}) {
    let current = url;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const target = await checkUrl(current);
      let res;
      for (let i = 0; i < target.addresses.length; i++) {
        try { res = await once({ u: target.u, address: target.addresses[i] }, { method, headers, body, timeoutMs, maxBytes }); break; }
        catch (e) { if (!e.connectFailed || i === target.addresses.length - 1) throw e; }
      }
      if (res.status >= 300 && res.status < 400 && res.headers.location) {
        current = new URL(res.headers.location, target.u).toString();
        if (method !== "GET") throw new FetchError("Redirect on non-GET request", "redirect");
        continue;
      }
      return res;
    }
    throw new FetchError("Too many redirects", "redirect");
  };
}

module.exports = { makeSafeFetch, isBlockedAddress, FetchError };
