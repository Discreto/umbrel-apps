/**
 * Setlists and songs kept on this device for singing without internet (IndexedDB): setlists chosen one by one, or
 * everything (Settings → Without internet). They open without signing in, on purpose:
 * a session that expires at the venue must not close the lyrics. Signing out removes them, and so does someone
 * else signing in on this browser (docs/security/threat-model.md).
 */
import { useEffect, useState } from "react";
import { INSTRUMENTS, type Instrument } from "./instruments";
import { audioUrl, getSong, getStage, listSetlists, listSongs, type Song, type StageSet } from "./songs";
import { inStep } from "./in-step";

/** What goes along with the lyrics: the songs' own sound files, and the chords for some instruments. */
export interface Parts { audio: boolean; instruments: Instrument[] }
export const ALL_PARTS: Parts = { audio: true, instruments: [...INSTRUMENTS] };
/** Kept before there was a choice: lyrics with their chords. */
const OLD_PARTS: Parts = { audio: false, instruments: [...INSTRUMENTS] };
export const partsOf = (x: { parts?: Parts } | null | undefined): Parts => x?.parts ?? OLD_PARTS;
export interface Download { id: string; user: string; savedAt: number; set: StageSet; parts?: Parts }
interface Keep { id: "keep"; user: string; parts?: Parts }
/** A song's sound file, by the id it has on the server: a new file gets a new id. */
interface KeptAudio { id: string; user: string; file: Blob }
/** A song kept with "keep everything", to sing on its own. */
export interface KeptSong { id: string; user: string; song: Song }
const EVENT = "downloads-changed";

const STORES = ["setlists", "songs", "settings", "audio"] as const;
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("mysongs", 3);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: "id" }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, store: (typeof STORES)[number] = "setlists"): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
const changed = () => window.dispatchEvent(new Event(EVENT));

/** Offline storage only exists on a secure address (https, or this machine itself). */
export const canDownload = () => window.isSecureContext && "serviceWorker" in navigator && "indexedDB" in window;
export const listDownloads = (): Promise<Download[]> => run<Download[]>("readonly", (s) => s.getAll()).catch(() => []);
export const getDownload = (id: string): Promise<Download | undefined> => run<Download | undefined>("readonly", (s) => s.get(id)).catch(() => undefined);
/** Without `parts`, what was chosen for it before stays. */
export async function putDownload(user: string, set: StageSet, parts?: Parts) {
  const kept = parts ?? partsOf(await getDownload(set.id));
  await run("readwrite", (s) => s.put({ id: set.id, user, savedAt: Date.now(), set, parts: kept } satisfies Download)); changed();
}
export async function removeDownload(id: string) { await run("readwrite", (s) => s.delete(id)); changed(); await keepAudio().catch(() => 0); }
/** Everything on this device, and the choice to keep it. */
export async function clearDownloads() {
  await all((s) => { for (const x of Object.values(s)) x.clear(); }).catch(() => undefined);
  changed();
}
/** One transaction over all stores: everything in it happens, or nothing. */
async function all(fn: (s: Record<(typeof STORES)[number], IDBObjectStore>) => void): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([...STORES], "readwrite");
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
      fn({ setlists: tx.objectStore("setlists"), songs: tx.objectStore("songs"), settings: tx.objectStore("settings"), audio: tx.objectStore("audio") });
    });
  } finally { db.close(); }
}

export const listKeptSongs = (): Promise<KeptSong[]> => run<KeptSong[]>("readonly", (s) => s.getAll(), "songs").catch(() => []);
/** Who chose to keep everything on this device (null = nobody). */
const keep = () => run<Keep | undefined>("readonly", (s) => s.get("keep"), "settings").catch(() => undefined);
export const keptFor = (): Promise<string | null> => keep().then((x) => x?.user ?? null);
export const keptParts = (): Promise<Parts> => keep().then(partsOf);
export async function startKeeping(user: string, parts: Parts) { await run("readwrite", (s) => s.put({ id: "keep", user, parts } satisfies Keep), "settings"); changed(); }

// ---- sound files
export const getAudio = (id: string): Promise<Blob | undefined> => run<KeptAudio | undefined>("readonly", (s) => s.get(id), "audio").then((x) => x?.file, () => undefined);
/** Which files belong on this device (file id to song id), and whose they are. */
function wantedAudio(sets: Download[], songs: KeptSong[], k: Keep | undefined): Map<string, { song: string; user: string }> {
  const want = new Map<string, { song: string; user: string }>();
  const add = (s: Song | null, user: string) => { if (s?.audio) want.set(s.audio.id, { song: s.id, user }); };
  for (const d of sets) if (partsOf(d).audio) for (const i of d.set.items) add(i.song, d.user);
  if (k && partsOf(k).audio) for (const x of songs) add(x.song, x.user);
  return want;
}
let turn: Promise<unknown> = Promise.resolve();
/** Brings the sound files on this device in step with what is kept: removes what nothing needs, fetches what is
 *  missing. One run at a time. Returns how many couldn't be fetched; those are tried again at the next renewal. */
export function keepAudio(progress: (done: number, all: number) => void = () => undefined): Promise<number> {
  const go = async () => {
    const want = wantedAudio(await listDownloads(), await listKeptSongs(), await keep());
    const have = new Set((await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys(), "audio")).map(String));
    for (const id of have) if (!want.has(id)) await run("readwrite", (s) => s.delete(id), "audio");
    const missing = [...want].filter(([id]) => !have.has(id));
    let failed = 0;
    for (const [n, [id, { song, user }]] of missing.entries()) {
      progress(n, missing.length);
      try {
        const r = await fetch(audioUrl(song), { credentials: "same-origin" });
        if (!r.ok) throw new Error(String(r.status));
        const file = await r.blob();
        // signing out or removing the download while it came in wins: looked at again in the same transaction
        await all((s) => {
          const sets = s.setlists.getAll(), songs = s.songs.getAll(), k = s.settings.get("keep");
          k.onsuccess = () => { if (wantedAudio(sets.result as Download[], songs.result as KeptSong[], k.result as Keep | undefined).get(id)?.user === user) s.audio.put({ id, user, file } satisfies KeptAudio); };
        });
      } catch { failed++; }
    }
    if (missing.length || have.size > want.size) changed();
    return failed;
  };
  const mine = turn.then(go, go);
  turn = mine.catch(() => undefined);
  return mine;
}

/** Reads all setlists and the new and changed songs, and puts them in the place of what was kept, if this person still
 *  wants that when it is done (signing out meanwhile wins). Any failure leaves the older copies as they are. */
export async function renewAll(user: string, progress?: (done: number, all: number) => void): Promise<number> {
  // one setlist at a time may still miss a sound file from an earlier, interrupted download
  if ((await keptFor()) !== user) return keepAudio(progress);
  const had = new Map((await listKeptSongs()).filter((x) => x.user === user).map((x) => [x.id, x.song]));
  const songs = await inStep(await listSongs(), had, async (s) => (await getSong(s.id)).song);
  const sets = await inStep((await listSetlists()).map((l) => ({ id: l.id, updatedAt: l.updatedAt })), new Map<string, StageSet>(), (l) => getStage(l.id));
  const savedAt = Date.now();
  await all((s) => {
    const r = s.settings.get("keep");
    r.onsuccess = () => {
      const k = r.result as Keep | undefined;
      if (k?.user !== user) return;
      s.songs.clear(); s.setlists.clear();
      for (const song of songs) s.songs.put({ id: song.id, user, song } satisfies KeptSong);
      for (const set of sets) s.setlists.put({ id: set.id, user, savedAt, set, parts: partsOf(k) } satisfies Download);
    };
  });
  changed();
  return keepAudio(progress);
}
interface Here { sets: Download[]; songs: KeptSong[]; keeper: string | null; /** what the keeper chose */ parts: Parts }
/** What is on this device and who keeps everything here, up to date while the screen is open (null = still looking). */
export function useDownloads(): Here | null {
  const [x, setX] = useState<Here | null>(null);
  useEffect(() => {
    const load = () => void Promise.all([listDownloads(), listKeptSongs(), keep()]).then(([sets, songs, k]) => setX({ sets, songs, keeper: k?.user ?? null, parts: partsOf(k) }));
    load();
    return onDownloads(load);
  }, []);
  return x;
}
/** Renews at the start, after changes in the app, when the connection is back and when the app is opened again (every 10
 *  minutes at most). One at a time; asked again meanwhile, it runs once more. */
export function useRenew(user: string) {
  useEffect(() => {
    if (!user || !canDownload()) return;
    let busy = false, again = false, last = 0, alive = true;
    const go = async () => {
      if (busy) { again = true; return; }
      busy = true;
      do { again = false; last = Date.now(); await renewAll(user).catch(() => undefined); } while (again && alive);
      busy = false;
    };
    const now = () => void go(), back = () => { if (document.visibilityState === "visible" && Date.now() - last > 600_000) void go(); };
    void keepOnly(user).catch(() => undefined).then(go);
    window.addEventListener("songs-changed", now); window.addEventListener("online", now); document.addEventListener("visibilitychange", back);
    return () => { alive = false; window.removeEventListener("songs-changed", now); window.removeEventListener("online", now); document.removeEventListener("visibilitychange", back); };
  }, [user]);
}
/** Removes what another person left on this browser. */
export async function keepOnly(user: string) {
  const [songs, keeper] = await Promise.all([listKeptSongs(), keptFor()]);
  if ((keeper && keeper !== user) || songs.some((x) => x.user !== user)) return clearDownloads();
  for (const d of await listDownloads()) if (d.user !== user) await removeDownload(d.id);
}
export function onDownloads(f: () => void) { window.addEventListener(EVENT, f); return () => window.removeEventListener(EVENT, f); }

/** Makes sure the app itself opens without internet too: the service worker stores its page, script and font. */
export async function saveApp(): Promise<void> {
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error("no service worker")), 10_000))]);
  await new Promise<void>((resolve, reject) => {
    const ch = new MessageChannel(), late = setTimeout(() => reject(new Error("timeout")), 30_000);
    ch.port1.onmessage = (e) => { clearTimeout(late); if (e.data === "ok") resolve(); else reject(new Error("not saved")); };
    reg.active!.postMessage("save-app", [ch.port2]);
  });
  // ask the browser not to clear it when space runs low; it may say no, and the copy still works
  await navigator.storage?.persist?.().catch(() => false);
}
