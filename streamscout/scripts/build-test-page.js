"use strict";
// Builds dist/streamscout-test.html: the StreamScout UI and lookup code (server/core.js) in one file
// that talks to TMDB straight from your browser, to try your key before installing on Umbrel.
// It is a test tool, not the app: no account, nothing stored, the key lives in page memory only.
//   node scripts/build-test-page.js

const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const settings = require(path.join(root, "server/settings.js"));

const backend = read("scripts/test-page/backend.js");
// Runs server/core.js unchanged: give it CommonJS `module` and a `require` that only knows HttpError.
// server/vpns.js is pure data and runs as is.
const vpnLoader = [
  "window.__streamscoutVpns = (function () {",
  "  var module = { exports: {} };",
  read("server/vpns.js"),
  "  return module.exports;",
  "})();",
].join("\n");
const coreLoader = [
  "window.__streamscoutLoadCore = function (HttpErrorClass) {",
  "  var module = { exports: {} };",
  "  var require = function (p) {",
  "    if (/security\\/http$/.test(p)) return { HttpError: HttpErrorClass };",
  "    if (/\\/vpns$/.test(p)) return window.__streamscoutVpns;",
  "    throw new Error(\"missing module \" + p);",
  "  };",
  read("server/core.js"),
  "  return module.exports;",
  "};",
].join("\n");
const defaults = JSON.stringify({ homeCountry: "NL", myServices: settings.DEFAULT_SERVICES, vpnProvider: "nordvpn", customVpnCountries: [], includeSpecials: false, hideChannels: true });
const iconSvg = fs.readFileSync(path.join(root, "web/src/assets/icon.svg"));
const icon = "data:image/svg+xml;base64," + iconSvg.toString("base64");
// The UI, built as one self-contained file by `vite build --config vite.testpage.config.ts`
// (npm run build:test-page runs both steps). Its styles and its module script are inlined below.
const built = read("dist/test-page-build/index.html");
const styles = [...built.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
const appScript = (built.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/) || [])[1];
if (!styles || !appScript) throw new Error("dist/test-page-build/index.html has no inlined styles or script; run npm run build:test-page");
const csp = [
  "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'",
  "img-src https://image.tmdb.org data:", "font-src data:", "connect-src https://api.themoviedb.org https://www.omdbapi.com https://streaming-availability.p.rapidapi.com https://api.mdblist.com",
  "base-uri 'none'", "form-action 'none'", "object-src 'none'",
].join("; ");
// Keep inlined code from closing its <script> early.
const inline = (code) => code.replace(/<\/script/gi, "<\\/script");

const parts = [
  "<!DOCTYPE html>",
  "<html lang=\"en\">",
  "<head>",
  "<meta charset=\"utf-8\">",
  "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
  "<meta http-equiv=\"Content-Security-Policy\" content=\"" + csp + "\">",
  "<meta name=\"referrer\" content=\"no-referrer\">",
  "<title>StreamScout test page</title>",
  "<link rel=\"icon\" href=\"" + icon + "\">",
  "<style>", styles,
  ".test-note { background:var(--muted); border-bottom:1px solid var(--border); padding:8px 16px; font-size:13px; color:var(--muted-foreground); text-align:center; }",
  "@media (min-width:1024px) { body { display:flex; flex-direction:column; height:100svh; } .test-note { flex:none; } #root { flex:1; min-height:0; } #root > div { height:100%; } }",
  "</style>",
  "<script>", inline(read("web/public/theme-init.js")), "</script>",
  "</head>",
  "<body>",
  "<div class=\"test-note\">Preview " + require(path.join(root, "package.json")).version + ". Try the demo data, or paste a TMDB key for real data straight from this browser. Your key stays in this page's memory only and is gone when you close or reload it. No account here; the Umbrel app adds login and encrypted storage.</div>",
  "<div id=\"root\"></div>",
  "<noscript><p>This page needs JavaScript. Open it in Safari, Chrome or Firefox itself, not in a preview window.</p></noscript>",
  "<script>window.STREAMSCOUT_ICON = " + JSON.stringify(icon) + ";</script>",
  "<script type=\"application/json\" id=\"ss-defaults\">" + inline(defaults) + "</script>",
  "<script>", inline(vpnLoader), "</script>",
  "<script>", inline(coreLoader), "</script>",
  "<script>", inline(read("scripts/test-page/demo-data.js")), "</script>",
  "<script>", inline(backend), "</script>",
  "<script type=\"module\">", inline(appScript), "</script>",
  "</body>",
  "</html>",
  "",
];
const html = parts.join("\n");
fs.mkdirSync(path.join(root, "dist"), { recursive: true });
fs.writeFileSync(path.join(root, "dist/streamscout-test.html"), html);
console.log("dist/streamscout-test.html", html.length, "bytes");
