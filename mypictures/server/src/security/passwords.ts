import crypto from "node:crypto";
import { argon2id, argon2Verify } from "hash-wasm";
import { APP_PASSWORD_WORDS } from "../app-id.js";

// OWASP-recommended Argon2id minimum: m=19456 KiB, t=2, p=1 [A04-1].
const PARAMS = { memorySize: 19456, iterations: 2, parallelism: 1, hashLength: 32 } as const;

export async function hashPassword(password: string): Promise<string> {
  return argon2id({
    password: password.normalize("NFC"),
    salt: crypto.randomBytes(16),
    ...PARAMS,
    outputType: "encoded",
  });
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  try {
    return await argon2Verify({ password: password.normalize("NFC"), hash: encoded });
  } catch {
    return false;
  }
}

// A precomputed hash used when the username doesn't exist, so a login for an
// unknown user costs the same time as a real one (no user enumeration by timing).
let dummyHash: Promise<string> | undefined;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword(crypto.randomBytes(16).toString("hex"));
  await verifyPassword(password, await dummyHash);
}

// Most common passwords and patterns seen in public breach corpora. All entries
// that could pass the length rule matter most; short ones are kept for clarity.
const COMMON = new Set(
  [
    "123456789012", "1234567890123", "12345678901234", "123456123456", "123123123123",
    "111111111111", "000000000000", "121212121212", "112233445566", "987654321098",
    "qwertyuiopas", "qwertyuiop12", "qwertyuiop123", "qwerty123456", "1q2w3e4r5t6y",
    "1qaz2wsx3edc", "zaq12wsxcde3", "asdfghjkl123", "zxcvbnm12345", "qazwsxedcrfv",
    "password1234", "password12345", "password123!", "password2024", "password2025",
    "password2026", "passwordpassword", "password1!", "p@ssw0rd1234", "p@ssword1234",
    "passw0rd1234", "mypassword123", "letmein12345", "welcome12345", "welcome123!",
    "changeme1234", "changemenow", "iloveyou1234", "admin1234567", "administrator",
    "administrator1", "adminadmin123", "rootroot1234", "superman1234", "batman123456",
    "football1234", "baseball1234", "basketball12", "soccer123456", "princess1234",
    "sunshine1234", "starwars1234", "dragon123456", "monkey123456", "shadow123456",
    "master123456", "michael12345", "jennifer1234", "trustno1trustno1", "abc123abc123",
    "abcdefghijkl", "abcdef123456", "aaaaaaaaaaaa", "secret123456", "computer1234",
    "internet1234", "whatever1234", "1234qwerasdf", "qwerasdfzxcv", "asdfasdfasdf",
    "q1w2e3r4t5y6", "a1b2c3d4e5f6", "11223344556677", "123456654321", "147258369147",
    "159753159753", "789456123789", "666666666666", "888888888888", "999999999999",
    "summer2024!", "summer20242024", "winter2025!!", "spring2026!!", "autumn2025!!",
    "january20262026", "letmeinletmein", "loveyouforever", "iloveyouiloveyou",
    "correcthorsebatterystaple", "correct horse battery staple", "umbrel123456",
    "umbrelumbrel", "myapps123", "umbrelapps1", ...APP_PASSWORD_WORDS,
    "hiring123456", "welkom123456", "wachtwoord12", "wachtwoord123", "passwort1234",
    "motdepasse123", "contrasena123", "contraseña123", "1234567890qwe", "qwe123qwe123",
    "zaq1zaq1zaq1", "1qazxsw23edc", "!qaz2wsx#edc", "pa$$word1234", "p4ssw0rd1234",
  ].map((p) => p.toLowerCase()),
);

export type PasswordProblem = "too_short" | "too_long" | "too_common" | "contains_username";

/** "aaaaaaaaaaaa": one character repeated. A plain loop instead of a backreference regex (no ReDoS). */
function allSameCharacter(pw: string): boolean {
  const chars = [...pw];
  return chars.length > 1 && chars.every((c) => c === chars[0]);
}

/** "0123456789012…" or "1234567890123…": counting digits, optionally ending in a few more digits. */
function countingDigits(pw: string): boolean {
  if (![...pw].every((c) => c >= "0" && c <= "9")) return false;
  for (const seq of ["0123456789", "1234567890"]) {
    let i = 0;
    while (pw.startsWith(seq, i)) i += seq.length;
    if (i > 0) return true; // at least one full run, then only digits (checked above)
  }
  return false;
}

/** ASVS 5.0 / NIST style: length only, any characters, no composition rules [A07-2]. */
export function checkPasswordPolicy(password: string, username?: string): PasswordProblem | null {
  const length = [...password.normalize("NFC")].length;
  if (length < 12) return "too_short";
  if (length > 128) return "too_long";
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return "too_common";
  if (allSameCharacter(password)) return "too_common";
  if (countingDigits(password)) return "too_common";
  if (username && username.length >= 3 && lower.includes(username.toLowerCase()) && length < 20) {
    return "contains_username";
  }
  return null;
}

export const PASSWORD_PROBLEM_TEXT: Record<PasswordProblem, string> = {
  too_short: "Use at least 12 characters. A few random words work well.",
  too_long: "Use at most 128 characters.",
  too_common: "This password is too common. Choose something less predictable.",
  contains_username: "Don't build the password around your username.",
};
