/**
 * The e-mails behind imported flights, kept so the person can read the source when a flight needs correcting:
 * the raw message as received (`<dataDir>/email/<importId>.eml`, 0600 in a 0700 folder), read back on request
 * (subject, sender, date, text, attachments). File names are the import's UUID only, never anything from the
 * e-mail [A01-6]. Kept while a flight added from it exists, else among the newest 50 imports per person.
 */
import fs from "node:fs";
import path from "node:path";
import PostalMime from "postal-mime";
import type { DB } from "../db.js";
import { htmlText, PARSE_LIMITS } from "./inbound.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dir = (dataDir: string) => path.join(dataDir, "email");
export const sourcePath = (dataDir: string, importId: string) => {
  if (!UUID.test(importId)) throw new Error("bad import id");
  return path.join(dir(dataDir), `${importId}.eml`);
};

/** Saves the raw e-mail (write to a temporary file, then rename: never half a file after a power cut) [A10-4]. */
export function saveSource(dataDir: string, importId: string, raw: Buffer) {
  fs.mkdirSync(dir(dataDir), { recursive: true, mode: 0o700 });
  const file = sourcePath(dataDir, importId), tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, raw, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Removes the files whose import is gone (pruned, or the person deleted). */
export function sweepSources(db: DB, dataDir: string) {
  let names: string[];
  try { names = fs.readdirSync(dir(dataDir)); } catch { return; }
  const keep = new Set((db.prepare("SELECT id FROM email_imports").all() as { id: string }[]).map((r) => `${r.id}.eml`));
  for (const n of names) if (!keep.has(n)) fs.rmSync(path.join(dir(dataDir), n), { force: true });
}

export function hasSource(dataDir: string, importId: string) {
  try { return fs.statSync(sourcePath(dataDir, importId)).isFile(); } catch { return false; }
}

export const readRaw = (dataDir: string, importId: string) => fs.readFileSync(sourcePath(dataDir, importId));

export interface SourceView { subject: string; from: string; date: string | null; text: string; attachments: { n: number; name: string; type: string; size: number }[] }

const clean = (s: string, max: number) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").slice(0, max);

/** The e-mail as text: the plain-text part, else the HTML part as text; the attachments listed by number. */
export async function readSource(dataDir: string, importId: string): Promise<SourceView> {
  const mail = await PostalMime.parse(readRaw(dataDir, importId), PARSE_LIMITS);
  const from = mail.from && "address" in mail.from ? [mail.from.name, mail.from.address && `<${mail.from.address}>`].filter(Boolean).join(" ") : "";
  return {
    subject: clean(mail.subject ?? "", 300), from: clean(from, 300), date: mail.date ?? null,
    text: clean(mail.text?.trim() || htmlText(mail.html ?? ""), 200_000),
    attachments: mail.attachments.slice(0, 50).map((a, n) => ({ n, name: clean(a.filename || `attachment-${n + 1}`, 120), type: clean(a.mimeType, 100), size: bytes(a.content).length })),
  };
}

const bytes = (c: ArrayBuffer | Uint8Array | string) => (typeof c === "string" ? Buffer.from(c) : Buffer.from(c instanceof ArrayBuffer ? new Uint8Array(c) : c));

/** One attachment's bytes, with a safe file name; null when there's no such attachment. */
export async function readAttachment(dataDir: string, importId: string, n: number): Promise<{ name: string; pdf: boolean; body: Buffer } | null> {
  const mail = await PostalMime.parse(readRaw(dataDir, importId), PARSE_LIMITS);
  const a = mail.attachments[n];
  if (!a || n >= 50) return null;
  const body = bytes(a.content);
  const pdf = body.subarray(0, 1024).includes("%PDF-");
  const name = (a.filename || `attachment-${n + 1}`).replace(/[^\w.\- ]+/g, "_").slice(0, 100) || `attachment-${n + 1}`;
  return { name, pdf, body };
}
