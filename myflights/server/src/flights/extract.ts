/**
 * Finds flights in a booking confirmation or boarding pass: text from a PDF (pdfjs, no scripts, no fonts
 * rendered, 20 pages at most) or text pasted from an e-mail. It only suggests flight number + date pairs;
 * the person picks which to add, and each is then looked up at AeroDataBox. Nothing here runs or follows
 * anything from the document [A05, L-02 spirit: document content is data].
 */
import { HttpError } from "../security/http.js";
import { cleanFlightNumber } from "./aerodatabox.js";

const MAX_PDF_PAGES = 20;
export const MAX_TEXT = 200_000;

export async function pdfText(buf: Buffer): Promise<string> {
  if (buf.length < 5 || buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new HttpError(415, "unsupported_type", "Only PDF files can be read.");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // pdfjs >= 6 has no eval-based font path at all (the CVE-2024-4367 class); fonts are not rendered here anyway.
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), disableFontFace: true, useSystemFonts: false, enableXfa: false, verbosity: 0 });
  let doc;
  try { doc = await task.promise; } catch { await task.destroy(); throw new HttpError(400, "bad_file", "This PDF could not be read. It may be damaged or password-protected."); }
  try {
    const out: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, MAX_PDF_PAGES); i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let line = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        line += item.str;
        if (item.hasEOL) { out.push(line); line = ""; } else if (item.str && !item.str.endsWith(" ")) line += " ";
      }
      if (line) out.push(line);
      page.cleanup();
      if (out.join("\n").length > MAX_TEXT) break;
    }
    return out.join("\n").slice(0, MAX_TEXT);
  } finally { await task.destroy(); }
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, fev: 2, mar: 3, mrt: 3, apr: 4, abr: 4, avr: 4, may: 5, mai: 5, mei: 5, mag: 5, jun: 6, jul: 7, aug: 8, ago: 8, aou: 8, sep: 9, set: 9,
  oct: 10, out: 10, okt: 10, nov: 11, dec: 12, dez: 12, dic: 12,
};
/** Words that look like airline codes in ordinary text ("AT 12", "TO 2025"). */
const NOT_AIRLINES = new Set(["AT", "IN", "ON", "TO", "OF", "NO", "AM", "PM", "BY", "ID", "OR", "IS", "IT", "AS", "AN", "BE", "DO", "GO", "IF", "ME", "MY", "SO", "UP", "US", "WE", "NR", "CO", "DE", "EM", "NA", "DA", "DO", "OP", "EN", "UM", "VAT", "TEL", "FAX", "REF", "PIN", "BOX", "NIF", "EUR", "USD", "GBP", "KG", "CM", "MM", "TV", "PC"]);
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
};
/** A day and month without a year: the next time it comes (from today). */
const nextOf = (m: number, d: number, today: Date) => {
  const y = today.getUTCFullYear();
  const thisYear = iso(y, m, d);
  return thisYear && thisYear >= today.toISOString().slice(0, 10) ? thisYear : iso(y + 1, m, d);
};

interface Hit { at: number; value: string }

export function findDates(text: string, today = new Date()): Hit[] {
  const hits: Hit[] = [];
  const add = (at: number, v: string | null) => { if (v) hits.push({ at, value: v }); };
  for (const m of text.matchAll(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g)) add(m.index, iso(+m[1]!, +m[2]!, +m[3]!));
  for (const m of text.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})\b/g)) add(m.index, iso(+m[3]!, +m[2]!, +m[1]!));
  for (const m of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\.?\s*(?:de\s+)?([A-Za-zÀ-ÿ]{3,10})\.?,?\s*(?:de\s+)?(\d{4}|\d{2})?\b/g)) {
    const mon = MONTHS[m[2]!.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").slice(0, 3)];
    if (!mon) continue;
    add(m.index, m[3] ? iso(+m[3], mon, +m[1]!) : nextOf(mon, +m[1]!, today));
  }
  for (const m of text.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g)) {
    const mon = MONTHS[m[1]!.toLowerCase().slice(0, 3)];
    if (mon) add(m.index, iso(+m[3]!, mon, +m[2]!));
  }
  return hits.sort((a, b) => a.at - b.at);
}

/** Booking references (ABC123) and similar codes come right after words like these. */
const REFERENCE = /(booking|reservation|reserva|pnr|confirmation|confirma|reference|referência|code|código|boeking|buchung|order|ticket|bilhete)\W{0,20}$/i;

export function findNumbers(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]|[0-9][A-Z]|[A-Z]{3})\s?-?(\d{1,4})\b(?![:.,]\d)/g)) {
    if (NOT_AIRLINES.has(m[1]!)) continue;
    if (REFERENCE.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
    const n = cleanFlightNumber(m[1]! + m[2]!);
    if (n) hits.push({ at: m.index, value: n });
  }
  return hits;
}

/** BCBP (the text in a boarding-pass barcode): M1 + name (20) + E-ticket flag and booking reference (8) + AMS LIS KL 1234 + day of the year (213) → KL1234. */
export function fromBarcode(text: string, today = new Date()): { number: string; date: string | null }[] {
  const out: { number: string; date: string | null }[] = [];
  for (const m of text.matchAll(/M[1-4].{20}.{8}[A-Z]{3}[A-Z]{3}([A-Z0-9]{2}[A-Z ]?)\s*(\d{4,5}[A-Z ]?)\s*(\d{3})/g)) {
    const n = cleanFlightNumber(m[1]!.trim() + String(Number(m[2]!.trim().replace(/[A-Z ]$/, ""))));
    const day = Number(m[3]);
    if (!n || day < 1 || day > 366) continue;
    let date: string | null = null;
    for (const y of [today.getUTCFullYear(), today.getUTCFullYear() + 1, today.getUTCFullYear() - 1]) {
      const d = new Date(Date.UTC(y, 0, day));
      const s = d.toISOString().slice(0, 10);
      if (Math.abs(d.getTime() - today.getTime()) < 200 * 86400e3) { date = s; break; }
    }
    out.push({ number: n, date });
  }
  return out;
}

/** Flight number + date pairs: each number with the nearest date (preferring one after it); the most likely 8, by date. */
export function findFlights(raw: string, today = new Date()): { number: string; date: string | null }[] {
  return findFlightsScored(raw, today).map(({ number, date }) => ({ number, date }));
}

/** A score from findFlightsScored at or above this: a barcode, or a number with a date and a word like "flight"
 *  close by. Only these are trusted without a person picking them (automatic e-mail import). */
export const SURE_SCORE = 13;

/** findFlights with how sure each pair is (higher is surer; see SURE_SCORE). */
export function findFlightsScored(raw: string, today = new Date()): { number: string; date: string | null; score: number }[] {
  const text = raw.slice(0, MAX_TEXT);
  const found = new Map<string, { number: string; date: string | null; score: number }>();
  for (const b of fromBarcode(text, today)) found.set(`${b.number}|${b.date}`, { ...b, score: 1000 });
  const dates = findDates(text, today), numbers = findNumbers(text);
  const near = /flight|flug|vlucht|vol\b|vuelo|voo|volo/i;
  for (const n of numbers) {
    let best: Hit | null = null, bestDist = Infinity;
    for (const d of dates) {
      const dist = d.at >= n.at ? d.at - n.at : (n.at - d.at) * 1.5;
      if (dist < bestDist) { best = d; bestDist = dist; }
    }
    const date = best && bestDist < 400 ? best.value : null;
    const k = `${n.value}|${date}`;
    const context = text.slice(Math.max(0, n.at - 60), n.at + 20);
    const score = (date ? 10 : 0) + (near.test(context) ? 5 : 0) - Math.min(5, bestDist / 100);
    const prev = found.get(k);
    if (!prev || prev.score < score) found.set(k, { number: n.value, date, score });
  }
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, 8)
    .sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || b.score - a.score);
}
