"use strict";
// Control-character helpers without control characters in regex literals.

const isControl = (code) => code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029;

// Replace control characters with a space (for user input such as search terms).
function stripControl(s) {
  let out = "";
  for (const ch of String(s)) out += isControl(ch.codePointAt(0)) ? " " : ch;
  return out;
}

// Escape control characters as \uXXXX (for log lines).
function escapeControl(s) {
  let out = "";
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    out += isControl(c) ? "\\u" + c.toString(16).padStart(4, "0") : ch;
  }
  return out;
}

const hasControl = (s) => [...String(s)].some((ch) => isControl(ch.codePointAt(0)));

module.exports = { stripControl, escapeControl, hasControl };
