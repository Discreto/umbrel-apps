/**
 * Dutch Tax Helper module, mounted at /api/tax behind the app's session and CSRF checks.
 * Its data lives in this app's SQLite database (tables tax_kv and tax_blobs).
 * Host-side protections around the module:
 * - its settings (which hold the user's Anthropic API key) are encrypted at rest with AES-256-GCM (L-03, A04-4)
 * - uploads are limited to 15 MB and to PDF, PNG, JPEG or text, checked by content (A05-6)
 * - API-key changes and documents sent to Anthropic are logged as security events (A09-1)
 */
import { createTaxRouter, type HostStorage } from "@myfinances/dutch-tax-module/server";
import { sql } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import type { DB } from "./db/types";
import { isEncrypted, makeCipher } from "./security/crypto";
import { log } from "./security/log";
import { taxDocumentKind } from "./security/uploads";

// better-sqlite3 binds Buffers; sql.js (preview) binds Uint8Arrays.
const NodeBuffer = (globalThis as { Buffer?: { from(b: Uint8Array): Uint8Array } }).Buffer;
const toParam = (b: Uint8Array) => (NodeBuffer ? NodeBuffer.from(b) : b);
const ENCRYPTED_KEYS = new Set(["settings"]);
export const TAX_UPLOAD_LIMIT = 15 * 1024 * 1024;

export function taxStorage(db: DB, secretKey: Uint8Array): HostStorage {
  const cipher = makeCipher(secretKey);
  const raw = (key: string) => db.get<{ value: string } | undefined>(sql`SELECT value FROM tax_kv WHERE key = ${key}`)?.value ?? null;
  const write = (key: string, value: string) => { db.run(sql`INSERT INTO tax_kv (key, value) VALUES (${key}, ${value}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`); };
  // settings written before encryption existed are encrypted once, on start
  for (const key of ENCRYPTED_KEYS) { const v = raw(key); if (v !== null && !isEncrypted(v)) cipher.encrypt(v).then((e) => write(key, e)).catch((e) => log("error", "tax_settings_encrypt_failed", { error: String(e) })); }
  return {
    get: async (key) => { const v = raw(key); return v !== null && ENCRYPTED_KEYS.has(key) ? cipher.decrypt(v) : v; },
    set: async (key, value) => { write(key, ENCRYPTED_KEYS.has(key) ? await cipher.encrypt(value) : value); },
    getBlob: (id) => { const r = db.get<{ bytes: Uint8Array } | undefined>(sql`SELECT bytes FROM tax_blobs WHERE id = ${id}`); return r ? new Uint8Array(r.bytes) : null; },
    putBlob: (id, bytes) => { db.run(sql`INSERT INTO tax_blobs (id, bytes) VALUES (${id}, ${toParam(bytes)}) ON CONFLICT(id) DO UPDATE SET bytes = excluded.bytes`); },
    deleteBlob: (id) => { db.run(sql`DELETE FROM tax_blobs WHERE id = ${id}`); },
  };
}

interface TaxOptions { canExtract?: boolean; secretKey: Uint8Array; onEvent?: (c: Context, name: string, detail?: Record<string, unknown>) => void }

export function taxRouter(db: DB, { canExtract = true, secretKey, onEvent }: TaxOptions) {
  const outer = new Hono();
  outer.use("/files", async (c, next) => {
    if (c.req.method !== "POST") return next();
    const size = Number(c.req.header("content-length") || 0);
    if (size > TAX_UPLOAD_LIMIT) return c.json({ detail: "That document is larger than 15 MB." }, 413);
    const bytes = new Uint8Array(await c.req.raw.clone().arrayBuffer());
    if (bytes.length > TAX_UPLOAD_LIMIT) return c.json({ detail: "That document is larger than 15 MB." }, 413);
    if (!taxDocumentKind(bytes)) return c.json({ detail: "Upload a PDF, a photo (PNG or JPEG) or a text file." }, 400);
    await next();
    if (c.res.status < 300) onEvent?.(c, "tax_document_uploaded", { bytes: bytes.length });
  });
  outer.use("/settings", async (c, next) => { await next(); if (c.req.method === "PUT" && c.res.status < 300) onEvent?.(c, "tax_settings_changed"); });
  outer.use("/files/:id/extract", async (c, next) => { await next(); if (c.res.status < 300) onEvent?.(c, "tax_document_sent_to_anthropic"); });
  outer.route("/", createTaxRouter({ storage: taxStorage(db, secretKey), canExtract }));
  return outer;
}
