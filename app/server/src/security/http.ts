/** HTTP-level protections shared by the API and the static web app. */
import type { Context, MiddlewareHandler } from "hono";
import { log } from "./log";

/** The browser's IP: the last X-Forwarded-For entry (added by Umbrel's proxy, can't be spoofed by the client), else the socket address. */
export function clientIp(c: Context): string {
  const xff = c.req.header("x-forwarded-for");
  if (xff) { const parts = xff.split(",").map((s) => s.trim()).filter(Boolean); if (parts.length) return parts[parts.length - 1].slice(0, 64); }
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  return env?.incoming?.socket?.remoteAddress || "unknown";
}
export const isHttps = (c: Context) => c.req.header("x-forwarded-proto") === "https" || new URL(c.req.url).protocol === "https:";

export const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'",
  "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'",
].join("; ");

/** Security headers on every response (A02-2). HSTS only when the request came in over HTTPS. */
export const securityHeaders = (): MiddlewareHandler => async (c, next) => {
  await next();
  const h = c.res.headers;
  if (!h.has("Content-Security-Policy")) h.set("Content-Security-Policy", CSP);
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "same-origin");
  h.set("X-Frame-Options", "SAMEORIGIN");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  if (isHttps(c)) h.set("Strict-Transport-Security", "max-age=15552000");
  h.delete("X-Powered-By");
};

/**
 * CSRF (A01-5) on top of SameSite=Strict cookies: a state-changing request must come from this
 * app's own pages. Modern browsers send Sec-Fetch-Site; older ones are checked by Origin against
 * the host the browser used. Requests with neither are refused (fail closed, A10-1).
 */
export const csrfGuard = (): MiddlewareHandler => async (c, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
  const site = c.req.header("sec-fetch-site");
  let ok = false;
  if (site) ok = site === "same-origin";
  else {
    const origin = c.req.header("origin");
    const host = c.req.header("x-forwarded-host") || c.req.header("host");
    try { ok = !!origin && !!host && new URL(origin).host === host; } catch { ok = false; }
  }
  if (!ok) {
    log("warn", "csrf_blocked", { ip: clientIp(c), path: c.req.path, method: c.req.method, requestId: c.get("requestId" as never) });
    return c.json({ detail: "This request was blocked because it didn't come from the app itself." }, 403);
  }
  return next();
};
