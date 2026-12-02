import crypto from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import type { DB } from "../db.js";
import { logError, logSecurityEvent } from "./log.js";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    public publicMessage: string,
  ) {
    super(publicMessage);
  }
}

export const notFound = () => new HttpError(404, "not_found", "Not found.");
export const badRequest = (msg = "The request was not valid.") => new HttpError(400, "bad_request", msg);

export function requestId(req: Request, res: Response, next: NextFunction): void {
  const id = crypto.randomBytes(8).toString("hex");
  res.locals.requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader("Content-Security-Policy", CSP);
  res.removeHeader("X-Powered-By"); // Express adds it by default; it reveals the framework [A02-1]
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (req.secure) res.setHeader("Strict-Transport-Security", "max-age=31536000");
  if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
  next();
}

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * CSRF [A01-5, A10-1]: same-origin fetch metadata passes; otherwise Origin must
 * match Host or X-Forwarded-Host. Anything missing or unclear is refused.
 */
export function csrfGuard(db: () => DB | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!UNSAFE_METHODS.has(req.method)) return next();
    const site = req.get("sec-fetch-site");
    if (site === "same-origin") return next();
    let ok = false;
    if (!site || site === "none") {
      const origin = req.get("origin");
      if (origin && origin !== "null") {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const hosts = [req.get("host"), req.get("x-forwarded-host")]
            .filter((h): h is string => !!h)
            .flatMap((h) => h.split(","))
            .map((h) => h.trim().toLowerCase());
          ok = hosts.includes(originHost);
        } catch {
          ok = false;
        }
      }
    }
    if (ok) return next();
    logSecurityEvent(db(), "csrf_refused", ctx(req, res), { method: req.method, route: req.path.slice(0, 100) });
    res.status(403).json({ error: "csrf", message: "This request was blocked because it did not come from this app.", requestId: res.locals.requestId });
  };
}

const smallJson = express.json({ limit: "64kb", strict: true });
const photoParser = express.raw({ type: ["image/jpeg", "image/png", "image/webp", "application/octet-stream"], limit: "40mb" });
const chunkParser = express.raw({ type: ["application/octet-stream"], limit: "33mb" });
const thumbParser = express.raw({ type: ["image/jpeg", "image/webp", "application/octet-stream"], limit: "1mb" });

/** POST /api/photos (a photo) or POST /api/photos/<id>/thumb, checked by splitting the path (no regex on request input). */
export function uploadKind(p: string): "photo" | "thumb" | "chunk" | null {
  const parts = p.split("/");
  if (parts.length === 4 && parts[0] === "" && parts[1] === "api" && parts[2] === "videos" && (parts[3] ?? "").length > 0) return "chunk";
  if (parts.length === 3 && parts[0] === "" && parts[1] === "api" && parts[2] === "photos") return "photo";
  if (parts.length === 5 && parts[0] === "" && parts[1] === "api" && parts[2] === "photos" && (parts[3] ?? "").length > 0 && parts[4] === "thumb") return "thumb";
  if (parts.length === 5 && parts[0] === "" && parts[1] === "api" && parts[2] === "photos" && (parts[3] ?? "").length > 0 && parts[4] === "edited") return "photo";
  return null;
}

/** 40 MB for a photo, 33 MB for a piece of a video, 1 MB for a thumbnail, 64 KB for everything else (small JSON) [A06-3]. */
export function bodyLimit(req: Request, res: Response, next: NextFunction): void {
  const kind = req.method === "POST" || req.method === "PUT" ? uploadKind(req.path) : null;
  if (kind === "chunk" && req.method === "PUT") return chunkParser(req, res, next);
  if (kind === "photo" && req.method === "POST") return photoParser(req, res, next);
  if (kind === "thumb" && req.method === "POST") return thumbParser(req, res, next);
  return smallJson(req, res, next);
}

export function ctx(req: Request, res: Response) {
  return { ip: req.ip ?? "unknown", requestId: String(res.locals.requestId ?? "-"), userId: (res.locals.userId as string | undefined) ?? null };
}

/** Generic message + request id to the client; details to the log only [A10-2]. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = res.locals.requestId;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.publicMessage, requestId });
    return;
  }
  const e = err as { type?: string; status?: number };
  if (e?.type === "entity.too.large") {
    res.status(413).json({ error: "too_large", message: "The upload is too large.", requestId });
    return;
  }
  if (e?.type === "entity.parse.failed" || e?.type === "encoding.unsupported" || e?.type === "charset.unsupported") {
    res.status(400).json({ error: "bad_request", message: "The request body could not be read.", requestId });
    return;
  }
  if (e?.type === "request.aborted") {
    res.status(400).end();
    return;
  }
  logError("unhandled_error", err, { requestId, method: req.method, route: req.path.slice(0, 100) });
  if (res.headersSent) return;
  res.status(500).json({ error: "internal", message: "Something went wrong. Quote this reference if you report it.", requestId });
}
