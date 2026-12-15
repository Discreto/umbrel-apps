/**
 * Reading an organisation's offers page or feed. The address is typed by a person, so it is untrusted [A01-4]:
 * http(s) only, no credentials, standard ports only, and every address the name resolves to must be public (no
 * loopback, private, link-local, CGNAT, Docker, multicast or cloud-metadata ranges). The check runs inside the
 * connection's own DNS lookup, so the address that is checked is the one connected to (no re-resolving in
 * between), and again for every redirect (at most 3). No cookies, no Referer, nothing about the person is sent:
 * the shop sees a plain request from the Umbrel. Only HTML, XML, RSS and Atom, at most 2 MB, 15 s. The content
 * is data, never instructions or markup to show [A05-3].
 */
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export interface Fetched { url: string; type: string; body: string }
export type OfferFetch = (url: string) => Promise<Fetched | null>;

const MAX_BYTES = 2_000_000;
const TIMEOUT = 15_000;
const TYPES = /^(text\/html|application\/xhtml\+xml|application\/(rss|atom)\+xml|application\/xml|text\/xml)/;

/** True for addresses that must never be fetched from an address a person typed. */
export function privateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || /^fe[89ab]/.test(v) || v.startsWith("ff") || v.startsWith("64:ff9b") || v.startsWith("2001:db8");
}

/** A URL that may be fetched (before DNS), or null. */
export function fetchableUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || !host.includes(".") && !net.isIP(host)) return null;
  if (net.isIP(host) && privateAddress(host)) return null;
  return u;
}

type Cb = (e: Error | null, a: string | dns.LookupAddress[], f?: number) => void;
/** dns.lookup that refuses private addresses: the socket connects only to what passed. */
export const safeLookup: net.LookupFunction = (hostname, options, cb) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    const done = cb as unknown as Cb;
    if (err) return done(err, "", 4);
    const list = addresses as unknown as dns.LookupAddress[];
    if (!list.length || list.some((a) => privateAddress(a.address))) return done(new Error("blocked address"), "", 4);
    if ((options as dns.LookupOptions).all) return done(null, list);
    done(null, list[0]!.address, list[0]!.family);
  });
};

function getOnce(u: URL): Promise<{ status: number; location?: string; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, {
      method: "GET", lookup: safeLookup, timeout: TIMEOUT,
      headers: { "user-agent": "Mozilla/5.0 (compatible; MyVouchers offers check)", accept: "application/rss+xml, application/atom+xml, text/html;q=0.9, application/xml;q=0.8", "accept-language": "en-GB,en;q=0.8,pt-PT;q=0.6,nl;q=0.5" },
    }, (res) => {
      const status = res.statusCode ?? 0;
      const type = String(res.headers["content-type"] ?? "").toLowerCase();
      if (status >= 300 && status < 400) { res.resume(); resolve({ status, location: String(res.headers.location ?? ""), type, body: "" }); return; }
      if (status !== 200 || !TYPES.test(type)) { res.resume(); resolve({ status, type, body: "" }); return; }
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BYTES) { req.destroy(); resolve({ status, type, body: Buffer.concat(chunks).toString("utf8") }); return; } chunks.push(c); });
      res.on("end", () => resolve({ status, type, body: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

export class FetchProblem extends Error {}

/** The page or feed, or a FetchProblem with a short reason a person can act on. */
export const fetchOffers: OfferFetch = async (raw) => {
  const start = fetchableUrl(raw);
  if (!start) throw new FetchProblem("This address can't be checked.");
  let u: URL = start;
  const started = Date.now();
  for (let hop = 0; hop <= 3 && Date.now() - started < 2 * TIMEOUT; hop++) {
    let r;
    try { r = await getOnce(u); } catch (e) { throw new FetchProblem((e as Error).message === "blocked address" ? "This address can't be checked." : "The page couldn't be reached."); }
    if (r.location !== undefined) {
      const next: URL | null = r.location ? fetchableUrl(new URL(r.location, u).href) : null;
      if (!next) throw new FetchProblem("The page sends you somewhere that can't be checked.");
      u = next; continue;
    }
    if (r.status !== 200) throw new FetchProblem(`The page answered with an error (${r.status}).`);
    if (!r.body) throw new FetchProblem("The page isn't a web page or feed.");
    return { url: u.href, type: r.type, body: r.body };
  }
  throw new FetchProblem("The page redirects too often.");
};
