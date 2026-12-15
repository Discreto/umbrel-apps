/**
 * Public address: the https address the app is published at (e.g. a Cloudflare tunnel). When it's set and
 * "open through it" is on, a page opened through any other address (Umbrel's local link) is sent there.
 * Only page opens are redirected, never API calls or /health; requests that already came through
 * Cloudflare are never redirected (no loops); "?local" in the address stays local (when the tunnel is
 * down). The target is the owner's own setting, never taken from the request (no open redirect).
 */
import type { NextFunction, Request, Response } from "express";
import { deleteSetting, getSetting, setSetting, type DB } from "../db.js";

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

export function readPublicAddress(db: DB): PublicAddress {
  return { url: getSetting(db, "public_address")?.value ?? "", redirect: getSetting(db, "public_address_redirect")?.value === "1" };
}

export function savePublicAddress(db: DB, url: string, redirect: boolean): void {
  if (url) setSetting(db, "public_address", url); else deleteSetting(db, "public_address");
  setSetting(db, "public_address_redirect", url && redirect ? "1" : "0");
}

const header = (req: Request, name: string) => { const v = req.headers[name]; return Array.isArray(v) ? v.join(",") : v ?? ""; };

/** Where to send this request, or null to serve it here. */
export function redirectTarget(req: Request, pa: PublicAddress): string | null {
  if (!pa.url || !pa.redirect) return null;
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  if (req.path.startsWith("/api/") || req.path === "/api" || req.path === "/health") return null;
  const mode = header(req, "sec-fetch-mode"), accept = header(req, "accept");
  if (mode ? mode !== "navigate" : !accept.includes("text/html")) return null;
  if (header(req, "cf-ray") || header(req, "cf-connecting-ip") || header(req, "cdn-loop").toLowerCase().includes("cloudflare")) return null;
  if (Object.prototype.hasOwnProperty.call(req.query, "local")) return null;
  const target = new URL(pa.url);
  const host = header(req, "host").split(":")[0]!.toLowerCase();
  const fwd = header(req, "x-forwarded-host").split(",")[0]!.trim().split(":")[0]!.toLowerCase();
  if (host === target.hostname || fwd === target.hostname) return null;
  // same path, but only a safe one (it starts with a single "/"), so the redirect stays on the public host
  const path = req.originalUrl.startsWith("/") && !req.originalUrl.startsWith("//") ? req.originalUrl.slice(0, 2000) : "/";
  return target.origin + path;
}

export function publicAddressRedirect(getDb: () => DB) {
  return (req: Request, res: Response, next: NextFunction): void => {
    let to: string | null = null;
    try { to = redirectTarget(req, readPublicAddress(getDb())); } catch { to = null; }
    if (!to) return next();
    res.setHeader("Cache-Control", "no-store");
    res.redirect(302, to);
  };
}
