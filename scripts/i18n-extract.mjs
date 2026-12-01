#!/usr/bin/env node
// Lists the English texts of an app's screens that have no Portuguese yet (for src/lib/pt.ts).
//   node scripts/i18n-extract.mjs <app web dir, e.g. app/web> [--all]
// Looks at JSX text, and string literals in UI-ish props/calls (title, description, label, placeholder,
// hint, toast/notify, t(), confirmText, subtitle…). Template literals with ${…} become "{x}" patterns.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
const all = process.argv.includes("--all");
const files = (p) => statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => files(join(p, f))) : [p];
const src = files(join(dir, "src")).filter((f) => /\.(tsx|ts)$/.test(f) && !/components\/(ui|kit)\/|lib\/(i18n|pt|assets|changelog)\.|flags\.ts$/.test(f));
let known = {};
try {
  const pt = readFileSync(join(dir, "src/lib/pt.ts"), "utf8");
  for (const m of pt.matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)) known[JSON.parse(`"${m[1]}"`)] = 1;
} catch { /* none yet */ }
const kit = readFileSync(join(dir, "src/lib/i18n.tsx"), "utf8");
for (const m of kit.matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)) known[JSON.parse(`"${m[1]}"`)] = 1;
const out = new Map();
const add = (s, f) => {
  s = s.replace(/\s+/g, " ").trim();
  if (s.length < 2 || !/[A-Za-z]{2}/.test(s) || /^[a-z0-9_.\/-]+$/.test(s) || /^[A-Z_]+$/.test(s) || /^(https?:|#|\/|@|\.\/)/.test(s)) return;
  if (/^[\w-]+(\s[\w:-]+)*$/.test(s) && /(^|\s)(flex|grid|text-|bg-|px-|py-|w-|h-|size-|gap-|rounded|border|font-|items-|justify-|mt-|mb-|ml-|mr-|pl-|pr-|pt-|pb-|min-|max-|shrink|grow|truncate|hidden|block|inline|absolute|relative|sr-only|tabular-nums|uppercase|space-)/.test(s)) return;
  if (!all && known[s]) return;
  if (!out.has(s)) out.set(s, f.replace(dir + "/src/", ""));
};
for (const f of src) {
  const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const m of code.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)) add(m[1], f);              // JSX text
  for (const m of code.matchAll(/(?:\b(?:title|description|label|placeholder|hint|subtitle|confirmText|doneLabel|aria-label|text|summary|message|detail|tooltip|empty|name)\s*[:=]\s*\{?|\b(?:toast|notify|t|setErr|setError|bad|Error)\(\s*)"((?:[^"\\]|\\.){2,})"/g)) add(JSON.parse(`"${m[1]}"`), f);
  for (const m of code.matchAll(/\b(?:title|description|label|placeholder|hint|subtitle|aria-label)\s*[:=]\s*\{?`([^`]+)`/g)) add(m[1].replace(/\$\{[^}]+\}/g, "{x}"), f);
  for (const m of code.matchAll(/\[\s*"[\w-]+"\s*,\s*"((?:[^"\\]|\\.){3,})"/g)) add(JSON.parse(`"${m[1]}"`), f); // ["key", "Label"] tables
}
console.log(JSON.stringify(Object.fromEntries(out), null, 1));
console.error(out.size, "texts without Portuguese in", src.length, "files");
