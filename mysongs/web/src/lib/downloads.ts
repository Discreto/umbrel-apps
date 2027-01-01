/**
 * Setlists and songs kept on this device for singing without internet (IndexedDB): setlists chosen one by one, or
 * everything (Settings → Without internet). They open without signing in, on purpose:
 * a session that expires at the venue must not close the lyrics. Signing out removes them, and so does someone
 * else signing in on this browser (docs/security/threat-model.md).
 */
import { useEffect, useState } from "react";
import { getSong, getStage, listSetlists, listSongs, type Song, type StageSet } from "./songs";
import { inStep } from "./in-step";

export interface Download { id: string; user: string; savedAt: number; set: StageSet }
/** A song kept with "keep everything", to sing on its own. */
export interface KeptSong { id: string; user: string; song: Song }
const EVENT = "downloads-changed";

const STORES = ["setlists", "songs", "settings"] as const;
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("mysongs", 2);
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
export async function putDownload(user: string, set: StageSet) { await run("readwrite", (s) => s.put({ id: set.id, user, savedAt: Date.now(), set } satisfies Download)); changed(); }
export async function removeDownload(id: string) { await run("readwrite", (s) => s.delete(id)); changed(); }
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
      fn({ setlists: tx.objectStore("setlists"), songs: tx.objectStore("songs"), settings: tx.objectStore("settings") });
    });
  } finally { db.close(); }
}

export const listKeptSongs = (): Promise<KeptSong[]> => run<KeptSong[]>("readonly", (s) => s.getAll(), "songs").catch(() => []);
/** Who chose to keep everything on this device (null = nobody). */
export const keptFor = (): Promise<string | null> => run<{ user: string } | undefined>("readonly", (s) => s.get("keep"), "settings").then((x) => x?.user ?? null, () => null);
export async function startKeeping(user: string) { await run("readwrite", (s) => s.put({ id: "keep", user }), "settings"); changed(); }

/** Reads all setlists and the new and changed songs, and puts them in the place of what was kept, if this person still
 *  wants that when it is done (signing out meanwhile wins). Any failure leaves the older copies as they are. */
export async function renewAll(user: string): Promise<void> {
  if ((await keptFor()) !== user) return;
  const had = new Map((await listKeptSongs()).filter((x) => x.user === user).map((x) => [x.id, x.song]));
  const songs = await inStep(await listSongs(), had, async (s) => (await getSong(s.id)).song);
  const sets = await inStep((await listSetlists()).map((l) => ({ id: l.id, updatedAt: l.updatedAt })), new Map<string, StageSet>(), (l) => getStage(l.id));
  const savedAt = Date.now();
  await all((s) => {
    const r = s.settings.get("keep");
    r.onsuccess = () => {
      if ((r.result as { user: string } | undefined)?.user !== user) return;
      s.songs.clear(); s.setlists.clear();
      for (const song of songs) s.songs.put({ id: song.id, user, song } satisfies KeptSong);
      for (const set of sets) s.setlists.put({ id: set.id, user, savedAt, set } satisfies Download);
    };
  });
  changed();
}
/** What is on this device and who keeps everything here, up to date while the screen is open (null = still looking). */
export function useDownloads(): { sets: Download[]; songs: KeptSong[]; keeper: string | null } | null {
  const [x, setX] = useState<{ sets: Download[]; songs: KeptSong[]; keeper: string | null } | null>(null);
  useEffect(() => {
    const load = () => void Promise.all([listDownloads(), listKeptSongs(), keptFor()]).then(([sets, songs, keeper]) => setX({ sets, songs, keeper }));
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
