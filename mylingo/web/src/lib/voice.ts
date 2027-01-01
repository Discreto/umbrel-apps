/**
 * Speaking and listening. Reading aloud uses the device's own voices. Speaking is recorded here and sent as a small WAV
 * when the AI can listen (Gemini); otherwise the browser's own speech recognition writes it down.
 * Browsers give the microphone only to https pages.
 */
import { useEffect, useState } from "react";
import { t } from "./i18n";

export interface VoiceSettings { /** read the AI's lines aloud by itself */ auto: boolean; /** how fast */ rate: number; /** send what was said without checking it first */ direct: boolean }
const KEY = "mylingo-voice";
export function readVoice(): VoiceSettings {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<VoiceSettings>; return { auto: v.auto !== false, rate: v.rate === 0.7 || v.rate === 0.85 ? v.rate : 1, direct: v.direct === true }; }
  catch { return { auto: true, rate: 1, direct: false }; }
}
export function saveVoice(v: VoiceSettings) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } }

const synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
/** The best voice on this device for a language: the right country first, then the natural-sounding ones. */
export function pickVoice(locale: string): SpeechSynthesisVoice | null {
  const lang = locale.slice(0, 2);
  const score = (v: SpeechSynthesisVoice) => (v.lang.replace("_", "-").toLowerCase() === locale.toLowerCase() ? 4 : 0) + (/natural|premium|enhanced|google|siri/i.test(v.name) ? 2 : 0) + (v.default ? 1 : 0);
  return (synth?.getVoices() ?? []).filter((v) => v.lang.toLowerCase().startsWith(lang)).sort((a, b) => score(b) - score(a))[0] ?? null;
}
/** Whether this device has a voice for the language (voices load a moment after the page). */
export function useVoice(locale: string): boolean {
  const [has, setHas] = useState(() => !!pickVoice(locale));
  useEffect(() => { const look = () => setHas(!!pickVoice(locale)); look(); synth?.addEventListener?.("voiceschanged", look); return () => synth?.removeEventListener?.("voiceschanged", look); }, [locale]);
  return has;
}
export function speak(text: string, locale: string, rate: number) {
  const voice = pickVoice(locale);
  // without a voice for the language another one would read it: worse than silence
  if (!synth || !voice) return;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice; u.lang = voice.lang; u.rate = rate;
  synth.speak(u);
}
export const hush = () => synth?.cancel();

// ---- speaking

interface Recognition { lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null; start(): void; stop(): void; abort(): void }
const RecognitionClass = typeof window === "undefined" ? undefined : ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as (new () => Recognition) | undefined;
const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

/** "" when speaking works here, otherwise why it doesn't. */
export function cannotSpeak(aiListens: boolean): string {
  if (!window.isSecureContext) return t("Speaking needs the app's https address (Settings → Public address).");
  if (aiListens ? !canRecord() : !RecognitionClass) return aiListens ? t("This browser can't record sound.") : t("This browser can't turn speech into text. Chrome, Edge and Safari can, or choose Gemini in Settings → AI.");
  return "";
}

/** Speech that is going on: stop() ends it and gives what was said; cancel() throws it away. */
export interface Speaking<T> { stop: () => void; cancel: () => void; done: Promise<T | null> }
const denied = () => new Error(t("The microphone isn't allowed. Allow it for this page in your browser, then try again."));
export const MAX_SECONDS = 55;

export async function record(): Promise<Speaking<Blob>> {
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); } catch { throw denied(); }
  const rec = new MediaRecorder(stream), parts: Blob[] = [];
  let dropped = false;
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const done = new Promise<Blob | null>((ok, no) => {
    rec.onstop = () => { clearTimeout(timer); stream.getTracks().forEach((x) => x.stop()); if (dropped) ok(null); else toWav(new Blob(parts, { type: rec.mimeType })).then(ok, () => no(new Error(t("This recording can't be used. Try again.")))); };
  });
  const stop = () => { if (rec.state !== "inactive") rec.stop(); };
  const timer = setTimeout(stop, MAX_SECONDS * 1000);
  rec.start();
  return { stop, cancel: () => { dropped = true; stop(); }, done };
}

/** Any recording the browser made, as 16 kHz mono 16-bit WAV. */
async function toWav(b: Blob): Promise<Blob> {
  const ctx = new AudioContext();
  let sound: AudioBuffer;
  try { sound = await ctx.decodeAudioData(await b.arrayBuffer()); } finally { void ctx.close(); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.min(Math.ceil(sound.duration * 16_000), 60 * 16_000)), 16_000), src = off.createBufferSource();
  src.buffer = sound; src.connect(off.destination); src.start();
  return encodeWav((await off.startRendering()).getChannelData(0));
}
export function encodeWav(x: Float32Array): Blob {
  const v = new DataView(new ArrayBuffer(44 + x.length * 2)), text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  text(0, "RIFF"); v.setUint32(4, 36 + x.length * 2, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16_000, true); v.setUint32(28, 32_000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) { const s = Math.max(-1, Math.min(1, x[i]!)); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([v.buffer], { type: "audio/wav" });
}

/** The browser's own speech recognition; it stops by itself after a silence too. */
export function recognise(locale: string): Speaking<string> {
  const r = new RecognitionClass!();
  let heard = "", dropped = false, failed: Error | null = null;
  r.lang = locale; r.interimResults = false; r.continuous = false;
  r.onresult = (e) => { heard = Array.from(e.results, (x) => x[0]?.transcript ?? "").join(" ").trim(); };
  r.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") failed = denied(); else if (e.error === "network") failed = new Error(t("The browser's speech recognition can't be reached.")); };
  const done = new Promise<string | null>((ok, no) => { r.onend = () => { if (dropped) ok(null); else if (failed) no(failed); else if (!heard) no(new Error(t("I didn't hear anything. Try again, a little closer to the microphone."))); else ok(heard); }; });
  r.start();
  return { stop: () => r.stop(), cancel: () => { dropped = true; r.abort(); }, done };
}
