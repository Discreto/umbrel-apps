/**
 * Preview build: the whole app in one HTML page with no server. The real API (server/src/app.ts,
 * Hono) runs inside the browser on a store kept in this browser's localStorage. Reading documents
 * with Claude is switched off here; uploads are kept for this visit only.
 */
import "../styles/globals.css";
import type { FileEntry, SavedState } from "@tax/shared";
import { createRoot } from "react-dom/client";
import { createApp } from "../../../server/src/app";
import { DEFAULT_MODEL, emptyState, type Store } from "../../../server/src/store";
import App from "../App";
import { notify } from "../lib/toast";

const KEY = "dutch-tax-preview-v3", OLD = "dutch-tax-helper-preview";
const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* unavailable */ } },
};
const read = (): { state: SavedState; files: FileEntry[] } => {
  try { const v = JSON.parse(ls.get(KEY) || ""); if (v?.state) return v; } catch { /* */ }
  try { const old = JSON.parse(ls.get(OLD) || ""); if (old) return { state: old, files: [] }; } catch { /* */ }
  return { state: emptyState(), files: [] };
};
let data = read();
const blobs = new Map<string, Uint8Array>();
const save = () => ls.set(KEY, JSON.stringify({ state: data.state, files: data.files.filter((f) => blobs.has(f.id)) }));
const store: Store = {
  readState: async () => data.state,
  writeState: async (s) => { data.state = s; save(); },
  readSettings: async () => ({ apiKey: "", model: DEFAULT_MODEL }),
  writeSettings: async () => {},
  readFiles: async () => data.files.filter((f) => blobs.has(f.id)),
  writeFiles: async (l) => { data.files = l; save(); },
  putBlob: async (id, b) => { blobs.set(id, b); },
  getBlob: async (id) => blobs.get(id) ?? null,
  deleteBlob: async (id) => { blobs.delete(id); },
};
const app = createApp({ store, canExtract: false });

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith("/api/")) return realFetch(input, init);
  return app.fetch(new Request(new URL(url, "http://preview.local"), init));
};

// Downloads and new tabs are blocked inside the artifact viewer: export copies the file instead,
// and "View" on a document opens it as a blob.
document.addEventListener("click", async (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-export], a[href^='/api/files/']");
  if (!a) return;
  e.preventDefault();
  const res = await window.fetch(a.getAttribute("href")!);
  if (a.hasAttribute("data-export")) {
    try { await navigator.clipboard.writeText(await res.text()); notify("Export copied to the clipboard"); }
    catch { notify("Copying isn't allowed here", true); }
  } else {
    const url = URL.createObjectURL(await res.blob());
    window.open(url, "_blank") || notify("Opening files isn't allowed here", true);
  }
});

createRoot(document.getElementById("root")!).render(<App />);
