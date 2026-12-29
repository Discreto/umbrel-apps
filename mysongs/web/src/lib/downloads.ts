/**
 * Setlists kept on this device for a gig without internet (IndexedDB). They open without signing in, on purpose:
 * a session that expires at the venue must not close the lyrics. Signing out removes them, and so does someone
 * else signing in on this browser (docs/security/threat-model.md).
 */
import type { StageSet } from "./songs";

export interface Download { id: string; user: string; savedAt: number; set: StageSet }
const EVENT = "downloads-changed";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("mysongs", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("setlists", { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("setlists", mode), req = fn(tx.objectStore("setlists"));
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
export async function clearDownloads() { await run("readwrite", (s) => s.clear()).catch(() => undefined); changed(); }
/** Removes what another person left on this browser. */
export async function keepOnly(user: string) { for (const d of await listDownloads()) if (d.user !== user) await removeDownload(d.id); }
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
