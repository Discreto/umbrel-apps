/**
 * Listens for the chords in a recording, on this device. Each moment's sound is taken apart into notes (a note
 * also sounds at its overtones, which would otherwise look like other chords), the notes are compared with every
 * major and minor chord, and the most likely path through the song is chosen, in which chords last a while
 * and mostly belong to the song's key. Meant to be corrected: it hears major and minor only, and a loud voice or a distorted guitar misleads it.
 */
export interface Found { /** seconds */ from: number; to: number; /** 0-11 major from C, 12-23 minor from C, -1 none */ chord: number }

export const RATE = 11025;
const SIZE = 8192, HOP = 1024;
const LOW = 31, NOTES = 66, BANDS = 84; // notes G1 up to C7, and room for their overtones
const KINDS = 24;

/** In place, radix 2; `re` and `im` have SIZE values. */
function makeFft(n: number) {
  const bits = Math.log2(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n); }
  for (let i = 0; i < n; i++) rev[i] = (rev[i >> 1]! >> 1) | ((i & 1) << (bits - 1));
  return (re: Float64Array, im: Float64Array) => {
    for (let i = 0; i < n; i++) { const j = rev[i]!; if (j > i) { const a = re[i]!, b = im[i]!; re[i] = re[j]!; im[i] = im[j]!; re[j] = a; im[j] = b; } }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1, step = n / len;
      for (let i = 0; i < n; i += len) for (let k = 0; k < half; k++) {
        const c = cos[k * step]!, s = sin[k * step]!, a = i + k, b = a + half;
        const x = re[b]! * c - im[b]! * s, y = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - x; im[b] = im[a]! - y; re[a] = re[a]! + x; im[a] = im[a]! + y;
      }
    }
  };
}

/** Loudness per frequency, every HOP samples. */
function spectra(sound: Float32Array, onFrame: (mag: Float64Array, i: number) => void): number {
  const fft = makeFft(SIZE), re = new Float64Array(SIZE), im = new Float64Array(SIZE), mag = new Float64Array(SIZE / 2);
  const win = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const frames = Math.max(1, Math.ceil(sound.length / HOP));
  // sound has no imaginary part, so two moments fit in one transform and are told apart after it
  for (let f = 0; f < frames; f += 2) {
    const at = f * HOP - SIZE / 2;
    for (let i = 0; i < SIZE; i++) { re[i] = (sound[at + i] ?? 0) * win[i]!; im[i] = (sound[at + HOP + i] ?? 0) * win[i]!; }
    fft(re, im);
    for (let i = 1; i < SIZE / 2; i++) mag[i] = Math.hypot(re[i]! + re[SIZE - i]!, im[i]! - im[SIZE - i]!) / 2;
    onFrame(mag, f);
    if (f + 1 >= frames) break;
    for (let i = 1; i < SIZE / 2; i++) mag[i] = Math.hypot(im[i]! + im[SIZE - i]!, re[i]! - re[SIZE - i]!) / 2;
    onFrame(mag, f + 1);
  }
  return frames;
}
const midi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** How far the recording is from A = 440 Hz, in semitones (-0.5 to 0.5). Not every record is in tune with a piano. */
function tuning(sound: Float32Array): number {
  let x = 0, y = 0;
  // every eighth of a minute or so says enough
  const few = new Float32Array(Math.min(sound.length, RATE * 60)), jump = Math.max(1, Math.floor(sound.length / few.length));
  for (let b = 0, size = RATE * 2; b * size < few.length; b++) few.set(sound.subarray(b * size * jump, Math.min(sound.length, b * size * jump + Math.min(size, few.length - b * size))), b * size);
  spectra(few, (mag) => {
    for (let i = Math.round((200 * SIZE) / RATE); i < (1500 * SIZE) / RATE; i++) {
      const a = mag[i - 1]!, b = mag[i]!, c = mag[i + 1]!;
      if (b <= a || b < c) continue;
      const d = midi(((i + (0.5 * (a - c)) / (a - 2 * b + c || 1)) * RATE) / SIZE) * 2 * Math.PI;
      x += b * Math.cos(d); y += b * Math.sin(d);
    }
  });
  return Math.atan2(y, x) / (2 * Math.PI);
}

/** Per moment, how much of each of the 12 notes sounds in the bass and above it. */
function chroma(sound: Float32Array, progress: (part: number) => void) {
  const off = tuning(sound);
  const edges = Array.from({ length: BANDS }, (_, p) => [Math.floor((hz(LOW + p + off - 0.45) * SIZE) / RATE), Math.ceil((hz(LOW + p + off + 0.45) * SIZE) / RATE)] as const);
  // what one note sounds like: itself and its overtones, each weaker than the one before
  const tones = Array.from({ length: NOTES }, (_, p) => { const t: [number, number][] = []; for (let h = 1; h <= 10; h++) { const b = Math.round(p + 12 * Math.log2(h)); if (b < BANDS) t.push([b, 0.7 ** (h - 1)]); } return t; });
  const high: Float64Array[] = [], low: Float64Array[] = [], loud: number[] = [];
  const total = Math.ceil(sound.length / HOP), x = new Float64Array(BANDS), fit = new Float64Array(BANDS), n = new Float64Array(NOTES);
  spectra(sound, (mag, f) => {
    let power = 0;
    for (let p = 0; p < BANDS; p++) { let m = 0; for (let i = edges[p]![0]; i <= edges[p]![1] && i < mag.length; i++) m = Math.max(m, mag[i]!); x[p] = m; power += m; }
    loud.push(power);
    // even out the recording's own colour, so a loud bass doesn't drown the rest; the square root tames peaks
    for (let p = 0; p < BANDS; p++) { let s = 0, c = 0; for (let q = Math.max(0, p - 9); q <= Math.min(BANDS - 1, p + 9); q++) { s += x[q]!; c++; } fit[p] = s / c; }
    for (let p = 0; p < BANDS; p++) x[p] = Math.sqrt(Math.max(0, x[p]! - 0.5 * fit[p]!) / (fit[p]! + 1e-9 + power * 1e-4));
    // which notes, each with its overtones, add up to this sound (non-negative least squares, multiplicative steps)
    n.fill(0.1);
    for (let round = 0; round < 20; round++) {
      fit.fill(1e-9);
      for (let p = 0; p < NOTES; p++) for (const [b, w] of tones[p]!) fit[b]! += n[p]! * w;
      for (let p = 0; p < NOTES; p++) { let up = 0, down = 1e-9; for (const [b, w] of tones[p]!) { up += x[b]! * w; down += fit[b]! * w; } n[p]! *= up / down; }
    }
    const hi = new Float64Array(12), lo = new Float64Array(12);
    for (let p = 0; p < NOTES; p++) {
      const m = LOW + p, pc = m % 12;
      hi[pc]! += n[p]! * Math.min(1, Math.max(0, (m - 44) / 8)) * Math.min(1, Math.max(0, (92 - m) / 16));
      lo[pc]! += n[p]! * Math.min(1, Math.max(0, (55 - m) / 7));
    }
    high.push(hi); low.push(lo);
    if (f % 64 === 0) progress(f / total);
  });
  return { high, low, loud };
}

const unit = (v: Float64Array) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return v.map((x) => x / s); };
const holds = (c: number) => [c % 12, (c + (c < 12 ? 4 : 3)) % 12, (c + 7) % 12];
const KEY_NOTES = [0, 2, 4, 5, 7, 9, 11];

export function detectChords(sound: Float32Array, progress: (part: number) => void = () => undefined): Found[] {
  const { high, low, loud } = chroma(sound, progress);
  const T = high.length, loudest = [...loud].sort((a, b) => a - b)[Math.floor(T * 0.9)] ?? 0;
  const like: Float64Array[] = high.map((_, t) => {
    // a moment is heard together with the ones just around it
    const h = new Float64Array(12), l = new Float64Array(12);
    for (let d = -2; d <= 2; d++) for (let i = 0; i < 12; i++) { h[i]! += high[t + d]?.[i] ?? 0; l[i]! += low[t + d]?.[i] ?? 0; }
    const u = unit(h), b = unit(l), out = new Float64Array(KINDS + 1);
    for (let c = 0; c < KINDS; c++) {
      const [r, third, fifth] = holds(c) as [number, number, number];
      const other = (r + (c < 12 ? 3 : 4)) % 12; // the third of the other kind speaks against it
      out[c] = (u[r]! + u[third]! + 0.9 * u[fifth]! - 0.35 * u[other]!) / 1.68 + 0.45 * b[r]! + 0.08 * b[fifth]! + 0.06 * b[third]!;
    }
    out[KINDS] = loud[t]! < loudest * 0.03 ? 3 : 0.62;
    return out;
  });
  const first = path(like, null);
  const key = likelyKey(first);
  const found = path(like, key);
  const out: Found[] = [];
  for (let t = 0; t < T; t++) {
    const c = found[t] === KINDS ? -1 : found[t]!, last = out[out.length - 1];
    if (last && last.chord === c) last.to = ((t + 1) * HOP) / RATE;
    else out.push({ from: (t * HOP) / RATE, to: ((t + 1) * HOP) / RATE, chord: c });
  }
  progress(1);
  return out;
}

/** The most likely chord at every moment when a change costs something (Viterbi). */
function path(like: Float64Array[], key: number | null): number[] {
  const S = KINDS + 1, T = like.length, SHARPNESS = 6, CHANGE = 9;
  const scale = key === null ? null : new Set(KEY_NOTES.map((i) => (i + key) % 12));
  const extra = Array.from({ length: S }, (_, c) => { if (!scale || c === KINDS) return 0; const out = holds(c).filter((n) => !scale.has(n)).length; return out === 0 ? 0.04 : -0.04 * out; });
  let score = Float64Array.from({ length: S }, (_, c) => SHARPNESS * (like[0]![c]! + extra[c]!));
  const from: Uint8Array[] = [];
  for (let t = 1; t < T; t++) {
    let best = 0;
    for (let c = 1; c < S; c++) if (score[c]! > score[best]!) best = c;
    const next = new Float64Array(S), f = new Uint8Array(S);
    for (let c = 0; c < S; c++) {
      const stay = score[c]!, move = score[best]! - CHANGE;
      f[c] = stay >= move ? c : best;
      next[c] = Math.max(stay, move) + SHARPNESS * (like[t]![c]! + extra[c]!);
    }
    score = next; from.push(f);
  }
  const out = new Array<number>(T);
  let c = score.indexOf(Math.max(...score));
  for (let t = T - 1; t >= 0; t--) { out[t] = c; if (t) c = from[t - 1]![c]!; }
  return out;
}
/** The major key (0 = C; a minor key shares its notes) most of the time spent on chords belongs to. */
function likelyKey(chords: number[]): number | null {
  const time = new Float64Array(KINDS);
  for (const c of chords) if (c < KINDS) time[c]!++;
  let best: number | null = null, top = 0;
  for (let k = 0; k < 12; k++) {
    const scale = new Set(KEY_NOTES.map((i) => (i + k) % 12));
    let s = 0;
    for (let c = 0; c < KINDS; c++) s += time[c]! * (holds(c).every((n) => scale.has(n)) ? 1 : 0);
    if (s > top) { top = s; best = k; }
  }
  return best;
}
