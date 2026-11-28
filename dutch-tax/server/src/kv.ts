/**
 * Storage through the host app: turns a small key-value + blob interface into the Store this
 * module needs. The host decides where it lives (its SQLite database, files, …).
 */
import type { FileEntry, SavedState } from "@tax/shared";
import { DEFAULT_MODEL, emptyState, migrateState, type Store, type StoredSettings } from "./store";

export interface HostStorage {
  /** JSON text saved under a key, or null. Keys used: "state", "settings", "files". */
  get(key: string): Promise<string | null> | string | null;
  set(key: string, value: string): Promise<void> | void;
  /** Uploaded documents (PDFs, images, CSV). */
  getBlob(id: string): Promise<Uint8Array | null> | Uint8Array | null;
  putBlob(id: string, bytes: Uint8Array): Promise<void> | void;
  deleteBlob(id: string): Promise<void> | void;
}

const parse = <T,>(text: string | null): T | null => { if (!text) return null; try { return JSON.parse(text) as T; } catch { return null; } };

export function hostStore(h: HostStorage): Store {
  return {
    readState: async () => { const s = parse<SavedState>(await h.get("state")); return s ? migrateState(s) : emptyState(); },
    writeState: async (s) => { await h.set("state", JSON.stringify(s)); },
    readSettings: async () => parse<StoredSettings>(await h.get("settings")) ?? { apiKey: "", model: DEFAULT_MODEL },
    writeSettings: async (s) => { await h.set("settings", JSON.stringify(s)); },
    readFiles: async () => parse<FileEntry[]>(await h.get("files")) ?? [],
    writeFiles: async (l) => { await h.set("files", JSON.stringify(l)); },
    putBlob: async (id, b) => { await h.putBlob(id, b); },
    getBlob: async (id) => (await h.getBlob(id)) ?? null,
    deleteBlob: async (id) => { await h.deleteBlob(id); },
  };
}

/** In-memory HostStorage, for tests and browser previews. */
export function memoryStorage(seed: Record<string, string> = {}): HostStorage & { dump(): Record<string, string> } {
  const kv = new Map(Object.entries(seed)), blobs = new Map<string, Uint8Array>();
  return {
    get: (k) => kv.get(k) ?? null, set: (k, v) => { kv.set(k, v); },
    getBlob: (id) => blobs.get(id) ?? null, putBlob: (id, b) => { blobs.set(id, b); }, deleteBlob: (id) => { blobs.delete(id); },
    dump: () => Object.fromEntries(kv),
  };
}
