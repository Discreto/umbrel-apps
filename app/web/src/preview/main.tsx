/**
 * Preview build: the whole app in one HTML page with no server. The real API (server/src/app.ts,
 * Hono + Drizzle) runs inside the browser on SQLite compiled to WebAssembly (sql.js), with the
 * same migrations. Data is kept in this browser's localStorage.
 */
import "../styles/globals.css";
import { drizzle } from "drizzle-orm/sql-js";
import { createRoot } from "react-dom/client";
import initSqlJs from "sql.js/dist/sql-wasm-browser.js";
import wasmBase64 from "sql.js/dist/sql-wasm-browser.wasm?b64";
import { createApp } from "../../../server/src/app";
import { orderedMigrations, runMigrations } from "../../../server/src/db/migrate";
import * as schema from "../../../server/src/db/schema";
import { seed } from "../../../server/src/db/seed";
import journal from "../../../server/drizzle/meta/_journal.json";
import App from "../App";
import { addTranslations } from "../lib/i18n";
import { PT } from "../lib/pt";
addTranslations(PT);
import { notify } from "../lib/toast";

// v2: the preview starts empty; "Show me an example" loads the made-up example data
const KEY = "my-finances-preview-ts-v2";
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};
const toBase64 = (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const note = (msg: string) => notify(msg);

async function boot() {
  const SQL = await initSqlJs({ wasmBinary: fromBase64(wasmBase64).buffer as ArrayBuffer } as Parameters<typeof initSqlJs>[0]);
  const saved = store.get(KEY);
  const sqlite = saved ? new SQL.Database(fromBase64(saved)) : new SQL.Database();
  sqlite.run("PRAGMA foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  const files = import.meta.glob("../../../server/drizzle/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  runMigrations(db, orderedMigrations(journal, Object.fromEntries(Object.entries(files).map(([p, sql]) => [p.split("/").pop()!.replace(/\.sql$/, ""), sql]))));
  seed(db);
  // The preview's own secret key and session cookie, kept with the data in this browser
  const keyHex = store.get(KEY + "-key") || Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
  store.set(KEY + "-key", keyHex);
  let cookie = store.get(KEY + "-cookie") || "";
  const app = createApp({ db, taxCanExtract: false, secretKey: Uint8Array.from(keyHex.match(/../g)!.map((h) => parseInt(h, 16))),
    onSessionCookie: (c) => { cookie = c; store.set(KEY + "-cookie", c); } });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const bytes = sqlite.export(); // (export resets pragmas)
      sqlite.run("PRAGMA foreign_keys = ON");
      store.set(KEY, toBase64(bytes));
    }, 300);
  };
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith("/api/")) return realFetch(input, init);
    // Act like the browser would on a real server: send the session cookie and Sec-Fetch-Site, keep Set-Cookie
    // (a Request built in the page drops Cookie and Sec-* headers, so they go on a free-standing Headers object)
    const req = new Request(new URL(url, "http://preview.local"), init);
    const headers = new Headers();
    req.headers.forEach((v, k) => headers.set(k, v));
    headers.set("sec-fetch-site", "same-origin");
    if (cookie) headers.set("cookie", cookie);
    Object.defineProperty(req, "headers", { value: headers });
    const res = await app.fetch(req);
    if ((init?.method || "GET").toUpperCase() !== "GET") persist();
    return res;
  };

  // Downloads are blocked inside the artifact viewer: export buttons copy the file instead.
  document.addEventListener("click", async (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-export]");
    if (!a) return;
    e.preventDefault();
    const text = await (await window.fetch(a.getAttribute("href")!)).text();
    try { await navigator.clipboard.writeText(text); note(`${a.dataset.export} copied to the clipboard`); }
    catch { note("Copying isn't allowed here"); }
  });

  createRoot(document.getElementById("root")!).render(<App />);
}

boot().catch((e) => {
  document.getElementById("root")!.textContent = `The preview couldn't start: ${String(e?.message || e)}`;
});
