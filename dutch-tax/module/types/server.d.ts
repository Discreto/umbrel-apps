import type { Hono } from "hono";

/** Storage supplied by the host app. Values are JSON text; blobs are uploaded documents. */
export interface HostStorage {
  get(key: string): Promise<string | null> | string | null;
  set(key: string, value: string): Promise<void> | void;
  getBlob(id: string): Promise<Uint8Array | null> | Uint8Array | null;
  putBlob(id: string, bytes: Uint8Array): Promise<void> | void;
  deleteBlob(id: string): Promise<void> | void;
}
export interface TaxRouterOptions {
  storage: HostStorage;
  /** false where documents can't be sent to the Anthropic API (e.g. a browser preview). Default true. */
  canExtract?: boolean;
  /** Network access for the Anthropic API (tests pass a fake). */
  fetchImpl?: typeof fetch;
  newId?: () => string;
}
/** The tax API without a prefix: host.route("/api/tax", createTaxRouter({ storage })). */
export declare function createTaxRouter(options: TaxRouterOptions): Hono;
/** In-memory storage for tests and previews. */
export declare function memoryStorage(seed?: Record<string, string>): HostStorage & { dump(): Record<string, string> };
/** SQL for two tables (tax_kv, tax_blobs) a SQLite host can add as a migration. */
export declare const STORAGE_SQL: string;
