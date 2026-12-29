/** Lyrics files → a song to add: LRC (timed lyrics), ChordPro (lyrics with chords) and plain text. Read in the
 *  browser; the server checks the result like anything typed. */
import { MAX_LINE, MAX_LINES, MAX_LYRICS, parseLyrics } from "@shared/lyrics";
import { clock, parseClock, type Mode } from "./timing";

export interface Imported { title: string; artist: string; lyrics: string; key: string; bpm: number | null; durationMs: number | null; timings: (number | null)[]; mode: Mode }
export const MAX_FILE = 200_000;
export const FILE_TYPES = ".txt,.lrc,.cho,.crd,.chopro,.chordpro,.pro,text/plain";

const clean = (s: string) => s.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
const short = (s: string, max = 150) => s.replace(/\s+/g, " ").trim().slice(0, max);
const cut = (lines: string[]) => lines.slice(0, MAX_LINES).map((l) => l.slice(0, MAX_LINE)).join("\n").slice(0, MAX_LYRICS).trimEnd();

/** "Artist - Title.txt" → both; anything else is the title. */
function fromName(file: string) {
  const base = file.replace(/\.[^.]+$/, "").replace(/_/g, " ");
  const at = base.indexOf(" - ");
  return at > 0 ? { artist: short(base.slice(0, at)), title: short(base.slice(at + 3)) } : { artist: "", title: short(base) };
}

const STAMP = /^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const TAG = /^\s*\[(ti|ar|length|offset|al|au|by|re|ve|la|#):([^\]]*)\]\s*$/i;
const CHORDPRO = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i;

function lrc(text: string, out: Imported): void {
  const rows: { at: number; words: string }[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const tag = TAG.exec(line);
    if (tag) {
      const v = tag[2]!.trim(), k = tag[1]!.toLowerCase();
      if (k === "ti" && v) out.title = short(v); else if (k === "ar" && v) out.artist = short(v);
      else if (k === "length") out.durationMs = parseClock(v); else if (k === "offset") offset = Number(v) || 0;
      continue;
    }
    const stamps: number[] = [];
    let rest = line, m: RegExpExecArray | null;
    while ((m = STAMP.exec(rest))) { stamps.push((Number(m[1]) * 60 + Number(m[2])) * 1000 + Number((m[3] ?? "").padEnd(3, "0"))); rest = rest.slice(m[0].length); }
    // word-by-word times (<00:12.30>) aren't used
    for (const at of stamps) rows.push({ at: Math.max(0, at - offset), words: rest.replace(/<\d{1,3}:\d{2}[.:]\d{1,3}>/g, "").trim() });
  }
  rows.sort((a, b) => a.at - b.at);
  out.lyrics = cut(rows.map((r) => r.words));
  out.timings = parseLyrics(out.lyrics).flatMap((i) => (i.kind === "line" ? [rows[i.row]!.at] : []));
  if (out.timings.length) out.mode = "learned";
  if (out.durationMs !== null && out.durationMs < 1000) out.durationMs = null;
}

function chordPro(text: string, out: Imported): void {
  const lines: string[] = [];
  const parts: Record<string, string> = { soc: "Chorus", start_of_chorus: "Chorus", chorus: "Chorus", sov: "Verse", start_of_verse: "Verse", sob: "Bridge", start_of_bridge: "Bridge" };
  for (const line of text.split("\n")) {
    if (line.startsWith("#")) continue;
    const m = CHORDPRO.exec(line);
    if (!m) { lines.push(line); continue; }
    const k = m[1]!.toLowerCase(), v = m[2] ?? "";
    if ((k === "title" || k === "t") && v) out.title = short(v);
    else if ((k === "artist" || ((k === "subtitle" || k === "st") && !out.artist)) && v) out.artist = short(v);
    else if (k === "key") out.key = short(v, 12);
    else if (k === "tempo") { const n = Math.round(Number(v)); if (n >= 20 && n <= 400) out.bpm = n; }
    else if (k === "duration") out.durationMs = parseClock(v);
    else if (parts[k]) lines.push(`[${short(v, 40).replace(/[\[\]]/g, "") || parts[k]}]`);
    else if ((k === "comment" || k === "c" || k === "ci") && v) lines.push(`[${short(v, 60).replace(/[\[\]]/g, "")}]`);
    else if (k.startsWith("eo") || k.startsWith("end_of")) lines.push("");
  }
  out.lyrics = cut(lines).replace(/^\n+/, "");
  if (out.durationMs !== null && out.durationMs < 1000) out.durationMs = null;
}

export function importText(fileName: string, raw: string): Imported {
  const text = clean(raw);
  const out: Imported = { ...fromName(fileName), lyrics: "", key: "", bpm: null, durationMs: null, timings: [], mode: "steady" };
  const lines = text.split("\n");
  if (lines.some((l) => STAMP.test(l) && !/^\s*\[\d{1,3}:\d{2}\]\s*$/.test(l))) lrc(text, out);
  else if (lines.some((l) => CHORDPRO.test(l))) chordPro(text, out);
  else out.lyrics = cut(lines).replace(/^\n+/, "");
  if (!out.title) out.title = short(fileName) || "Untitled";
  return out;
}

export async function importFile(f: File): Promise<Imported> {
  if (f.size > MAX_FILE) throw new Error("too_large");
  const bytes = await f.arrayBuffer();
  let text: string;
  // older lyrics files are often Windows-1252: "refrão" must not become "refr�o"
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1252").decode(bytes); }
  return importText(f.name, text);
}

export interface OnlineLine { at: number | null; words: string }
/** A silence this long, before the first line or between two, is written as a break so the stage counts it down. */
const QUIET_MS = 6000;

/** Lyrics found online → a song to add. "♪" and empty lines are the parts without singing. */
export function fromOnline(track: { title: string; artist: string; durationMs: number | null }, found: OnlineLine[]): Imported {
  const out: Imported = { title: short(track.title), artist: short(track.artist), lyrics: "", key: "", bpm: null, durationMs: track.durationMs !== null && track.durationMs >= 1000 ? track.durationMs : null, timings: [], mode: "steady" };
  const rows: OnlineLine[] = [];
  const quiet = (from: number | null, to: number | null, name: string) => {
    if (from !== null && to !== null && to - from >= QUIET_MS) rows.push({ at: null, words: "" }, { at: null, words: `[${name} ${clock(to - from)}]` }, { at: null, words: "" });
    else if (rows.length && rows.at(-1)!.words) rows.push({ at: null, words: "" });
  };
  let silentFrom: number | null = 0, silent = true, sung = false;
  for (const l of found) {
    const words = clean(l.words).replace(/[♪♫♬]/g, "").trim();
    if (!words) { if (!silent) { silent = true; silentFrom = l.at; } continue; }
    if (silent) quiet(silentFrom, l.at, sung ? "Instrumental" : "Intro");
    rows.push({ at: l.at, words });
    silent = false; sung = true;
  }
  while (rows.length && !rows[0]!.words) rows.shift();
  out.lyrics = cut(rows.map((r) => r.words));
  const at = parseLyrics(out.lyrics).flatMap((i) => (i.kind === "line" ? [rows[i.row]!.at] : []));
  // times that go backwards can't be used: those lines are filled in between their neighbours
  let last = 0;
  const times = at.map((x) => (x === null || x < last ? null : (last = x)));
  if (times.some((x) => x !== null)) { out.timings = times; out.mode = "learned"; }
  return out;
}
