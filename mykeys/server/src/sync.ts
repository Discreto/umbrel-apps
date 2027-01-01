/**
 * The apps' door: POST /v1/sync on its own port, which the package gives to no one but the Docker network (Umbrel's
 * proxy only knows the page's port), so a browser can't get here. An app is known by its box: only its own secret
 * opens it (mykeys/seal.ts). Everything else gets the same short refusal [U-10, A01-1, A10-1].
 */
import http from "node:http";
import { z } from "zod";
import type { DB } from "./db.js";
import { answerFor, homeOf } from "./keys.js";
import { APP_ID_RE, seal, secretFor, unseal } from "./mykeys/seal.js";
import { logError, logSecurityEvent } from "./security/log.js";
import { RateLimiter } from "./security/ratelimit.js";
import { appOf } from "./shared/services.js";

const MAX_BODY = 32 * 1024, SKEW = 5 * 60_000;
const outer = z.object({ app: z.string().regex(APP_ID_RE), nonce: z.string().regex(/^[0-9a-f]{32}$/), box: z.string().min(40).max(MAX_BODY) }).strict();
const question = z.object({ v: z.literal(1), at: z.number().int(), nonce: z.string(), offers: z.array(z.object({ service: z.string().max(40), key: z.string().max(1000) }).strict()).max(20) }).strict();

export function syncHandler(o: { db: DB; settingsKey: Buffer; clientKey: string; uiPort: number }): http.RequestListener {
  const refusals = new RateLimiter(30, 10 * 60_000), questions = new RateLimiter(120, 60_000), used = new Map<string, number>();

  return (req, res) => {
    const ip = req.socket.remoteAddress ?? "unknown";
    const send = (status: number, body: unknown) => {
      if (res.headersSent) return;
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", connection: "close" });
      res.end(JSON.stringify(body));
    };
    const refuse = (reason: string) => {
      // the first 30 in ten minutes are written down; after that only refused, so nobody can fill the log
      if (!refusals.take(ip)) logSecurityEvent(o.db, "sync_refused", { ip, requestId: "-" }, { reason });
      send(403, { error: "refused" });
    };
    // browsers always add one of these to a cross-origin POST; apps never do
    if (req.method !== "POST" || req.url !== "/v1/sync" || req.headers.origin || req.headers["sec-fetch-site"]) { req.resume(); send(404, { error: "not_found" }); return; }
    if (questions.take(ip)) { req.resume(); send(429, { error: "rate_limited" }); return; }
    const parts: Buffer[] = [];
    let size = 0;
    req.on("error", () => undefined);
    req.on("data", (b: Buffer) => { size += b.length; if (size <= MAX_BODY) parts.push(b); else { send(413, { error: "too_large" }); req.destroy(); } });
    req.on("end", () => {
      if (size > MAX_BODY) return;
      try {
        let raw: unknown;
        try { raw = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { send(400, { error: "bad_request" }); return; }
        const b = outer.safeParse(raw);
        if (!b.success) { send(400, { error: "bad_request" }); return; }
        const app = appOf(b.data.app), secret = secretFor(o.clientKey, b.data.app);
        if (!app) { refuse("unknown app"); return; }
        let opened: unknown;
        try { opened = unseal(secret, app.id, "question", b.data.nonce, b.data.box); } catch { refuse("not this app's box"); return; }
        const q = question.safeParse(opened), now = Date.now();
        if (!q.success || q.data.nonce !== b.data.nonce) { refuse("unknown question"); return; }
        // each question counts once, and only for a few minutes
        for (const [n, until] of used) if (until <= now) used.delete(n);
        if (Math.abs(now - q.data.at) > SKEW || used.has(b.data.nonce)) { refuse("old question"); return; }
        used.set(b.data.nonce, now + 2 * SKEW);
        const a = answerFor(o.db, o.settingsKey, app.id, q.data.offers), at = { ip, requestId: "-" };
        if (a.found.length) logSecurityEvent(o.db, "key_found", at, { app: app.id, services: a.found });
        if (a.changed) logSecurityEvent(o.db, "keys_given", at, { app: app.id, services: a.given });
        send(200, { box: seal(secret, app.id, "answer", b.data.nonce, { v: 1, keys: a.keys, taken: a.taken, port: o.uiPort, home: homeOf(o.db) }) });
      } catch (err) { logError("sync_failed", err); send(500, { error: "internal" }); }
    });
  };
}
