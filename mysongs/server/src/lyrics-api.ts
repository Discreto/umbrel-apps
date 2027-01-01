/**
 * Finding lyrics online: Spotify81 on RapidAPI, with the owner's own key (Settings → APIs). The host is fixed (no
 * SSRF surface) and redirects are refused, so the key goes nowhere else; every call has a timeout and a size cap;
 * answers are untrusted and reduced to plain, bounded text here [A01-4, A04-5, A05-4, A06-3]. Only what the person
 * types in the search box, or the id of the song they picked, is sent. Nothing is looked up by itself.
 */
import { deleteSetting, getSetting, setSetting, type DB } from "./db.js";
import { forgetShared, myKeysState, sharedKey, type OwnKeys } from "./mykeys/client.js";
import { decrypt, encrypt } from "./security/crypto.js";
import { HttpError } from "./security/http.js";
import { MAX_LINE, MAX_LINES } from "./shared/lyrics.js";

export const SPOTIFY81_HOST = "spotify81.p.rapidapi.com";
const SETTING = "spotify81_key";
const MAX_ANSWER = 2 * 1024 * 1024;
/** The service answers a search within about 20 seconds. */
const TIMEOUT_MS = 25_000;

export const KEY_SHAPE = /^[A-Za-z0-9]{30,80}$/;
export const TRACK_ID = /^[A-Za-z0-9]{22}$/;

export type LyricsFetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ status: number; text: string }>;
export interface Found { id: string; title: string; artist: string; durationMs: number | null }
/** at = ms from the start of the song; null when the service has the words without their times. */
export interface OnlineLine { at: number | null; words: string }

const badAnswer = () => new HttpError(502, "lyrics_bad_answer", "Spotify81 sent an answer this app can't read. Try again later.");

export const defaultLyricsFetch: LyricsFetch = async (url, init) => {
  const res = await fetch(url, { ...init, redirect: "error" });
  const reader = res.body?.getReader();
  if (!reader) return { status: res.status, text: "" };
  const dec = new TextDecoder();
  let text = "", size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { status: res.status, text: text + dec.decode() };
    size += value.byteLength;
    if (size > MAX_ANSWER) { await reader.cancel(); throw badAnswer(); }
    text += dec.decode(value, { stream: true });
  }
};

/** The key to use: the one from MyKeys, otherwise this app's own. */
export const lyricsKey = (db: DB, settingsKey: Buffer): string => sharedKey(db, settingsKey, "rapidapi") || ownLyricsKey(db, settingsKey);
/** What MyKeys may ask of this app's own key: read it to move it, and let go of it (mykeys/client.ts). */
export const ownKeys = (db: DB, settingsKey: Buffer): OwnKeys => ({ rapidapi: { read: () => ownLyricsKey(db, settingsKey), drop: () => deleteSetting(db, SETTING) } });
function ownLyricsKey(db: DB, settingsKey: Buffer): string {
  const s = getSetting(db, SETTING);
  if (!s) return "";
  try { return decrypt(settingsKey, s.value, `setting:${SETTING}`); } catch { return ""; }
}
export function saveLyricsKey(db: DB, settingsKey: Buffer, key: string | null): void {
  if (myKeysState(db).managed) throw new HttpError(409, "managed", "MyKeys looks after the keys now. Add or change them there.");
  forgetShared(db, "rapidapi");
  if (key === null) deleteSetting(db, SETTING);
  else setSetting(db, SETTING, encrypt(settingsKey, key, `setting:${SETTING}`), true);
}
/** What the page may know: whether a key is saved, and its last four characters. */
export function lyricsApiStatus(db: DB, settingsKey: Buffer) {
  const k = lyricsKey(db, settingsKey);
  return { spotify81: { keySet: !!k, keyHint: k ? `…${k.slice(-4)}` : "", ...(sharedKey(db, settingsKey, "rapidapi") ? { shared: true } : {}) } };
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
const ms = (v: unknown): number | null => { const n = typeof v === "string" && v.trim() ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 3_600_000 ? Math.round(n) : null; };

async function call(path: string, params: Record<string, string>, key: string, doFetch: LyricsFetch): Promise<{ status: number; body: Record<string, unknown> }> {
  let r: { status: number; text: string };
  try {
    r = await doFetch(`https://${SPOTIFY81_HOST}${path}?${new URLSearchParams(params)}`, { headers: { "x-rapidapi-key": key, "x-rapidapi-host": SPOTIFY81_HOST, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, "lyrics_unreachable", "Spotify81 can't be reached right now. Try again in a moment.");
  }
  if (r.status === 401 || r.status === 403) throw new HttpError(502, "lyrics_key", "RapidAPI refused the key, or it isn't subscribed to Spotify81. Check it in Settings → APIs.");
  if (r.status === 429) throw new HttpError(503, "lyrics_quota", "Your Spotify81 plan has no requests left for now. Try again later, or check your plan on RapidAPI.");
  if (r.status >= 500) throw new HttpError(502, "lyrics_unreachable", "Spotify81 can't be reached right now. Try again in a moment.");
  let body: unknown;
  try { body = JSON.parse(r.text); } catch { throw badAnswer(); }
  return { status: r.status, body: obj(body) };
}

export async function findSongs(q: string, key: string, doFetch: LyricsFetch): Promise<Found[]> {
  const { status, body } = await call("/search", { q, type: "tracks", limit: "10" }, key, doFetch);
  if (status !== 200 || !Array.isArray(body.tracks)) throw badAnswer();
  return body.tracks.slice(0, 10).flatMap((t) => {
    const d = obj(obj(t).data), id = text(d.id, 40), title = text(d.name, 150);
    if (!TRACK_ID.test(id) || !title) return [];
    const artist = list(obj(d.artists).items).map((a) => text(obj(obj(a).profile).name, 100)).filter(Boolean).join(", ").slice(0, 150);
    return [{ id, title, artist, durationMs: ms(obj(d.duration).totalMilliseconds) }];
  });
}

export async function getLyrics(id: string, key: string, doFetch: LyricsFetch): Promise<{ synced: boolean; lines: OnlineLine[] }> {
  const { status, body } = await call("/track_lyrics", { id }, key, doFetch);
  const none = () => new HttpError(404, "no_lyrics", "Spotify81 has no lyrics for this one. Try another version of the song.");
  // a song without lyrics is a 200 with error: true, or a 404
  if (status === 404 || body.error === true || body.code === "LYRICS_NOT_AVAILABLE") throw none();
  if (status !== 200 || !Array.isArray(body.lines)) throw badAnswer();
  const synced = body.syncType === "LINE_SYNCED" || body.syncType === "SYLLABLE_SYNCED";
  const lines = body.lines.slice(0, MAX_LINES).map((l) => ({ at: synced ? ms(obj(l).startTimeMs) : null, words: text(obj(l).words, MAX_LINE) }));
  if (!lines.some((l) => /[\p{L}\p{N}]/u.test(l.words))) throw none();
  return { synced, lines };
}
