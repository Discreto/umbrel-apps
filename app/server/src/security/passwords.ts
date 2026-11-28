/**
 * Password hashing with Argon2id (A04-1) via hash-wasm (WebAssembly; works in Node and the preview).
 * Parameters follow OWASP's Argon2id minimum: 19 MiB memory, 2 iterations, 1 lane.
 * Policy per ASVS 5.0 (A07-2): 8–128 characters, any characters, not a common password, no composition rules.
 */
import { argon2Verify, argon2id } from "hash-wasm";
import { COMMON_PASSWORDS } from "./common-passwords";
import { randomBytes } from "./crypto";

export const MIN_LENGTH = 8;
export const MAX_LENGTH = 128;

export async function hashPassword(password: string): Promise<string> {
  return argon2id({ password: password.normalize("NFKC"), salt: randomBytes(16), parallelism: 1, iterations: 2, memorySize: 19456, hashLength: 32, outputType: "encoded" });
}
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try { return await argon2Verify({ password: password.normalize("NFKC"), hash }); } catch { return false; }
}

/** Why a new password is refused, or null when it's fine. */
export function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== "string") return "Enter a password";
  const len = [...pw.normalize("NFKC")].length;
  if (len < MIN_LENGTH) return `Use at least ${MIN_LENGTH} characters (12 or more is better)`;
  if (len > MAX_LENGTH) return `Use at most ${MAX_LENGTH} characters`;
  if (COMMON_PASSWORDS.has(pw.toLowerCase())) return "This password is too common; pick another";
  if (/^(.)\1+$/.test(pw)) return "Don't repeat a single character";
  return null;
}
