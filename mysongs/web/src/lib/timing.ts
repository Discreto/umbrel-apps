/**
 * When each line comes, worked out once per song, so the stage only has to look at the clock.
 * Learned: the taught start of every line; a gap much longer than the song's usual one is a break to count down.
 * Steady: from the song's length (longer lines get more of it), or from lines per minute.
 * By hand: no times at all.
 */
import { parseLyrics, type Item } from "@shared/lyrics";

export type Mode = "learned" | "steady" | "hand";
export interface Timed { lyrics: string; mode: Mode; timings: (number | null)[]; durationMs: number | null; lpm: number | null }
export interface Plan {
  mode: Mode;
  /** start of each sung line, ms from the start of the song; empty when by hand */
  starts: number[];
  /** until when a line is being sung; after it, a countdown to the next line when `waits` says so */
  until: number[];
  /** waits[i]: count down before line i (0 = the intro) */
  waits: boolean[];
  end: number;
}
export interface Position { index: number; /** ms until the next line, while counting down */ wait: number | null; /** how long this countdown is in all */ waitTotal: number }

const DEFAULT_LPM = 15;
const LEAD_IN = 3000;
const BREAK_MS = 8000;
/** Shorter waits than this aren't worth a countdown. */
const MIN_WAIT = 3000;

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)]! : 4000; };

/** Lines without a time get one between their neighbours. */
export function fillTimings(timings: (number | null)[], usual: number): number[] {
  const out = [...timings];
  const known = out.flatMap((t, i) => (t === null ? [] : [i]));
  if (!known.length) return [];
  const first = known[0]!, last = known[known.length - 1]!;
  const step = first ? Math.min(usual, out[first]! / (first + 1)) : 0;
  for (let i = first - 1; i >= 0; i--) out[i] = Math.round(out[first]! - step * (first - i));
  for (let k = 0; k + 1 < known.length; k++) {
    const a = known[k]!, b = known[k + 1]!;
    for (let i = a + 1; i < b; i++) out[i] = Math.round(out[a]! + ((out[b]! - out[a]!) * (i - a)) / (b - a));
  }
  for (let i = last + 1; i < out.length; i++) out[i] = Math.round(out[last]! + usual * (i - last));
  return out as number[];
}

export function modeOf(song: Timed): Mode {
  return song.mode === "learned" && !song.timings.some((t) => t !== null) ? "steady" : song.mode;
}

export function makePlan(song: Timed, items: Item[] = parseLyrics(song.lyrics), mode: Mode = modeOf(song)): Plan {
  const lines = items.filter((i) => i.kind === "line");
  const n = lines.length;
  if (mode === "learned" && !song.timings.some((t) => t !== null)) mode = "steady";
  if (mode === "hand" || !n) return { mode: "hand", starts: [], until: [], waits: [], end: 0 };
  // breaks written in the lyrics, by the line that comes after them
  const breaks = new Map<number, number | null>();
  let next = 0;
  for (const i of items) {
    if (i.kind === "line") next = i.index + 1;
    else if (i.kind === "break") breaks.set(next, breaks.has(next) ? (breaks.get(next) ?? BREAK_MS) + (i.ms ?? BREAK_MS) : i.ms);
  }

  if (mode === "learned") {
    const raw = song.timings.slice(0, n);
    const gaps = raw.flatMap((t, i) => (i && t !== null && raw[i - 1] != null ? [t - raw[i - 1]!] : []));
    const usual = Math.min(8000, Math.max(1500, median(gaps)));
    const starts = fillTimings(Array.from({ length: n }, (_, i) => raw[i] ?? null), usual);
    const until: number[] = [], waits = [starts[0]! >= MIN_WAIT];
    for (let i = 0; i < n; i++) {
      const to = i + 1 < n ? starts[i + 1]! : Infinity, gap = to - starts[i]!;
      const long = i + 1 < n && (breaks.has(i + 1) || gap > Math.max(usual * 2.2, 8000));
      const sung = long ? Math.min(gap, usual * 1.3) : gap;
      const wait = long && gap - sung >= MIN_WAIT;
      until.push(wait ? Math.round(starts[i]! + sung) : i + 1 < n ? to : starts[i]! + usual * 2);
      if (i + 1 < n) waits.push(wait);
    }
    return { mode, starts, until, waits, end: song.durationMs && song.durationMs > starts[n - 1]! ? song.durationMs : starts[n - 1]! + usual * 2 };
  }

  const pause = (i: number) => (breaks.has(i) ? breaks.get(i) ?? BREAK_MS : 0);
  const intro = Math.max(LEAD_IN, pause(0));
  let lengths: number[];
  if (song.lpm || !song.durationMs) lengths = lines.map(() => 60_000 / (song.lpm ?? DEFAULT_LPM));
  else {
    let quiet = intro;
    for (let i = 1; i <= n; i++) quiet += pause(i);
    // a short line still takes a breath: 12 characters' worth on top of its own
    const weights = lines.map((l) => 12 + l.text.length), sum = weights.reduce((a, b) => a + b, 0);
    const singing = Math.max(n * 1000, song.durationMs - quiet);
    lengths = weights.map((w) => (singing * w) / sum);
  }
  const starts: number[] = [], until: number[] = [], waits: boolean[] = [];
  let at = 0;
  for (let i = 0; i < n; i++) {
    const p = i ? pause(i) : intro;
    waits.push(p >= MIN_WAIT);
    at += p;
    starts.push(Math.round(at));
    at += lengths[i]!;
    until.push(Math.round(at));
  }
  // a short break isn't counted down: its line simply stays a little longer
  for (let i = 0; i + 1 < n; i++) if (!waits[i + 1]) until[i] = starts[i + 1]!;
  return { mode: "steady", starts, until, waits, end: Math.round(at + pause(n) + 4000) };
}

export function positionAt(plan: Plan, t: number): Position {
  const { starts, until, waits } = plan;
  let lo = 0, hi = starts.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid]! <= t) lo = mid + 1; else hi = mid; }
  const index = lo - 1;
  const from = index < 0 ? 0 : until[index]!;
  const to = starts[index + 1];
  if (to !== undefined && waits[index + 1] && t >= from) return { index, wait: to - t, waitTotal: to - from };
  return { index, wait: null, waitTotal: 0 };
}

/** 83_000 → "1:23". */
export const clock = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
/** 83_400 → "1:23.4", for correcting one line's time. */
export const fine = (ms: number) => { const d = Math.round(ms / 100); return `${Math.floor(d / 600)}:${String(Math.floor(d / 10) % 60).padStart(2, "0")}.${d % 10}`; };
/** "3:45", "3:45.5" or "225" → ms; null when it isn't a time. */
export function parseClock(text: string): number | null {
  const m = /^(?:(\d{1,2}):)?(\d{1,4})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!m || (m[1] !== undefined && Number(m[2]) > 59)) return null;
  return (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000 + Number((m[3] ?? "").padEnd(3, "0"));
}
