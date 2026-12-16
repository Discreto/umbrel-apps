/**
 * Photos and PDFs of a voucher (the card, its QR code, the e-mail with the code). They show the code, so they are
 * kept like the code: encrypted at rest with AES-256-GCM (a key of their own, derived from the app's key), the
 * voucher and file id as associated data so a file can't be swapped onto another voucher [A04-2].
 *
 * Uploads [A05-6]: at most 10 MB, 10 per voucher and 300 MB per person; the type is decided by the first bytes
 * (JPEG, PNG, WebP, GIF or PDF; never SVG or HTML), the name on disk is a random id outside the web root, and the
 * person's file name is kept only as plain text to show. Files are served with a sandbox CSP and nosniff; PDFs
 * only as a download. Writes go to a temporary file first and are renamed into place [A10-4]; a file without a
 * database row (a crash in between, a deleted voucher or person) is removed by sweep().
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DB } from "../db.js";
import { deriveKey } from "../security/crypto.js";

export const MAX_FILE = 10 * 1024 * 1024;
export const MAX_PER_VOUCHER = 10;
export const MAX_PER_PERSON = 300 * 1024 * 1024;
export type FileType = "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "application/pdf";

/** The file's real type from its first bytes, or null. */
export function fileType(b: Uint8Array): FileType | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "application/pdf"; // %PDF-
  return null;
}

/** A file name to show: plain text, no path, no control characters, at most 120 characters. */
export function cleanName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f<>"]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
}

export interface FileRow { id: string; voucher_id: string; type: FileType; name: string; size: number; created_at: number }
export const fileView = (f: FileRow) => ({ id: f.id, type: f.type, name: f.name, size: f.size, createdAt: f.created_at });

export function makeFileStore(dataDir: string, settingsKey: Buffer) {
  const dir = path.resolve(dataDir, "files");
  const key = deriveKey(settingsKey, "voucher-files");
  const where = (id: string) => {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("bad file id");
    const p = path.resolve(dir, `${id}.bin`);
    if (!p.startsWith(dir + path.sep)) throw new Error("bad file id"); // path traversal guard [A01-6]
    return p;
  };
  const aad = (voucherId: string, id: string) => Buffer.from(`file:${voucherId}:${id}`, "utf8");
  return {
    write(voucherId: string, id: string, bytes: Buffer) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
      c.setAAD(aad(voucherId, id));
      const ct = Buffer.concat([c.update(bytes), c.final()]);
      const tmp = `${where(id)}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, Buffer.concat([iv, c.getAuthTag(), ct]), { mode: 0o600 });
      fs.renameSync(tmp, where(id));
    },
    read(voucherId: string, id: string): Buffer {
      const raw = fs.readFileSync(where(id));
      const d = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(aad(voucherId, id));
      d.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]);
    },
    remove(id: string) { try { fs.unlinkSync(where(id)); } catch { /* already gone */ } },
    /** Removes files that no longer have a row (and left-over temporary files). */
    sweep(db: DB): number {
      let names: string[];
      try { names = fs.readdirSync(dir); } catch { return 0; }
      const known = new Set((db.prepare("SELECT id FROM voucher_files").all() as { id: string }[]).map((r) => r.id));
      let removed = 0;
      for (const n of names) {
        const m = /^([0-9a-f-]{36})\.bin$/.exec(n);
        if (m && known.has(m[1]!)) continue;
        if (n.endsWith(".tmp")) { try { if (Date.now() - fs.statSync(path.join(dir, n)).mtimeMs < 10 * 60_000) continue; } catch { continue; } } // an upload in progress
        try { fs.unlinkSync(path.join(dir, n)); removed++; } catch { /* ignore */ }
      }
      return removed;
    },
  };
}
export type FileStore = ReturnType<typeof makeFileStore>;
