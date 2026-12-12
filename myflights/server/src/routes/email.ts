/**
 * Flights from forwarded e-mails: the Worker's webhook (no session; its own signature, see flights/inbound.ts for
 * the threat note) and each person's settings: the addresses they forward from, and what recent e-mails added.
 */
import express, { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import { ctx, HttpError, notFound } from "../security/http.js";
import { logError, logSecurityEvent } from "../security/log.js";
import { rateLimit } from "../security/ratelimit.js";
import { parseBody } from "../validation.js";
import { MAX_EMAIL_BYTES, MAX_SENDERS, normaliseAddress, processEmail, receive, verifySignature, type InboundDeps } from "../flights/inbound.js";

/**
 * POST /api/inbound/email. Mounted in app.ts before the CSRF check and the session (a mail server has neither),
 * with its own body limit. 404 while INBOUND_EMAIL_SECRET isn't set. Answers 202 once the e-mail is accepted;
 * the flights are read afterwards (the local AI can take minutes).
 */
export function inboundWebhook(getDb: () => DB, deps: InboundDeps) {
  const raw = express.raw({ type: () => true, limit: MAX_EMAIL_BYTES });
  const limit = rateLimit("email-inbound", 30, 60 * 60_000);
  return [limit, raw, async (req: Request, res: Response) => {
    if (!deps.hmacKey) throw notFound();
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const db = getDb();
    let env: { envelopeFrom: string; envelopeTo: string };
    try {
      env = verifySignature(deps.hmacKey, { ts: req.get("x-myflights-timestamp"), sig: req.get("x-myflights-signature"), from: req.get("x-myflights-envelope-from"), to: req.get("x-myflights-envelope-to") }, body);
    } catch (e) {
      logSecurityEvent(db, "auth_refused", ctx(req, res), { route: req.path, reason: "bad_signature" });
      throw e;
    }
    if (!body.length) throw new HttpError(400, "bad_email", "The e-mail is empty.");
    const { received, mail } = await receive(db, body, env.envelopeFrom, { ip: req.ip ?? "unknown", requestId: String(res.locals.requestId) });
    res.status(202).json({ ok: true, duplicate: received.duplicate });
    if (!received.duplicate) void processEmail(db, deps, received, mail).catch((e) => logError("email_import_failed", e));
  }];
}

export function emailSettingsRouter(getDb: () => DB, opts: { enabled: boolean; address: string | null; ai: boolean }): Router {
  const r = Router();
  const me = (res: Response) => res.locals.userId as string;
  const status = (db: DB, userId: string) => ({
    enabled: opts.enabled, address: opts.address, ai: opts.ai,
    senders: (db.prepare("SELECT address FROM email_senders WHERE user_id = ? ORDER BY created_at").all(userId) as { address: string }[]).map((s) => s.address),
    imports: (db.prepare("SELECT id, received_at, subject, status, flights, via FROM email_imports WHERE user_id = ? ORDER BY received_at DESC, rowid DESC LIMIT 20").all(userId) as { id: string; received_at: number; subject: string; status: string; flights: string; via: string }[])
      .map((i) => ({ id: i.id, receivedAt: i.received_at, subject: i.subject, status: i.status, via: i.via, flights: JSON.parse(i.flights) as { id: string; number: string; date: string; from: string; to: string }[] })),
  });

  r.get("/email-import", (_req, res) => { res.json(status(getDb(), me(res))); });

  r.post("/email-import/senders", rateLimit("email-senders", 30, 60 * 60_000), (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ address: z.string().trim().min(3).max(254) }).strict(), req.body);
    const address = normaliseAddress(b.address);
    if (!address) throw new HttpError(400, "bad_request", "Enter an e-mail address like name@example.com.");
    const owner = db.prepare("SELECT user_id FROM email_senders WHERE address = ?").get(address) as { user_id: string } | undefined;
    if (owner?.user_id === me(res)) { res.json(status(db, me(res))); return; }
    if (owner) throw new HttpError(409, "sender_taken", "Someone else in MyFlights already uses this address.");
    if ((db.prepare("SELECT COUNT(*) AS n FROM email_senders WHERE user_id = ?").get(me(res)) as { n: number }).n >= MAX_SENDERS) throw new HttpError(409, "too_many", `You can list up to ${MAX_SENDERS} addresses.`);
    db.prepare("INSERT INTO email_senders (address, user_id, created_at) VALUES (?, ?, ?)").run(address, me(res), Date.now());
    logSecurityEvent(db, "email_sender_added", ctx(req, res));
    res.status(201).json(status(db, me(res)));
  });

  r.delete("/email-import/senders", (req, res) => {
    const db = getDb();
    const b = parseBody(z.object({ address: z.string().trim().min(3).max(254) }).strict(), req.body);
    const address = normaliseAddress(b.address);
    // only your own: someone else's address is "not found" [A01-2]
    const gone = address ? db.prepare("DELETE FROM email_senders WHERE address = ? AND user_id = ?").run(address, me(res)).changes : 0;
    if (!gone) throw notFound();
    logSecurityEvent(db, "email_sender_removed", ctx(req, res));
    res.json(status(db, me(res)));
  });

  return r;
}
