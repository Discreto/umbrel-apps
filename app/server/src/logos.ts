/**
 * Merchant logos. The Umbrel downloads each merchant's own website icon once (straight from the
 * merchant's site, no third-party logo service) and keeps it in DATA_DIR/logos.
 *
 * SSRF protection (CLAUDE.md A01-4): the domain comes from user input, so
 * - only public host names (no IP literals, no localhost, no single-label names), ports 80/443, http(s) only
 * - every DNS answer is checked against loopback, private, link-local, CGNAT, multicast, reserved,
 *   documentation, IPv6 ULA/link-local and cloud-metadata ranges, and the connection is pinned to
 *   the checked address (no DNS-rebinding gap)
 * - redirects are followed by hand (at most 3) and each hop is checked again
 * - 6 s timeout, size caps, and only PNG / JPEG / ICO accepted, checked by magic bytes (no SVG)
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { resolve, sep } from "node:path";

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const)
  blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 128], ["::1", 128], ["64:ff9b::", 96], ["100::", 64], ["2001::", 32], ["2001:db8::", 32], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8]] as const)
  blocked.addSubnet(net, bits, "ipv6");
// Umbrel's Docker network, when known (it's a private range anyway)
if (process.env.NETWORK_IP && isIP(process.env.NETWORK_IP) === 4) blocked.addSubnet(process.env.NETWORK_IP, 16, "ipv4");

/** True only for addresses on the public internet. */
export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v === 6) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]);
    return !blocked.check(ip, "ipv6");
  }
  return false;
}

/** A host name we're willing to contact: letters/digits/hyphens, at least one dot, no IP literal, not local. */
export function isPublicHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h || h.length > 253 || isIP(h) || isIP(h.replace(/^\[|\]$/g, ""))) return false;
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)) return false;
  return !/(^|\.)(localhost|local|internal|lan|home|arpa|test|invalid|example|onion)$/.test(h);
}

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;
/** DNS lookup that refuses any non-public answer; used as the socket's lookup, so the checked address is the one connected to. */
function safeLookup(hostname: string, options: { all?: boolean }, cb: LookupCb) {
  dnsLookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err, "");
    if (!addrs.length || addrs.some((a) => !isPublicAddress(a.address))) return cb(Object.assign(new Error(`Blocked address for ${hostname}`), { code: "EBLOCKED" }), "");
    return options?.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
  });
}

export type Fetched = { bytes: Uint8Array; type: string; url: string };
/** GET with all the checks above. Returns null on any failure. */
export async function safeGet(url: string, limit = 400_000, hops = 3, deadline = Date.now() + 6000): Promise<Fetched | null> {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (!["https:", "http:"].includes(u.protocol) || !isPublicHostname(u.hostname) || (u.port && !["80", "443"].includes(u.port)) || u.username || u.password) return null;
  const mod = u.protocol === "https:" ? https : http;
  const res = await new Promise<{ status: number; location?: string; type: string; bytes: Uint8Array } | null>((done) => {
    const req = mod.get(u, { lookup: safeLookup as never, timeout: Math.max(500, deadline - Date.now()), headers: { "User-Agent": "Mozilla/5.0 (My Finances on Umbrel)", Accept: "text/html,image/*;q=0.9" } }, (r) => {
      const chunks: Buffer[] = []; let size = 0;
      r.on("data", (d: Buffer) => { size += d.length; if (size > limit) { r.destroy(); done(null); } else chunks.push(d); });
      r.on("end", () => done({ status: r.statusCode || 0, location: r.headers.location, type: String(r.headers["content-type"] || "").split(";")[0].trim().toLowerCase(), bytes: new Uint8Array(Buffer.concat(chunks)) }));
      r.on("error", () => done(null));
    });
    req.on("timeout", () => { req.destroy(); done(null); });
    req.on("error", () => done(null));
  });
  if (!res) return null;
  if (res.status >= 300 && res.status < 400 && res.location) {
    if (hops <= 0 || Date.now() > deadline) return null;
    try { return await safeGet(new URL(res.location, u).toString(), limit, hops - 1, deadline); } catch { return null; }
  }
  return res.status >= 200 && res.status < 300 ? { bytes: res.bytes, type: res.type, url: u.toString() } : null;
}

/** Image type from the first bytes; SVG and everything else is refused. */
export function imageType(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00) return "image/x-icon";
  return null;
}
const EXT: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/x-icon": ".ico" };

function iconLinks(html: string, base: string): string[] {
  const found: [number, string][] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (tag.match(/\brel=["']?([^"'>]+)/i)?.[1] || "").toLowerCase();
    const href = tag.match(/\bhref=["']?([^"' >]+)/i)?.[1];
    if (!href || !rel.includes("icon") || /\.svg(\?|$)/i.test(href)) continue;
    let size = Number(tag.match(/\bsizes=["']?(\d+)/i)?.[1] || 0);
    if (rel.includes("apple-touch")) size = Math.max(size, 180);
    try { found.push([size, new URL(href, base).toString()]); } catch { /* bad href */ }
  }
  return found.sort((a, b) => b[0] - a[0]).map(([, u]) => u).slice(0, 4);
}

export function makeLogoFetcher(dataDir: string, get: typeof safeGet = safeGet) {
  const dir = resolve(dataDir, "logos");
  return async (domain: string) => {
    if (!isPublicHostname(domain)) return null;
    mkdirSync(dir, { recursive: true });
    const base = resolve(dir, domain);
    if (!base.startsWith(dir + sep)) return null; // path traversal guard (A01-6)
    if (existsSync(base + ".none")) return null;
    for (const [type, ext] of Object.entries(EXT)) if (existsSync(base + ext)) return { bytes: new Uint8Array(readFileSync(base + ext)), type };
    const page = await get(`https://${domain}/`, 300_000);
    const candidates = [...(page && page.type === "text/html" ? iconLinks(new TextDecoder().decode(page.bytes), page.url) : []), `https://${domain}/apple-touch-icon.png`, `https://${domain}/favicon.ico`];
    for (const url of candidates) {
      const r = await get(url);
      if (!r || r.bytes.length < 100) continue;
      const type = imageType(r.bytes);
      if (!type) continue;
      writeFileSync(base + EXT[type], r.bytes, { mode: 0o600 });
      return { bytes: r.bytes, type };
    }
    writeFileSync(base + ".none", "", { mode: 0o600 });
    return null;
  };
}
