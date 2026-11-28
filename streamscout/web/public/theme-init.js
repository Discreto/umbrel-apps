"use strict";
// Applies the saved or system light/dark choice before the page paints (CSP-safe: no inline script).
// The key prefix "streamscout-" matches APP_ID in app.js.
try {
  var t = localStorage.getItem("streamscout-theme");
  if (t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)) document.documentElement.classList.add("dark");
} catch (e) { /* storage unavailable: follow the light default */ }
