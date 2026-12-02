/**
 * Camera details from a JPEG's EXIF block (APP1): camera, lens, exposure, aperture, ISO, focal length, the
 * date taken and the GPS position. Read-only, from the first 256 KB, with every offset bounds-checked: the
 * file is untrusted input. Anything malformed is skipped, never thrown.
 */
export interface ExifInfo {
  make: string | null; model: string | null; lens: string | null; software: string | null;
  taken: string | null; exposure: string | null; fNumber: number | null; iso: number | null; focalLength: number | null; focal35: number | null;
  flash: boolean | null; gps: { lat: number; lon: number; alt: number | null } | null;
}

const EMPTY: ExifInfo = { make: null, model: null, lens: null, software: null, taken: null, exposure: null, fNumber: null, iso: null, focalLength: null, focal35: null, flash: null, gps: null };

export function readExif(buf: Buffer): ExifInfo | null {
  const b = buf.subarray(0, 256 * 1024);
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1]!, len = b.readUInt16BE(o + 2);
    if (len < 2) return null;
    if (marker === 0xe1 && o + 10 <= b.length && b.toString("latin1", o + 4, o + 10) === "Exif\0\0") {
      try { return parseTiff(b.subarray(o + 10, Math.min(b.length, o + 2 + len))); } catch { return null; }
    }
    if (marker === 0xda) return null; // image data starts: no EXIF before it
    o += 2 + len;
  }
  return null;
}

function parseTiff(t: Buffer): ExifInfo | null {
  if (t.length < 8) return null;
  const le = t.toString("latin1", 0, 2) === "II";
  if (!le && t.toString("latin1", 0, 2) !== "MM") return null;
  const u16 = (p: number) => (p + 2 <= t.length ? (le ? t.readUInt16LE(p) : t.readUInt16BE(p)) : 0);
  const u32 = (p: number) => (p + 4 <= t.length ? (le ? t.readUInt32LE(p) : t.readUInt32BE(p)) : 0);
  const i32 = (p: number) => (p + 4 <= t.length ? (le ? t.readInt32LE(p) : t.readInt32BE(p)) : 0);
  type Entry = { type: number; count: number; at: number };
  const ifd = (off: number) => {
    const out = new Map<number, Entry>();
    if (off < 8 || off + 2 > t.length) return out;
    const n = Math.min(u16(off), 300);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (e + 12 > t.length) break;
      const type = u16(e + 2), count = u32(e + 4);
      const size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 } as Record<number, number>)[type] ?? 0;
      const at = size * count <= 4 ? e + 8 : u32(e + 8);
      out.set(u16(e), { type, count, at });
    }
    return out;
  };
  const text = (e?: Entry) => {
    if (!e || e.type !== 2 || e.at + e.count > t.length) return null;
    const s = t.toString("latin1", e.at, e.at + Math.min(e.count, 200)).replace(/\0.*$/s, "").replace(/[\u0000-\u001f<>]/g, "").trim();
    return s || null;
  };
  const num = (e?: Entry, i = 0): number | null => {
    if (!e) return null;
    if (e.type === 3) return u16(e.at + i * 2);
    if (e.type === 4) return u32(e.at + i * 4);
    if (e.type === 5 || e.type === 10) {
      const p = e.at + i * 8;
      const n = e.type === 5 ? u32(p) : i32(p), d = e.type === 5 ? u32(p + 4) : i32(p + 4);
      return d ? n / d : null;
    }
    return null;
  };
  const rational = (e?: Entry, i = 0): [number, number] | null => (e && (e.type === 5 || e.type === 10) && e.at + i * 8 + 8 <= t.length ? [u32(e.at + i * 8), u32(e.at + i * 8 + 4)] : null);

  const ifd0 = ifd(u32(4));
  const ex = ifd0.has(0x8769) ? ifd(num(ifd0.get(0x8769)) ?? 0) : new Map<number, Entry>();
  const gpsIfd = ifd0.has(0x8825) ? ifd(num(ifd0.get(0x8825)) ?? 0) : new Map<number, Entry>();
  const exp = rational(ex.get(0x829a));
  const exposure = exp && exp[1] ? (exp[0] / exp[1] >= 1 ? `${Math.round((exp[0] / exp[1]) * 10) / 10} s` : `1/${Math.round(exp[1] / exp[0])} s`) : null;
  const round = (v: number | null, d = 1) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
  const dms = (e?: Entry) => { const a = num(e, 0), m = num(e, 1), s = num(e, 2); return a === null ? null : a + (m ?? 0) / 60 + (s ?? 0) / 3600; };
  let gps: ExifInfo["gps"] = null;
  const lat = dms(gpsIfd.get(2)), lon = dms(gpsIfd.get(4));
  if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)) {
    const sLat = text(gpsIfd.get(1)) === "S" ? -1 : 1, sLon = text(gpsIfd.get(3)) === "W" ? -1 : 1;
    const alt = num(gpsIfd.get(6));
    gps = { lat: round(sLat * lat, 6)!, lon: round(sLon * lon, 6)!, alt: alt === null ? null : Math.round(alt) };
  }
  const flash = num(ex.get(0x9209));
  const info: ExifInfo = {
    make: text(ifd0.get(0x010f)), model: text(ifd0.get(0x0110)), lens: text(ex.get(0xa434)), software: text(ifd0.get(0x0131)),
    taken: text(ex.get(0x9003)) ?? text(ifd0.get(0x0132)),
    exposure, fNumber: round(num(ex.get(0x829d))), iso: num(ex.get(0x8827)), focalLength: round(num(ex.get(0x920a))), focal35: num(ex.get(0xa405)),
    flash: flash === null ? null : (flash & 1) === 1, gps,
  };
  return JSON.stringify(info) === JSON.stringify(EMPTY) ? null : info;
}
