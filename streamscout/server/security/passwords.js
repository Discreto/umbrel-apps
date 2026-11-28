"use strict";
// Argon2id password hashing and password policy [A04-1, A07-2].

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const _hash_wasm = require("hash-wasm");
const argon2id = _hash_wasm.argon2id;
const argon2Verify = _hash_wasm.argon2Verify;

const ARGON = { memorySize: 19456, iterations: 2, parallelism: 1, hashLength: 32 };
const MIN = 12, MAX = 128;

const COMMON = new Set(
  fs.readFileSync(path.join(__dirname, "common-passwords.txt"), "utf8")
    .split("\n").filter((l) => l && !l.startsWith("#"))
);

async function hashPassword(password) {
  return argon2id({ password, salt: crypto.randomBytes(16), ...ARGON, outputType: "encoded" });
}

async function verifyPassword(password, encoded) {
  try { return await argon2Verify({ password, hash: encoded }); }
  catch { return false; }
}

// A real hash of a random password, used for unknown usernames so timing does not reveal them.
let dummyHash = null;
async function dummyVerify(password) {
  dummyHash ||= await hashPassword(crypto.randomBytes(16).toString("hex"));
  await verifyPassword(password, dummyHash);
  return false;
}

// Returns null when fine, or a message for the user. No composition rules.
function checkPolicy(password, username = "") {
  if (typeof password !== "string") return "Enter a password.";
  const len = [...password].length;
  if (len < MIN) return `Use at least ${MIN} characters.`;
  if (len > MAX) return `Use at most ${MAX} characters.`;
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return "This password is too common. Pick something less predictable.";
  const stripped = lower.replace(/[\d\W_]+$/u, "");
  if (stripped.length >= 4 && COMMON.has(stripped)) return "This password is a common one with numbers or symbols added. Pick something less predictable.";
  const chars = [...password];
  if (chars.length > 1 && chars.every((c) => c === chars[0])) return "Don't use one character repeated.";
  if (username && lower.includes(String(username).toLowerCase())) return "Don't include your username in the password.";
  if (lower.includes("streamscout")) return "Don't use the app's name in the password.";
  return null;
}

module.exports = { hashPassword, verifyPassword, dummyVerify, checkPolicy, ARGON, MIN, MAX };
