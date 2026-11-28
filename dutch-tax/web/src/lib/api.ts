/** Small typed fetch wrapper for the /api routes (same shape as My Finances). */
import type { FileEntry, PublicSettings, SavedState } from "@tax/shared";

export class ApiError extends Error {}
/** Where the API lives: "/api" in the standalone app, e.g. "/api/tax" when embedded in another app. */
let BASE = "/api";
export const setApiBase = (base: string) => { BASE = base.replace(/\/$/, ""); };
export const apiUrl = (path: string) => `${BASE}${path}`;
export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const req: RequestInit = { ...rest };
  if (json !== undefined) { req.body = JSON.stringify(json); req.headers = { "Content-Type": "application/json", ...(rest.headers || {}) }; }
  const res = await fetch(apiUrl(path), req);
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = ((await res.json()) as { detail?: string }).detail || msg; } catch { /* not JSON */ }
    throw new ApiError(msg);
  }
  return res.json() as Promise<T>;
}
export const loadAll = () => api<{ state: SavedState; settings: PublicSettings; files: FileEntry[] }>("/state");
export const saveState = (s: SavedState) => api("/state", { method: "PUT", json: s });
export const uploadFile = (f: File) => api<FileEntry>("/files", { method: "POST", headers: { "content-type": f.type || "application/octet-stream", "x-file-name": encodeURIComponent(f.name) }, body: f });
export const fileUrl = (id: string) => apiUrl(`/files/${id}`);
export const settingsApi = {
  save: (b: { apiKey?: string; model?: string; clearKey?: boolean }) => api<PublicSettings>("/settings", { method: "PUT", json: b }),
  test: () => api<{ ok: boolean; error: string }>("/settings/test", { method: "POST" }).catch((e: Error) => ({ ok: false, error: e.message })),
};
export const filesApi = {
  extract: (id: string) => api<FileEntry>(`/files/${id}/extract`, { method: "POST" }),
  patch: (id: string, b: Partial<FileEntry>) => api<FileEntry>(`/files/${id}`, { method: "PATCH", json: b }),
  remove: (id: string) => api(`/files/${id}`, { method: "DELETE" }),
};
