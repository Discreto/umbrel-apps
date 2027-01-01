/** Where the app keeps its data. The Umbrel uses files in DATA_DIR (server/src/index.ts);
 *  the preview keeps the same data in the browser (web/src/preview/main.tsx). */
import type { FileEntry, SavedState } from "@tax/shared";

export interface StoredSettings { apiKey: string; model: string; /** set by a host that looks after the key itself */ managed?: boolean }

export interface Store {
  readState(): Promise<SavedState>;
  writeState(s: SavedState): Promise<void>;
  readSettings(): Promise<StoredSettings>;
  writeSettings(s: StoredSettings): Promise<void>;
  readFiles(): Promise<FileEntry[]>;
  writeFiles(list: FileEntry[]): Promise<void>;
  putBlob(id: string, bytes: Uint8Array): Promise<void>;
  getBlob(id: string): Promise<Uint8Array | null>;
  deleteBlob(id: string): Promise<void>;
}

export const SCHEMA_VERSION = 2;
export const DEFAULT_MODEL = "claude-sonnet-5-5";
export const emptyState = (): SavedState => ({ version: SCHEMA_VERSION, cur: null, onboarded: false, years: {}, income: {} });

/** Brings any older state up to the current schema. Idempotent, safe to run on every start. */
export function migrateState(s: Partial<SavedState> | null | undefined): SavedState {
  if (!s || typeof s !== "object") return emptyState();
  return { version: SCHEMA_VERSION, cur: s.cur ?? null, onboarded: Boolean(s.onboarded), name: s.name ?? "", years: s.years || {}, income: s.income || {} };
}
