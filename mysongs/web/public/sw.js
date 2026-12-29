// MySongs service worker: keeps the app itself (page, script, styles, font, icons) so a downloaded setlist opens
// without internet. API answers are never cached here; downloaded songs live in IndexedDB (lib/downloads.ts).
const CACHE = "mysongs-app-v1";
const PAGE = "/";

/** Fetches the page and everything it needs, then replaces the stored copy; a failure leaves the old one whole. */
async function saveApp() {
  const page = await fetch(PAGE, { cache: "no-cache", credentials: "same-origin" });
  const html = await page.clone().text();
  // only the app's own page: never an error, a redirect or a sign-in page in front of the app
  if (!page.ok || page.redirected || !html.includes('<div id="root">')) throw new Error("not the app");
  const cache = await caches.open(CACHE);
  const want = new Set([...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]));
  for (const url of want) { // grows while it runs: scripts and styles name the font and pictures
    let r = url.startsWith("/assets/") ? await cache.match(url) : undefined;
    if (!r) {
      r = await fetch(url, { credentials: "same-origin" });
      if (!r.ok || r.redirected) { if (url.startsWith("/assets/")) throw new Error(url); continue; }
      await cache.put(url, r.clone());
    }
    if (/\.(js|css)$/.test(url)) for (const m of (await r.text()).matchAll(/\/assets\/[\w.-]+\.\w+/g)) want.add(m[0]);
  }
  await cache.put(PAGE, page);
  for (const k of await cache.keys()) { const p = new URL(k.url).pathname; if (p.startsWith("/assets/") && !want.has(p)) await cache.delete(k); }
}

self.addEventListener("install", (e) => e.waitUntil(saveApp().catch(() => {}).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("message", (e) => {
  if (e.data === "save-app") e.waitUntil(saveApp().then(() => e.ports[0].postMessage("ok"), () => e.ports[0].postMessage("failed")));
});

async function open(e) {
  const stored = () => caches.match(PAGE);
  const net = fetch(e.request).then(async (r) => {
    if (r.ok) {
      const now = await r.clone().text(), old = await (await stored())?.text();
      if (now !== old) e.waitUntil(saveApp().catch(() => {}));
    }
    return r;
  });
  // a venue's wifi that accepts the connection and then says nothing must not keep the lyrics away
  const slow = new Promise((ok) => setTimeout(ok, 4000)).then(stored).then((r) => r ?? net);
  return Promise.race([net, slow]).catch(async () => (await stored()) ?? Response.error());
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname === "/health") return;
  if (e.request.mode === "navigate") { e.respondWith(open(e)); return; }
  if (url.pathname.startsWith("/assets/")) e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request)));
  else if (url.pathname !== PAGE) e.respondWith(fetch(e.request).catch(async () => (await caches.match(e.request)) ?? Response.error()));
});
