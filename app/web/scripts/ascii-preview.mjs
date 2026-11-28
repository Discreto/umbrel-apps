// The single-file preview must be plain ASCII (the artifact host refuses some raw characters).
// Vite 8's minifier keeps non-ASCII characters, so inside <script> blocks every non-ASCII
// character becomes a \uXXXX escape, which JavaScript reads identically in strings, regexes,
// template literals, comments and identifiers.
import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2];
const html = readFileSync(file, "utf8");
let changed = 0;
const out = html.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (_, open, body, close) =>
  open + body.replace(/[^\x00-\x7f]/g, (ch) => { changed++; return "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"); }) + close);
writeFileSync(file, out);
console.log(`ascii-preview: escaped ${changed} characters`);
