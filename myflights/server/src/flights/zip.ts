/**
 * Reads named files out of a ZIP (an Apple Wallet .pkpass, a Word .docx), for e-mail import. Untrusted input:
 * only the central directory is trusted for offsets, entries are bounded (count, names, sizes), only "stored"
 * and "deflate" are understood, and inflating stops at a fixed output size, so a zip bomb can't fill memory.
 */
import zlib from "node:zlib";

const MAX_ENTRIES = 2000;
const MAX_OUT = 2 * 1024 * 1024;

/** The files whose names `want` accepts, as Buffers (at most 2 MB each, 8 files). Empty on anything odd. */
export function unzip(buf: Buffer, want: (name: string) => boolean): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  try {
    // end of central directory: signature PK\5\6, searched in the last 64 KB + 22 bytes
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return out;
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let n = 0; n < Math.min(count, MAX_ENTRIES) && out.size < 8; n++) {
      if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
      const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
      const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
      const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
      p += 46 + nameLen + extraLen + commentLen;
      if (!want(name) || usize > MAX_OUT || local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) continue;
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + csize);
      if (data.length !== csize) continue;
      if (method === 0) out.set(name, Buffer.from(data));
      else if (method === 8) out.set(name, zlib.inflateRawSync(data, { maxOutputLength: MAX_OUT }));
    }
  } catch { /* damaged or hostile: what was read so far */ }
  return out;
}
