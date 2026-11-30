import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { HttpError } from "./http.js";

export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;
const MAX_ZIP_UNCOMPRESSED = 64 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 2000;

export type CvFileType = "pdf" | "docx" | "txt";

/** Decide the type from the content (magic bytes), never from the name or header [A05-6]. */
export function detectCvType(buf: Buffer): CvFileType {
  if (buf.length === 0) throw unsupported();
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) {
    checkDocxZip(buf);
    return "docx";
  }
  if (looksLikeText(buf)) return "txt";
  throw unsupported();
}

function unsupported() {
  return new HttpError(415, "unsupported_type", "Only PDF, Word (.docx) and plain-text CVs are supported.");
}

function looksLikeText(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return false;
  }
  // Mostly printable characters.
  const sample = buf.subarray(0, 8192).toString("utf8");
  const bad = [...sample].filter((c) => {
    const code = c.codePointAt(0)!;
    return code < 32 && c !== "\n" && c !== "\r" && c !== "\t";
  }).length;
  return bad / Math.max(sample.length, 1) < 0.01;
}

/**
 * Reads the zip central directory to make sure this is a Word document and
 * not a zip bomb, before any library decompresses it.
 */
export function checkDocxZip(buf: Buffer): void {
  const eocdMin = 22;
  let eocd = -1;
  for (let i = buf.length - eocdMin; i >= Math.max(0, buf.length - eocdMin - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw unsupported();
  const entries = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (entries > MAX_ZIP_ENTRIES || cdOffset >= buf.length) throw unsupported();
  let p = cdOffset;
  let total = 0;
  let hasDocument = false;
  for (let n = 0; n < entries; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw unsupported();
    const compressed = buf.readUInt32LE(p + 20);
    const uncompressed = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    if (name === "word/document.xml") hasDocument = true;
    total += uncompressed;
    // Ratio check catches entries that lie small but expand hugely.
    if (total > MAX_ZIP_UNCOMPRESSED || (compressed > 0 && uncompressed / compressed > 200 && uncompressed > 1024 * 1024)) {
      throw new HttpError(400, "bad_file", "This Word file is not valid or expands too much.");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (!hasDocument) throw unsupported();
}

/** Stores under DATA_DIR/uploads with a random name, mode 0600, outside the web root. */
export function storeUpload(dataDir: string, buf: Buffer): string {
  const dir = path.join(dataDir, "uploads");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = crypto.randomBytes(16).toString("hex") + ".bin";
  fs.writeFileSync(safePath(dataDir, path.join("uploads", name)), buf, { mode: 0o600, flag: "wx" });
  return name;
}

/** Resolve a path and require it to stay inside the data directory [A01-6]. */
export function safePath(dataDir: string, relative: string): string {
  const base = path.resolve(dataDir);
  const full = path.resolve(base, relative);
  if (full !== base && !full.startsWith(base + path.sep)) {
    throw new HttpError(400, "bad_path", "Invalid file path.");
  }
  return full;
}

export function uploadPath(dataDir: string, storedName: string): string {
  if (!/^[0-9a-f]{32}\.bin$/.test(storedName)) throw new HttpError(400, "bad_path", "Invalid file path.");
  return safePath(dataDir, path.join("uploads", storedName));
}

export function removeUpload(dataDir: string, storedName: string): void {
  try {
    fs.unlinkSync(uploadPath(dataDir, storedName));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}

/** Clean a user-supplied file name for display and Content-Disposition. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "cv";
  const cleaned = base.normalize("NFC").replace(/[^\p{L}\p{N} ._()-]/gu, "_").replace(/^\.+/, "").slice(0, 120);
  return cleaned || "cv";
}

/** Deletes stored uploads no CV refers to any more (e.g. merged copies). Only touches our own `<hex>.bin` files. */
export function removeOrphanUploads(dataDir: string, inUse: Set<string>): number {
  let removed = 0;
  let names: string[] = [];
  try {
    names = fs.readdirSync(safePath(dataDir, "uploads"));
  } catch {
    return 0;
  }
  for (const n of names) {
    if (inUse.has(n) || !/^[0-9a-f]{32}\.bin$/.test(n)) continue;
    removeUpload(dataDir, n);
    removed++;
  }
  return removed;
}
