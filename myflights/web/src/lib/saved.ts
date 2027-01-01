/**
 * Copies kept on this device so they open without internet (IndexedDB). They open without signing in, on purpose: the
 * sign-in needs the Umbrel. So nothing is kept until the person asks for it on this device, signing out removes
 * everything, and so does someone else signing in on this browser (docs/security/threat-model.md).
 * The same file in MyTrips (the source) and MyVouchers: node scripts/sync-ui-kit.mjs.
 */
import { useEffect, useState } from "react";

export interface Saved<T> { id: string; user: string; savedAt: number; data: T }
type Stores = { items: IDBObjectStore; settings: IDBObjectStore };
const EVENT = "saved-changed";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("saved", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("items", { keyPath: "id" }); r.result.createObjectStore("settings", { keyPath: "id" }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
/** One transaction over both stores: all of it happens, or nothing. `done` is called with what `fn` wants to return. */
async function run<T>(mode: IDBTransactionMode, fn: (s: Stores, done: (v: T) => void) => void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      let out: T | undefined;
      const tx = db.transaction(["items", "settings"], mode);
      tx.oncomplete = () => resolve(out);
      tx.onerror = tx.onabort = () => reject(tx.error);
      fn({ items: tx.objectStore("items"), settings: tx.objectStore("settings") }, (v) => { out = v; });
    });
  } finally { db.close(); }
}
const changed = () => window.dispatchEvent(new Event(EVENT));

/** Offline storage only exists on a secure address (https, or this machine itself). */
export const canSave = () => window.isSecureContext && "serviceWorker" in navigator && "indexedDB" in window;

export const listSaved = <T,>(): Promise<Saved<T>[]> =>
  run<Saved<T>[]>("readonly", (s, done) => { const r = s.items.getAll(); r.onsuccess = () => done(r.result as Saved<T>[]); }).then((x) => x ?? [], () => []);

export async function putSaved<T>(user: string, id: string, data: T) {
  await run("readwrite", (s) => { s.items.put({ id, user, savedAt: Date.now(), data } satisfies Saved<T>); });
  changed();
}
/** Renews a copy only while it is still there: one removed meanwhile (signing out) stays removed. */
export async function renewSaved<T>(user: string, id: string, data: T) {
  await run("readwrite", (s) => { const r = s.items.get(id); r.onsuccess = () => { if ((r.result as Saved<T> | undefined)?.user === user) s.items.put({ id, user, savedAt: Date.now(), data } satisfies Saved<T>); }; });
  changed();
}
export async function removeSaved(id: string) { await run("readwrite", (s) => { s.items.delete(id); }); changed(); }
/** Everything on this device, and the choice to keep copies. */
export async function clearSaved() { await run("readwrite", (s) => { s.items.clear(); s.settings.clear(); }); changed(); }

/** Who chose to keep everything up to date on this device (null = nobody). */
export const keptFor = (): Promise<string | null> =>
  run<string | null>("readonly", (s, done) => { const r = s.settings.get("keep"); r.onsuccess = () => done((r.result as { user: string } | undefined)?.user ?? null); }).then((x) => x ?? null, () => null);
export async function startKeeping(user: string) { await run("readwrite", (s) => { s.settings.put({ id: "keep", user }); }); changed(); }
/** Puts `all` in the place of what was kept, only while this person still wants it. */
export async function replaceKept<T>(user: string, all: { id: string; data: T }[]) {
  await run("readwrite", (s) => {
    const r = s.settings.get("keep");
    r.onsuccess = () => {
      if ((r.result as { user: string } | undefined)?.user !== user) return;
      s.items.clear();
      for (const { id, data } of all) s.items.put({ id, user, savedAt: Date.now(), data } satisfies Saved<T>);
    };
  });
  changed();
}
/** Removes what another person left on this browser. */
export async function keepOnly(user: string) {
  const [all, keep] = await Promise.all([listSaved(), keptFor()]);
  if ((keep && keep !== user) || all.some((x) => x.user !== user)) await clearSaved();
}

/** What is saved on this device, up to date while the screen is open (null = still looking). */
export function useSaved<T>(): Saved<T>[] | null {
  const [all, setAll] = useState<Saved<T>[] | null>(null);
  useEffect(() => {
    const load = () => void listSaved<T>().then(setAll);
    load();
    window.addEventListener(EVENT, load);
    return () => window.removeEventListener(EVENT, load);
  }, []);
  return all;
}

/** Calls `renew` at the start, after changes in the app (`event`), when the connection is back and when the app is opened
 *  again (every 10 minutes at most). One at a time; asked again meanwhile, it runs once more. Failing keeps the copies. */
export function useRenew(user: string, event: string, renew: (user: string) => Promise<void>) {
  useEffect(() => {
    if (!user || !canSave()) return;
    let busy = false, again = false, last = 0, alive = true;
    const go = async () => {
      if (busy) { again = true; return; }
      busy = true;
      do { again = false; last = Date.now(); await renew(user).catch(() => undefined); } while (again && alive);
      busy = false;
    };
    const now = () => void go(), back = () => { if (document.visibilityState === "visible" && Date.now() - last > 600_000) void go(); };
    void keepOnly(user).catch(() => undefined).then(go);
    window.addEventListener(event, now); window.addEventListener("online", now); document.addEventListener("visibilitychange", back);
    return () => { alive = false; window.removeEventListener(event, now); window.removeEventListener("online", now); document.removeEventListener("visibilitychange", back); };
  }, [user, event, renew]);
}

/** Makes sure the app itself opens without internet too: the service worker stores its page, scripts and font. */
export async function saveApp(): Promise<void> {
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error("no service worker")), 10_000))]);
  await new Promise<void>((resolve, reject) => {
    const ch = new MessageChannel(), late = setTimeout(() => reject(new Error("timeout")), 60_000);
    ch.port1.onmessage = (e) => { clearTimeout(late); if (e.data === "ok") resolve(); else reject(new Error("not saved")); };
    reg.active!.postMessage("save-app", [ch.port2]);
  });
  // ask the browser not to clear it when space runs low; it may say no, and the copy still works
  await navigator.storage?.persist?.().catch(() => false);
}
