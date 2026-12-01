// Applies the saved or system light/dark choice before the page paints. A file, not inline,
// so the Content-Security-Policy can forbid inline scripts (CLAUDE.md A02-2).
try {
  var t = localStorage.getItem("mycollections-theme");
  if (t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)) document.documentElement.classList.add("dark");
} catch (e) { /* storage unavailable */ }
