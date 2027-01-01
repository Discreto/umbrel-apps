/** A made-up band for the chord tests: strummed chords with overtones, a bass, a sung melody and drums. */
import { RATE } from "../web/src/lib/detect-chords.js";
export interface Part { chord: number; seconds: number }
export function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }
export function play(parts: Part[], o: { seed?: number; voice?: number; drums?: number; bass?: number; tune?: number; beat?: number } = {}): Float32Array {
  const r = rng(o.seed ?? 1), beat = o.beat ?? 0.5, total = parts.reduce((a, p) => a + p.seconds, 0), out = new Float32Array(Math.ceil(total * RATE));
  const hz = (m: number) => 440 * 2 ** ((m - 69 + (o.tune ?? 0)) / 12);
  const tone = (at: number, len: number, m: number, gain: number, decay: number, soft: number, vibrato = 0) => {
    const from = Math.floor(at * RATE), n = Math.floor(len * RATE), f = hz(m), ph = Array.from({ length: 12 }, () => r() * 6.28);
    for (let i = 0; i < n && from + i < out.length; i++) {
      const s = i / RATE, env = Math.min(1, s * 80) * Math.exp(-s * decay) * Math.min(1, (n - i) / 200); let v = 0;
      for (let h = 1; h <= 12 && f * h < RATE / 2; h++) v += Math.sin(6.28318 * f * h * s + ph[h - 1]! + (vibrato ? h * vibrato * Math.sin(34 * s) : 0)) * soft ** (h - 1);
      out[from + i]! += v * env * gain;
    }
  };
  let at = 0;
  for (const p of parts) {
    const root = p.chord % 12, third = p.chord < 12 ? 4 : 3, notes = [0, third, 7, 12, 12 + third].map((i) => 48 + root + i - (root > 7 ? 12 : 0));
    for (let t = 0; t < p.seconds - 0.01; t += beat) {
      const len = Math.min(beat * 1.5, p.seconds - t);
      for (const [i, m] of notes.entries()) tone(at + t + i * 0.008, len, m + (r() < 0.15 ? 12 : 0), 0.12, 2.5, 0.62);
      tone(at + t, len, 36 + root - (root > 7 ? 12 : 0) + (Math.round(t / beat) % 4 === 2 ? 7 : 0), 0.3 * (o.bass ?? 1), 1.5, 0.5);
      if (o.drums) { const n = Math.floor(0.12 * RATE), f = Math.floor((at + t) * RATE); for (let i = 0; i < n && f + i < out.length; i++) out[f + i]! += (r() * 2 - 1) * o.drums * Math.exp(-i / 300); }
      if (o.voice) { const scale = [0, 2, third, 5, 7, 9]; tone(at + t, beat, 60 + root + scale[Math.floor(r() * scale.length)]! - (root > 7 ? 12 : 0), o.voice, 0.3, 0.7, 0.12); }
    }
    at += p.seconds;
  }
  return out;
}
/** The part of the time the right chord was found. */
export function right(parts: Part[], found: { from: number; to: number; chord: number }[]): number {
  let ok = 0, all = 0, at = 0;
  for (const p of parts) { for (let t = at + 0.05; t < at + p.seconds; t += 0.1) { all++; if (found.find((f) => t >= f.from && t < f.to)?.chord === p.chord) ok++; } at += p.seconds; }
  return ok / all;
}
