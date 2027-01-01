/**
 * Flights from forwarded e-mails. A Cloudflare Email Worker (email-worker/ in this folder) receives mail sent to
 * the import address and POSTs the raw message here, signed. This file checks the signature, works out whose
 * e-mail it is, then reads the flights in it and adds them for that person.
 *
 * Threat note (December 2026):
 * - Entry point: POST /api/inbound/email, without a session (a mail server can't sign in) and without the CSRF
 *   check (no browser is involved; a browser can't make the signature). It is the only way in.
 * - Who may call: whoever holds INBOUND_EMAIL_SECRET (the Worker). Signature = HMAC-SHA256 over a version, the
 *   Unix time, the envelope sender, the envelope recipient and the SHA-256 of the body; checked in constant time,
 *   only within 5 minutes of its time, and each signature only once (replay) [A08-2]. Missing or bad: 401.
 *   Without a secret configured the route answers 404 (the feature is off).
 * - Whose e-mail: each person lists their own addresses in Settings. An e-mail counts only when an address
 *   listed there is the one Cloudflare's mail server verified: the envelope sender with SPF pass, or the From
 *   address with DMARC (or aligned DKIM) pass, read from the first, topmost authentication results header,
 *   which Cloudflare adds on receipt (lower ones can be written by the sender). Anything else: 403 and the
 *   Worker rejects the e-mail. A listed address belongs to one person only.
 * - What's in it is untrusted data [A05, L-01, L-02]: the MIME parser has part, depth and header limits, the
 *   body is 10 MB at most, at most 3 PDFs are read (pdfjs, no scripts). Flight numbers and dates come from the
 *   rules in extract.ts, or, when those aren't sure, from the local AI (ai.ts) whose answer is only read as
 *   number + date pairs. Each pair must then be known to AeroDataBox on that date and one of its airports must
 *   be named in the e-mail, or it isn't added. At most 6 flights per e-mail, 30 e-mails an hour, and an e-mail
 *   seen before (same Message-ID or body) is not read again.
 * - Kept: the subject, when it arrived, the result and the flights added (the person's own import history in
 *   Settings, last 50). Not kept: the e-mail itself. Logs carry ids and outcomes, never addresses or text [A09-2].
 */
import crypto from "node:crypto";
import PostalMime, { type Email, type Header } from "postal-mime";
import type { DB } from "../db.js";
import { tx } from "../db.js";
import { newId } from "../security/crypto.js";
import { HttpError } from "../security/http.js";
import { logError, logSecurityEvent } from "../security/log.js";
import { countCall, readKey, readSettings } from "../settings.js";
import { aiFlights, defaultAiFetch, EARLIEST_DATE, type BookingGuess, type Pair, type AiConfig, type AiFetch } from "./ai.js";
import { localToUtc, validZone } from "../trips/bookings.js";
import { placeInTrips } from "../trips/group.js";
import { addEmailCost, costDate, type Cost } from "../expenses/email.js";
import { formatMoney } from "../expenses/store.js";
import { lookupAirport, lookupFlight, zoneOffset, type FlightFetch, type FlightInfo } from "./aerodatabox.js";
import { findDates, findFlightsScored, pdfText, SURE_SCORE } from "./extract.js";
import { sendNote, type NotifyFetch } from "./notify.js";
import { columns, saveColumns } from "./store.js";
import { saveSource, sweepSources } from "./sources.js";
import { unzip } from "./zip.js";

export const INBOUND_PATH = "/api/inbound/email";
/** postal-mime limits for an untrusted e-mail (and an e-mail attached to it). */
export const PARSE_LIMITS = { attachmentEncoding: "arraybuffer", rfc822Attachments: true, maxNestingDepth: 20, maxPartCount: 300, maxHeadersSize: 256 * 1024, maxRfc822NestingDepth: 3 } as const;
export const MAX_EMAIL_BYTES = 10 * 1024 * 1024;
export const MAX_SENDERS = 5;
const MAX_FLIGHTS_PER_EMAIL = 6;
const SKEW_MS = 5 * 60_000;
/** Cloudflare's mail servers name themselves so in the results they add. */
export const TRUSTED_AUTHSERV = new Set(["mx.cloudflare.net"]);

// ---------------------------------------------------------------- signature

export function signatureBase(ts: string, envelopeFrom: string, envelopeTo: string, body: Buffer | Uint8Array): string {
  return `v1:${ts}:${envelopeFrom}:${envelopeTo}:${crypto.createHash("sha256").update(body).digest("hex")}`;
}
export const sign = (hmacKey: Buffer, base: string) => crypto.createHmac("sha256", hmacKey).update(base).digest("hex");

const seenSignatures = new Map<string, number>();
/** for tests */
export const forgetSignatures = () => seenSignatures.clear();

/** Checks the Worker's signature; throws 401 when it is missing, wrong, too old or used before. */
export function verifySignature(hmacKey: Buffer, h: { ts?: string; sig?: string; from?: string; to?: string }, body: Buffer, now = Date.now()): { envelopeFrom: string; envelopeTo: string } {
  const bad = () => new HttpError(401, "bad_signature", "Not signed.");
  const ts = h.ts ?? "", sig = h.sig ?? "", from = h.from ?? "", to = h.to ?? "";
  if (!/^\d{9,11}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig) || from.length > 320 || to.length > 320 || /[\r\n:]/.test(from + to)) throw bad();
  if (Math.abs(now - Number(ts) * 1000) > SKEW_MS) throw bad();
  const want = Buffer.from(sign(hmacKey, signatureBase(ts, from, to, body)), "hex");
  if (!crypto.timingSafeEqual(want, Buffer.from(sig, "hex"))) throw bad();
  for (const [k, at] of seenSignatures) if (now - at > 2 * SKEW_MS) seenSignatures.delete(k);
  if (seenSignatures.has(sig)) throw bad();
  seenSignatures.set(sig, now);
  return { envelopeFrom: from, envelopeTo: to };
}

// ---------------------------------------------------------------- who sent it

/** An address as it is listed and compared: lower case, without a +tag (Gmail forwards as name+caf_…@gmail.com). */
export function normaliseAddress(raw: string): string | null {
  const a = raw.trim().replace(/^<|>$/g, "").toLowerCase();
  const m = /^([a-z0-9._%'-]+)(?:\+[^@]*)?@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/.exec(a);
  return m && a.length <= 254 ? `${m[1]}@${m[2]}` : null;
}
const domainOf = (a: string) => a.slice(a.lastIndexOf("@") + 1);

export interface Verdict { by: string; spf: { result: string; mailfrom: string } | null; dmarc: { result: string; from: string } | null; dkim: { result: string; d: string; i: string }[] }

/** The verdicts in the topmost (Arc-)Authentication-Results header, if Cloudflare wrote it. Lower ones are ignored:
 *  anyone can put such a header in the e-mail they send. */
export function cloudflareVerdict(headers: Header[]): Verdict | null {
  const top = headers.find((h) => h.key === "authentication-results" || h.key === "arc-authentication-results");
  if (!top) return null;
  const parts = top.value.replace(/\([^)]*\)/g, " ").split(";").map((p) => p.trim()).filter(Boolean);
  if (top.key === "arc-authentication-results" && /^i=\d+$/.test(parts[0] ?? "")) parts.shift();
  const by = (parts.shift() ?? "").split(/\s+/)[0]!.toLowerCase();
  if (!TRUSTED_AUTHSERV.has(by)) return { by, spf: null, dmarc: null, dkim: [] };
  const v: Verdict = { by, spf: null, dmarc: null, dkim: [] };
  for (const p of parts) {
    const m = /^(spf|dkim|dmarc)\s*=\s*([a-z]+)\b(.*)$/i.exec(p);
    if (!m) continue;
    const props = Object.fromEntries([...m[3]!.matchAll(/([a-z]+\.[a-z-]+)\s*=\s*("?)([^\s";]+)\2/gi)].map((x) => [x[1]!.toLowerCase(), x[3]!.toLowerCase()]));
    const result = m[2]!.toLowerCase(), kind = m[1]!.toLowerCase();
    if (kind === "spf" && !v.spf) v.spf = { result, mailfrom: props["smtp.mailfrom"] ?? "" };
    if (kind === "dmarc" && !v.dmarc) v.dmarc = { result, from: props["header.from"] ?? "" };
    if (kind === "dkim") v.dkim.push({ result, d: props["header.d"] ?? "", i: (props["header.i"] ?? "").replace(/^@/, "") });
  }
  return v;
}

/** The addresses this e-mail is proven to come from: the envelope sender (SPF pass) and the From address
 *  (DMARC pass, or a DKIM pass by its own domain). */
export function provenSenders(v: Verdict | null, envelopeFrom: string, headerFrom: string | null): string[] {
  if (!v || !TRUSTED_AUTHSERV.has(v.by)) return [];
  const out = new Set<string>();
  const env = normaliseAddress(envelopeFrom);
  if (env && v.spf?.result === "pass" && normaliseAddress(v.spf.mailfrom || envelopeFrom) === env) out.add(env);
  const from = headerFrom ? normaliseAddress(headerFrom) : null;
  if (from) {
    const dom = domainOf(from);
    if (v.dmarc?.result === "pass" && (!v.dmarc.from || v.dmarc.from === dom)) out.add(from);
    if (v.dkim.some((k) => k.result === "pass" && (k.d === dom || normaliseAddress(k.i) === from))) out.add(from);
  }
  return [...out];
}

// ---------------------------------------------------------------- the e-mail's text

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
/** Plain text from HTML (never rendered or run): tags become line breaks or spaces, entities decoded. */
export function htmlText(html: string): string {
  return html.slice(0, 2_000_000)
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d|\/table)\b[^>]*>/gi, "\n")
    .replace(/<\/t[dh]\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
      if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " "; }
      return ENTITIES[e.toLowerCase()] ?? all;
    })
    .replace(/[ \t ]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** An .ics calendar file as text: lines unfolded, escapes undone, and DTSTART/DTEND dates written as YYYY-MM-DD
 *  (with the time) so the date rules read them. */
export function icsText(ics: string): string {
  return ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)
    .filter((l) => /^(SUMMARY|DESCRIPTION|LOCATION|DTSTART|DTEND)\b/i.test(l))
    .map((l) => {
      const dt = /^(DTSTART|DTEND)[^:]*:(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/i.exec(l);
      if (dt) return `${dt[1]!.toUpperCase() === "DTSTART" ? "Departs" : "Arrives"} ${dt[2]}-${dt[3]}-${dt[4]}${dt[5] ? ` ${dt[5]}:${dt[6]}` : ""}`;
      return l.replace(/^[A-Z-]+[^:]*:/i, "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
    })
    .join("\n");
}

/** Every text value of an Apple Wallet pass.json (flight, airports, date…), one per line. */
export function passText(json: string): string {
  const out: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 6 || out.length > 400) return;
    if (typeof v === "string" || typeof v === "number") { const s = String(v).trim(); if (s && s.length < 300) out.push(s); }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (!/^(barcodes?|webServiceURL|authenticationToken|serialNumber|passTypeIdentifier|teamIdentifier)$/.test(k)) walk(x, depth + 1); }
  };
  try { walk(JSON.parse(json), 0); } catch { return ""; }
  // ISO times ("2025-06-14T10:05+01:00") read as a date and a time
  return out.join("\n").replace(/\b(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})[^\s]*/g, "$1 $2");
}

const MAX_ATTACHMENTS = 6;
const lower = (s: string | null | undefined) => (s ?? "").toLowerCase();

/**
 * The text of an e-mail and of the attachments that can hold a booking: PDFs (booking, boarding pass), calendar
 * files (.ics), Apple Wallet passes (.pkpass), Word files (.docx), HTML and text files, and e-mails attached to
 * the e-mail (one level deep). Pictures can't be read. At most 6 attachments, 5 MB each.
 */
export async function emailText(mail: Email, depth = 0): Promise<string> {
  const parts = [mail.subject ?? "", mail.text?.trim() ? mail.text : htmlText(mail.html ?? "")];
  let read = 0;
  for (const a of mail.attachments) {
    if (read >= MAX_ATTACHMENTS) break;
    // an ArrayBuffer, or for some text parts a Uint8Array
    const content: unknown = a.content;
    const buf = content instanceof ArrayBuffer ? Buffer.from(content) : content instanceof Uint8Array ? Buffer.from(content.buffer, content.byteOffset, content.byteLength) : null;
    if (!buf || buf.length > 5 * 1024 * 1024) continue;
    const type = lower(a.mimeType), name = lower(a.filename);
    let text = "";
    try {
      if (buf.subarray(0, 1024).includes("%PDF-")) text = await pdfText(buf.subarray(buf.indexOf("%PDF-")));
      else if (type === "text/calendar" || name.endsWith(".ics")) text = icsText(buf.toString("utf8"));
      else if (type === "application/vnd.apple.pkpass" || name.endsWith(".pkpass")) text = passText(unzip(buf, (n) => n === "pass.json").get("pass.json")?.toString("utf8") ?? "");
      else if (name.endsWith(".docx") || type.includes("wordprocessingml")) text = htmlText(unzip(buf, (n) => n === "word/document.xml").get("word/document.xml")?.toString("utf8").replace(/<\/w:p>/g, "</p>") ?? "");
      else if (type === "text/html" || name.endsWith(".htm") || name.endsWith(".html")) text = htmlText(buf.toString("utf8"));
      else if (type === "text/plain" || name.endsWith(".txt")) text = buf.toString("utf8");
      else if ((type === "message/rfc822" || name.endsWith(".eml")) && depth === 0) {
        const inner = await PostalMime.parse(buf, PARSE_LIMITS);
        // its own Date line, so a date without a year counts from when it was sent (sentDate)
        text = `${inner.date && /^\d{4}-\d{2}-\d{2}/.test(inner.date) ? `Date: ${inner.date.slice(0, 10)}\n` : ""}${await emailText(inner, 1)}`;
      }
    } catch { text = ""; /* a damaged attachment: the rest of the e-mail still counts */ }
    if (text.trim()) { parts.push(text.slice(0, 100_000)); read++; }
  }
  // quoted lines of a forward ("> ") read like the rest
  return parts.join("\n").replace(/^[ \t]*(>[ \t]?)+/gm, "").slice(0, 200_000);
}

/** A booking reference (6 letters/digits) next to the usual words, if there is exactly one. */
export function bookingRef(text: string): string {
  const refs = new Set<string>();
  for (const m of text.matchAll(/\b(?:booking|reservation|reserva|pnr|confirmation|localizador|c[oó]digo de reserva|buchungscode|boekingscode)\b/gi)) {
    // the first code of 6 capitals and digits (with a letter) on the same line, close after the word
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40).split("\n")[0]!;
    const code = /(?:^|[^A-Za-z0-9])([A-Z0-9]{6})(?![A-Za-z0-9])/.exec(after)?.[1];
    if (code && /[A-Z]/.test(code)) refs.add(code);
  }
  return refs.size === 1 ? [...refs][0]! : "";
}

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Whether the e-mail names this airport, by its code or its city. */
export function namesPlace(text: string, place: { iata: string; city: string }): boolean {
  if (/^[A-Z]{3}$/.test(place.iata)) {
    const letter = (c: string | undefined) => !!c && /[A-Za-z]/.test(c);
    for (let i = text.indexOf(place.iata); i !== -1; i = text.indexOf(place.iata, i + 1)) if (!letter(text[i - 1]) && !letter(text[i + 3])) return true;
  }
  return place.city.length >= 3 && fold(text).includes(fold(place.city));
}
/** Whether the e-mail names one of the flight's airports, so a guessed pair can't add a stranger's flight. */
export const namesAirport = (text: string, leg: FlightInfo) => namesPlace(text, leg.dep.airport) || namesPlace(text, leg.arr.airport);

/**
 * When the booking e-mail was first sent: the earliest date on a "Date:" / "Sent:" line of a forwarded message
 * (Gmail, Outlook, Apple Mail; English, Portuguese, Dutch, German, French, Spanish), else the e-mail's own Date
 * header, else null. A date with only day and month ("Sat 14 Jun") is read as the next one after this, since a
 * confirmation comes before the flight, so an old booking forwarded today keeps its own year.
 */
export function sentDate(text: string, headerDate: string | undefined): Date | null {
  let best: string | null = null;
  for (const m of text.matchAll(/^[ \t*>]*(?:date|sent|data|enviad[oa]|datum|verzonden|gesendet|envoy[ée]|fecha)[ \t*]*:[ \t]*(.{6,80})$/gim)) {
    const line = m[1]!.replace(/\bat\b|\bàs\b|\bum\b|\bom\b/gi, " ");
    // only dates with a year count here: one without would be guessed from today again
    const d = findDates(line).find((h) => /\b(19|20)\d{2}\b/.test(line))?.value;
    if (d && (!best || d < best)) best = d;
  }
  if (best) return new Date(`${best}T12:00:00Z`);
  const h = headerDate ? Date.parse(headerDate) : NaN;
  return Number.isFinite(h) ? new Date(h) : null;
}

// ---------------------------------------------------------------- the import

export interface InboundDeps {
  settingsKey: Buffer;
  /** the HMAC key shared with the Worker (INBOUND_EMAIL_SECRET); null = the import is off */
  hmacKey: Buffer | null;
  ai: AiConfig | null;
  flightFetch?: FlightFetch;
  notifyFetch?: NotifyFetch;
  aiFetch?: AiFetch;
  /** a person's flights changed: Google Calendar sync (app.ts) */
  onAdded?: (userId: string) => void;
  /** today (tests set it) */
  today?: () => Date;
  /** where the e-mails are kept (flights/sources.ts) */
  dataDir: string;
}

export interface Received { importId: string; userId: string; duplicate: boolean }

/** Steps that run while the Worker waits: parse, decide whose it is, remember it. Throws HttpError to refuse. */
export async function receive(db: DB, raw: Buffer, envelopeFrom: string, ctxBase: { ip: string; requestId: string }, dataDir: string): Promise<{ received: Received; mail: Email }> {
  let mail: Email;
  try {
    mail = await PostalMime.parse(raw, PARSE_LIMITS);
  } catch { throw new HttpError(400, "bad_email", "The e-mail could not be read."); }
  const verdict = cloudflareVerdict(mail.headers);
  const headerFrom = mail.from && "address" in mail.from && mail.from.address ? mail.from.address : null;
  const proven = provenSenders(verdict, envelopeFrom, headerFrom);
  const owners = new Set<string>();
  for (const a of proven) {
    const row = db.prepare("SELECT user_id FROM email_senders WHERE address = ?").get(a) as { user_id: string } | undefined;
    if (row) owners.add(row.user_id);
  }
  const active = [...owners].filter((u) => (db.prepare("SELECT status FROM users WHERE id = ?").get(u) as { status: string } | undefined)?.status === "active");
  if (active.length !== 1) {
    logSecurityEvent(db, "email_refused", ctxBase, { reason: !verdict ? "no_auth_results" : !TRUSTED_AUTHSERV.has(verdict.by) ? "untrusted_auth_results" : !proven.length ? "not_verified" : active.length ? "ambiguous" : "unknown_sender",
      authserv: verdict?.by.slice(0, 60) ?? null, spf: verdict?.spf?.result ?? null, dmarc: verdict?.dmarc?.result ?? null, dkim: verdict?.dkim.map((k) => k.result) ?? [] });
    throw new HttpError(403, "sender_refused", "This sender can't add flights.");
  }
  const userId = active[0]!;
  const hash = crypto.createHash("sha256").update(mail.messageId ? `id:${mail.messageId.trim().toLowerCase()}` : raw).digest("hex");
  const seen = db.prepare("SELECT id FROM email_imports WHERE user_id = ? AND msg_hash = ?").get(userId, hash) as { id: string } | undefined;
  if (seen) return { received: { importId: seen.id, userId, duplicate: true }, mail };
  const id = newId();
  // the e-mail is kept first (the person can read it later, flights/sources.ts); a row without its file is harmless
  saveSource(dataDir, id, raw);
  tx(db, () => {
    db.prepare("INSERT INTO email_imports (id, user_id, received_at, msg_hash, subject, status, flights, via) VALUES (?, ?, ?, ?, ?, 'reading', '[]', '')")
      .run(id, userId, Date.now(), hash, (mail.subject ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 200));
    // the newest 50 per person, and any whose flights are still there (their source e-mail)
    db.prepare(`DELETE FROM email_imports WHERE user_id = ? AND id NOT IN (SELECT id FROM email_imports WHERE user_id = ? ORDER BY received_at DESC, rowid DESC LIMIT 50)
      AND id NOT IN (SELECT email_import_id FROM flights WHERE owner_id = ? AND email_import_id IS NOT NULL)
      AND id NOT IN (SELECT email_import_id FROM bookings WHERE owner_id = ? AND email_import_id IS NOT NULL)`).run(userId, userId, userId, userId);
  });
  sweepSources(db, dataDir);
  logSecurityEvent(db, "email_received", { ...ctxBase, userId }, { importId: id });
  return { received: { importId: id, userId, duplicate: false }, mail };
}

export type ImportStatus = "reading" | "added" | "already_added" | "none_found" | "not_confirmed" | "no_key" | "failed";
export interface AddedBooking { id: string; kind: string; title: string; date: string; confirm?: boolean }
export interface ImportResult { status: ImportStatus; via: "rules" | "ai" | ""; added: { id: string; number: string; date: string; from: string; to: string; confirm?: boolean }[]; bookings?: AddedBooking[]; cost?: Cost | null }

/** Reads the flights in the e-mail and adds them; records the result and tells the person (ntfy). Never throws. */
export async function processEmail(db: DB, deps: InboundDeps, r: Received, mail: Email, today = deps.today?.() ?? new Date()): Promise<ImportResult> {
  let result: ImportResult = { status: "failed", via: "", added: [] };
  let text = "";
  try { text = await emailText(mail); result = await importFlights(db, deps, r.userId, mail, text, today, r.importId); }
  catch (e) { logError("email_import_failed", e, { importId: r.importId }); }
  db.prepare("UPDATE email_imports SET status = ?, via = ?, flights = ?, bookings = ? WHERE id = ?").run(result.status, result.via, JSON.stringify(result.added.map(({ id, number, date, from, to }) => ({ id, number, date, from, to }))),
    JSON.stringify((result.bookings ?? []).map(({ id, kind, title, date }) => ({ id, kind, title, date }))), r.importId);
  logSecurityEvent(db, "email_import", { ip: "system", requestId: "email", userId: r.userId }, { importId: r.importId, status: result.status, via: result.via, flights: result.added.length, bookings: result.bookings?.length ?? 0 });
  if (result.added.length || result.bookings?.length) {
    try { placeInTrips(db, r.userId); } catch (e) { logError("trip_placing_failed", e); }
    deps.onAdded?.(r.userId);
  }
  // what it cost, for the flights and bookings this e-mail is now the source of (new, or there already)
  try { result.cost = addEmailCost(db, r.userId, r.importId, text, costDate(text, mail.date, today.getTime())); }
  catch (e) { logError("email_cost_failed", e, { importId: r.importId }); }
  await sendNote(db, deps.settingsKey, r.userId, importNote(result, mail.subject ?? "", readSettings(db, r.userId).lang), deps.notifyFetch).catch(() => false);
  return result;
}

async function importFlights(db: DB, deps: InboundDeps, userId: string, mail: Email, text: string, today: Date, importId: string): Promise<ImportResult> {
  const lastIso = new Date(today.getTime() + 366 * 86400e3).toISOString().slice(0, 10);
  const inRange = (d: string | null): d is string => !!d && d >= EARLIEST_DATE && d <= lastIso;
  // dates without a year count from when the booking was sent, not from today
  const sent = sentDate(text, mail.date);
  const since = sent && sent.getTime() < today.getTime() ? sent : today;
  const scored = findFlightsScored(text, since).filter((f) => inRange(f.date)) as { number: string; date: string; score: number }[];
  let via: ImportResult["via"] = "rules";
  let pairs: Pair[] = scored.filter((f) => f.score >= SURE_SCORE).map(({ number, date }) => ({ number, date }));
  // sure pairs (and the AI's) are added even when AeroDataBox can't confirm them, marked "confirm details"
  let sure = true;
  let guesses: BookingGuess[] = [];
  if (!pairs.length) {
    const ai = await aiFlights(deps.ai, text, deps.aiFetch ?? defaultAiFetch, today, since);
    guesses = ai?.bookings ?? [];
    if (ai?.flights.length) { pairs = ai.flights; via = "ai"; }
    // no AI, or it found nothing: the rules' less sure pairs, which still need AeroDataBox and an airport named in the e-mail
    else if (!ai) { pairs = scored.map(({ number, date }) => ({ number, date })); sure = false; }
  }
  // hotels, cars, trains… the AI found (no key needed for those)
  const bookings = addBookings(db, userId, guesses, text, since, importId);
  pairs = pairs.slice(0, MAX_FLIGHTS_PER_EMAIL);
  if (!pairs.length) return bookings.added.length ? { status: "added", via: "ai", added: [], bookings: bookings.added } : { status: bookings.already ? "already_added" : "none_found", via: "", added: [] };
  const key = readKey(db, deps.settingsKey);
  if (!key) return { status: bookings.added.length ? "added" : "no_key", via, added: [], bookings: bookings.added };

  const added: ImportResult["added"] = [];
  let already = 0;
  // a flight that's already there gets this e-mail as its source, if it has none yet (e.g. an old booking forwarded again)
  const linkSource = (number: string, date: string) => db.prepare("UPDATE flights SET email_import_id = ? WHERE owner_id = ? AND number = ? AND flight_date = ? AND email_import_id IS NULL").run(importId, userId, number, date);
  const ref = bookingRef(text);
  const todayIso = today.toISOString().slice(0, 10);
  for (const p of pairs) {
    if (db.prepare("SELECT 1 FROM flights WHERE owner_id = ? AND number = ? AND flight_date = ?").get(userId, p.number, p.date)) { already++; linkSource(p.number, p.date); continue; }
    if ((db.prepare("SELECT COUNT(*) AS n FROM flights WHERE owner_id = ?").get(userId) as { n: number }).n >= 2000) break;
    countCall(db);
    let legs: FlightInfo[];
    try { legs = await lookupFlight(key, p.number, p.date, deps.flightFetch); }
    catch (e) { if (e instanceof HttpError && (e.code === "flight_key_refused" || e.code === "flight_quota")) break; legs = []; }
    // a flight AeroDataBox doesn't know (its plans don't reach far back, or the date is off): added as the e-mail
    // tells it, for the person to confirm (a past one from a less sure pair too, as before, when its route is known)
    if (!legs.length && (sure || p.date < todayIso)) {
      const f = await unconfirmedFlight(db, deps, key, userId, p, text, ref, sure, importId);
      if (f === "already") { already++; linkSource(p.number, p.date); }
      else if (f) added.push(f);
      continue;
    }
    // the leg whose departure airport the e-mail names, else the first that names either airport
    const leg = legs.find((l) => namesPlace(text, l.dep.airport)) ?? legs.find((l) => namesAirport(text, l));
    if (!leg) continue;
    if (db.prepare("SELECT 1 FROM flights WHERE owner_id = ? AND number = ? AND flight_date = ?").get(userId, leg.number, p.date)) { already++; linkSource(leg.number, p.date); continue; }
    const id = newId(), now = Date.now();
    tx(db, () => {
      db.prepare("INSERT INTO flights (id, owner_id, number, flight_date, seat, booking_ref, source, email_import_id, created_at, updated_at) VALUES (?, ?, ?, ?, '', ?, 'email', ?, ?, ?)").run(id, userId, leg.number, p.date, ref, importId, now, now);
      saveColumns(db, id, columns(leg), now);
    });
    logSecurityEvent(db, "flight_added", { ip: "system", requestId: "email", userId }, { flightId: id, source: "email" });
    added.push({ id, number: leg.number, date: p.date, from: leg.dep.airport.iata, to: leg.arr.airport.iata });
  }
  if (added.length || bookings.added.length) return { status: "added", via, added, bookings: bookings.added };
  return { status: already || bookings.already ? "already_added" : "not_confirmed", via, added };
}

/** Time zones of countries that have one, for a booking the AI gave a country but no (known) time zone. */
const COUNTRY_ZONES: Record<string, string> = {
  PT: "Europe/Lisbon", ES: "Europe/Madrid", FR: "Europe/Paris", NL: "Europe/Amsterdam", BE: "Europe/Brussels", LU: "Europe/Luxembourg", DE: "Europe/Berlin",
  AT: "Europe/Vienna", CH: "Europe/Zurich", IT: "Europe/Rome", GB: "Europe/London", IE: "Europe/Dublin", DK: "Europe/Copenhagen", NO: "Europe/Oslo",
  SE: "Europe/Stockholm", FI: "Europe/Helsinki", PL: "Europe/Warsaw", CZ: "Europe/Prague", SK: "Europe/Bratislava", HU: "Europe/Budapest", GR: "Europe/Athens",
  HR: "Europe/Zagreb", SI: "Europe/Ljubljana", RO: "Europe/Bucharest", BG: "Europe/Sofia", MT: "Europe/Malta", CY: "Asia/Nicosia", IS: "Atlantic/Reykjavik",
  EE: "Europe/Tallinn", LV: "Europe/Riga", LT: "Europe/Vilnius", MA: "Africa/Casablanca", TR: "Europe/Istanbul", JP: "Asia/Tokyo", TH: "Asia/Bangkok",
  SG: "Asia/Singapore", AE: "Asia/Dubai", IL: "Asia/Jerusalem", ZA: "Africa/Johannesburg", CV: "Atlantic/Cape_Verde", AO: "Africa/Luanda", MZ: "Africa/Maputo",
};
/** Usual times when an e-mail gives only the date. */
const DEFAULT_TIMES: Partial<Record<BookingGuess["kind"], [string, string]>> = { hotel: ["15:00", "11:00"], car: ["10:00", "10:00"], restaurant: ["20:00", "22:00"] };

/**
 * Adds the bookings the AI found, as the person's own (source "email"). Each must be named in the e-mail itself (its
 * name, or its confirmation code), so the model can't add something that isn't there. One whose date isn't written in
 * the e-mail, or whose time or time zone had to be guessed, is marked "Confirm details". A booking already there (same
 * kind, date and code or name) isn't added again.
 */
/** Words a real stay or car rental has next to its name, which an advert for one doesn't ("book a hotel with us"). */
const EVIDENCE: Partial<Record<BookingGuess["kind"], string[]>> = {
  hotel: ["check-in", "check in", "checkin", "check-out", "check out", "checkout", "night", "noite", "nacht", "room", "quarto", "kamer", "zimmer", "habitaci"],
  car: ["pick-up", "pick up", "pickup", "drop-off", "drop off", "dropoff", "levantamento", "devoluc", "ophalen", "inleveren", "abholung", "ruckgabe", "recogida"],
};
/** A hotel or car is kept only with such a word within 400 characters of where the e-mail names it (or its ref). */
export function booked(folded: string, g: Pick<BookingGuess, "kind" | "name" | "ref">): boolean {
  const words = EVIDENCE[g.kind];
  if (!words) return true;
  for (const needle of [g.name.length >= 3 ? fold(g.name) : "", g.ref.length >= 4 ? fold(g.ref) : ""].filter(Boolean)) {
    for (let at = folded.indexOf(needle); at !== -1; at = folded.indexOf(needle, at + 1))
    {
      const near = folded.slice(Math.max(0, at - 400), at + needle.length + 400);
      if (words.some((w) => near.includes(w))) return true;
    }
  }
  return false;
}

function addBookings(db: DB, userId: string, guesses: BookingGuess[], text: string, since: Date, importId: string): { added: AddedBooking[]; already: number } {
  const added: AddedBooking[] = [];
  let already = 0;
  const folded = fold(text);
  const dates = new Set(findDates(text, since).map((d) => d.value));
  for (const g of guesses) {
    const named = (g.name.length >= 3 && folded.includes(fold(g.name))) || (g.ref.length >= 4 && text.includes(g.ref));
    if (!named || !booked(folded, g)) continue;
    if ((db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE owner_id = ?").get(userId) as { n: number }).n >= 2000) break;
    const dayStart = Date.parse(`${g.startDate}T00:00:00Z`);
    const dup = db.prepare("SELECT 1 FROM bookings WHERE owner_id = ? AND kind = ? AND start_at BETWEEN ? AND ? AND ((ref <> '' AND ref = ?) OR title = ?)")
      .get(userId, g.kind, dayStart - 86400e3, dayStart + 2 * 86400e3, g.ref, g.name);
    if (dup) { already++; db.prepare("UPDATE bookings SET email_import_id = ? WHERE owner_id = ? AND kind = ? AND title = ? AND email_import_id IS NULL").run(importId, userId, g.kind, g.name); continue; }
    let guessed = !dates.has(g.startDate) || !g.startTime;
    let tz = g.timezone && validZone(g.timezone) ? g.timezone : COUNTRY_ZONES[g.country];
    if (!tz) { tz = "UTC"; guessed = true; }
    const [t0, t1] = DEFAULT_TIMES[g.kind] ?? ["12:00", "12:00"];
    const start = localToUtc(g.startDate, g.startTime ?? t0, tz);
    if (start === null) continue;
    let end = g.endDate ? localToUtc(g.endDate, g.endTime ?? t1, tz) : null;
    if (end !== null && end < start) end = null;
    const moving = g.kind === "train" || g.kind === "bus" || g.kind === "ferry" || g.kind === "car";
    const id = newId(), now = Date.now();
    db.prepare(`INSERT INTO bookings (id, owner_id, kind, title, provider, ref, start_at, start_tz, start_place, start_address, start_city, start_country,
        end_at, end_tz, end_place, end_address, end_city, end_country, details, note, notify, source, needs_confirm, email_import_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, '', '', 1, 'email', ?, ?, ?, ?)`)
      .run(id, userId, g.kind, g.name, g.provider, g.ref, start, tz, moving ? g.from : "", g.address, g.city, g.country,
        end, end !== null ? tz : null, moving ? g.to : "", end !== null && !moving ? g.country : "", guessed ? 1 : 0, importId, now, now);
    logSecurityEvent(db, "booking_added", { ip: "system", requestId: "email", userId }, { bookingId: id, kind: g.kind, source: "email" });
    added.push({ id, kind: g.kind, title: g.name, date: g.startDate, ...(guessed ? { confirm: true } : {}) });
  }
  return { added, already };
}

/** Words of three capitals that aren't airports in booking e-mails. */
const NOT_AIRPORTS = new Set(["PNR", "REF", "EUR", "USD", "GBP", "CHF", "VAT", "IVA", "BTW", "TEL", "FAX", "NIF", "THE", "AND", "FOR", "YOU", "ARE", "NOT", "ALL", "NEW", "SEAT", "PDF", "FAQ", "APP", "WWW", "COM", "MIN", "MAX", "KGS", "BAG", "ECO", "ADT", "CHD", "INF", "MRS", "MR", "DEP", "ARR", "UTC", "GMT", "CET", "CEST", "WET", "WEST", "BST", "OK", "TAP", "KLM", "SAS", "LOT", "MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN", "SEG", "TER", "QUA", "QUI", "SEX", "SAB", "DOM", "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC", "FEV", "ABR", "MAI", "AGO", "SET", "OUT", "DEZ"]);

/** The route the e-mail gives next to a flight number: the first two airport-like codes just after it (or just
 *  before), each with the time written right after it, if any. */
export function routeNear(text: string, number: string): { from?: string; to?: string; departs?: string; arrives?: string } {
  const spaced = number.replace(/^([A-Z0-9]{2})(\d+)$/, "$1 $2");
  for (const n of [number, spaced]) {
    for (let at = text.indexOf(n); at !== -1; at = text.indexOf(n, at + 1)) {
      for (const win of [text.slice(at + n.length, at + n.length + 250), text.slice(Math.max(0, at - 200), at)]) {
        const hits: { code: string; time?: string }[] = [];
        for (const m of win.matchAll(/(?:^|[^A-Za-z])([A-Z]{3})(?![A-Za-z])(?:[^0-9\n]{0,25}?\b(\d{1,2}[:h.]\d{2})\b)?/g)) {
          if (NOT_AIRPORTS.has(m[1]!) || hits.some((h) => h.code === m[1])) continue;
          const t = m[2]?.replace(/[h.]/, ":");
          hits.push({ code: m[1]!, time: t && /^([01]?\d|2[0-3]):[0-5]\d$/.test(t) ? t.padStart(5, "0") : undefined });
          if (hits.length === 2) break;
        }
        if (hits.length === 2) return { from: hits[0]!.code, to: hits[1]!.code, departs: hits[0]!.time, arrives: hits[1]!.time };
      }
    }
  }
  return {};
}

const rad = (d: number) => (d * Math.PI) / 180;
/** Great-circle distance in km. */
export function distanceKm(a: { lat: number | null; lon: number | null }, b: { lat: number | null; lon: number | null }): number | null {
  if (a.lat === null || a.lon === null || b.lat === null || b.lon === null) return null;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)));
}

/**
 * Adds a flight AeroDataBox doesn't know, from the e-mail, marked "confirm details" for the person to check. The
 * route is the two airport codes next to the flight number (or the AI's), kept only when AeroDataBox's airport
 * list knows them (so a made-up code adds nothing); without them the flight is added with the airports blank, but
 * only for a sure pair (`allowBlank`). Local times if the e-mail gives them, else midday. Kept like a flight
 * entered by hand (never checked for changes), with a note saying where it came from.
 */
async function unconfirmedFlight(db: DB, deps: InboundDeps, key: string, userId: string, p: Pair, text: string, bookingRefCode: string, allowBlank: boolean, importId: string): Promise<ImportResult["added"][number] | "already" | null> {
  const r = p.from && p.to ? p : { ...routeNear(text, p.number), ...Object.fromEntries(Object.entries(p).filter(([, v]) => v)) };
  const place = async (code: string | undefined) => {
    if (!code) return null;
    countCall(db);
    return lookupAirport(key, code, deps.flightFetch);
  };
  const dep = r.from && r.to && r.from !== r.to ? await place(r.from) : null;
  const arr = dep ? await place(r.to) : null;
  const known = !!(dep && arr);
  if (!known && !allowBlank) return null;
  if (db.prepare("SELECT 1 FROM flights WHERE owner_id = ? AND number = ? AND flight_date = ?").get(userId, p.number, p.date)) return "already";
  const noon = Date.parse(`${p.date}T12:00:00Z`);
  const depOff = known ? zoneOffset(dep.timeZone, noon) ?? 0 : 0, arrOff = known ? zoneOffset(arr.timeZone, noon) ?? 0 : 0;
  const at = (hm: string | undefined, off: number) => (known && hm ? Date.parse(`${p.date}T${hm}:00Z`) - off * 60_000 : null);
  const depAt = at(r.departs, depOff) ?? noon;
  let arrAt = at(r.arrives, arrOff);
  if (arrAt !== null && arrAt <= depAt) arrAt += 86400e3;
  const lang = readSettings(db, userId).lang;
  const note = lang === "pt" ? "Do seu e-mail. A AeroDataBox não conhece este voo nesta data: confirme os dados." : "From your e-mail. AeroDataBox doesn't know this flight on this date: confirm its details.";
  const blank = { iata: "", name: "", city: "", country: "", lat: null, lon: null };
  const d = known ? dep : blank, a = known ? arr : blank;
  const id = newId(), now = Date.now();
  db.prepare(`INSERT INTO flights (id, owner_id, number, flight_date, airline_iata, status, dep_iata, dep_name, dep_city, dep_country, dep_lat, dep_lon, dep_offset,
      arr_iata, arr_name, arr_city, arr_country, arr_lat, arr_lon, arr_offset, sched_dep, sched_arr, distance_km, booking_ref, note, notify, source, needs_confirm, email_import_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'Unknown', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'manual', 1, ?, ?, ?)`)
    .run(id, userId, p.number, p.date, /^[A-Z0-9]{2}\d/.test(p.number) ? p.number.slice(0, 2) : "", d.iata, d.name, d.city, d.country, d.lat, d.lon, known ? depOff : null,
      a.iata, a.name, a.city, a.country, a.lat, a.lon, known ? arrOff : null, depAt, arrAt ?? depAt, known ? distanceKm(dep, arr) : null, bookingRefCode, note, importId, now, now);
  logSecurityEvent(db, "flight_added", { ip: "system", requestId: "email", userId }, { flightId: id, source: "email_unconfirmed" });
  return { id, number: p.number, date: p.date, from: d.iata, to: a.iata, confirm: true };
}

const shortDate = (iso: string, lang: "en" | "pt") => new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === "pt" ? "pt-PT" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The ntfy message about an import, in the person's language. */
export function importNote(r: ImportResult, subject: string, lang: "en" | "pt") {
  const s = subject.replace(/\s+/g, " ").trim().slice(0, 80) || (lang === "pt" ? "(sem assunto)" : "(no subject)");
  const confirm = lang === "pt" ? " (confirme os dados)" : " (confirm details)";
  const list = [
    ...r.added.map((f) => `${f.number} ${f.from || "?"} → ${f.to || "?"}, ${shortDate(f.date, lang)}${f.confirm ? confirm : ""}`),
    ...(r.bookings ?? []).map((b) => `${b.title}, ${shortDate(b.date, lang)}${b.confirm ? confirm : ""}`),
  ].join("\n");
  const en: Record<ImportStatus, string> = {
    added: `Added from your e-mail "${s}":\n${list}`,
    already_added: `What's in "${s}" is already in MyTrips.`,
    none_found: `No flights or bookings found in "${s}". Add them in MyTrips instead.`,
    not_confirmed: `"${s}" mentions flights, but none could be confirmed at AeroDataBox. Add them in MyTrips by number instead.`,
    no_key: `Flights found in "${s}", but MyTrips has no AeroDataBox key yet (Settings → Connections → APIs).`,
    failed: `"${s}" couldn't be read. Add the flights in MyTrips by number instead.`,
    reading: "",
  };
  const pt: Record<ImportStatus, string> = {
    added: `Adicionado a partir do seu e-mail "${s}":\n${list}`,
    already_added: `O que está em "${s}" já está no MyTrips.`,
    none_found: `Não foram encontrados voos nem reservas em "${s}". Adicione-os no MyTrips.`,
    not_confirmed: `"${s}" fala de voos, mas nenhum foi confirmado na AeroDataBox. Adicione-os no MyTrips pelo número.`,
    no_key: `Foram encontrados voos em "${s}", mas o MyTrips ainda não tem a chave da AeroDataBox (Definições → Ligações → APIs).`,
    failed: `Não foi possível ler "${s}". Adicione os voos no MyTrips pelo número.`,
    reading: "",
  };
  const nb = r.bookings?.length ?? 0, nf = r.added.length;
  const title = nf && !nb ? (lang === "pt" ? `${nf === 1 ? "Voo adicionado" : `${nf} voos adicionados`}` : `${nf === 1 ? "Flight added" : `${nf} flights added`}`)
    : nf + nb ? (lang === "pt" ? `${nf + nb === 1 ? "Reserva adicionada" : `${nf + nb} reservas adicionadas`}` : `${nf + nb === 1 ? "Booking added" : `${nf + nb} bookings added`}`)
    : (lang === "pt" ? "E-mail lido" : "E-mail read");
  const cost = r.cost ? `\n${lang === "pt" ? "Custo" : "Cost"}: ${formatMoney(r.cost.amount, r.cost.currency, lang)}${r.cost.confirm ? (lang === "pt" ? " (confirme o valor)" : " (confirm the amount)") : ""}` : "";
  return { title, message: (lang === "pt" ? pt : en)[r.status] + cost, tags: [nf ? "airplane" : nb ? "luggage" : "envelope"], priority: 3 as const };
}
