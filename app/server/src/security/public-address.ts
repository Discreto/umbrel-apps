/**
 * Public address: the https address the app is published at (e.g. a Cloudflare tunnel). When it's set and
 * "open through it" is on, a page opened through any other address (Umbrel's local link) is sent there.
 * Only page opens are redirected, never API calls or /health; requests that already came through
 * Cloudflare are never redirected (no loops); "?local" in the address stays local (when the tunnel is
 * down). The target is the owner's own setting, never taken from the request (no open redirect).
 */
import type { MiddlewareHandler } from "hono";

export interface PublicAddress { url: string; redirect: boolean }

/** "https://host" from what the owner typed, "" to clear, null when it isn't a plain https address. */
export function cleanPublicAddress(raw: string): string | null {
  const s = raw.trim();
  if (!s) return "";
  if (s.length > 300) return null;
  let u: URL;
  try { u = new URL(s.includes("://") ? s : `https://${s}`); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".") || host.length > 253) return null;
  return `https://${host}`;
}

/** Where to send this request, or null to serve it here. `path` is the raw path with its query. */
export function redirectTarget(r: { method: string; path: string; header: (n: string) => string }, pa: PublicAddress): string | null {
  if (!pa.url || !pa.redirect) return null;
  if (r.method !== "GET" && r.method !== "HEAD") return null;
  const pathname = r.path.split("?")[0]!;
  if (pathname.startsWith("/api/") || pathname === "/api" || pathname === "/health") return null;
  const mode = r.header("sec-fetch-mode");
  if (mode ? mode !== "navigate" : !r.header("accept").includes("text/html")) return null;
  if (r.header("cf-ray") || r.header("cf-connecting-ip") || r.header("cdn-loop").toLowerCase().includes("cloudflare")) return null;
  if (new URLSearchParams(r.path.split("?")[1] ?? "").has("local")) return null;
  const t = new URL(pa.url);
  const host = r.header("host").split(":")[0]!.toLowerCase();
  const fwd = r.header("x-forwarded-host").split(",")[0]!.trim().split(":")[0]!.toLowerCase();
  if (host === t.hostname || fwd === t.hostname) return null;
  const path = r.path.startsWith("/") && !r.path.startsWith("//") ? r.path.slice(0, 2000) : "/";
  return t.origin + path;
}

export function publicAddressRedirect(read: () => PublicAddress): MiddlewareHandler {
  return async (c, next) => {
    let to: string | null = null;
    try {
      const u = new URL(c.req.url);
      to = redirectTarget({ method: c.req.method, path: u.pathname + u.search, header: (n) => c.req.header(n) ?? "" }, read());
    } catch { to = null; }
    if (!to) return next();
    c.header("Cache-Control", "no-store");
    return c.redirect(to, 302);
  };
}
