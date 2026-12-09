import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { KEY_LABEL } from "../app-id.js";

/**
 * Secret key: from SECRET_KEY (Umbrel derive_entropy) or generated once into
 * DATA_DIR/secret.key with mode 0600. Never baked into the image.
 */
export function loadSecretKey(dataDir: string, envKey?: string): Buffer {
  if (envKey) return Buffer.from(envKey, "hex");
  const file = path.join(dataDir, "secret.key");
  try {
    const hex = fs.readFileSync(file, "utf8").trim();
    if (!/^[0-9a-f]{64,}$/i.test(hex)) throw new Error("secret.key is malformed");
    return Buffer.from(hex, "hex");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const hex = crypto.randomBytes(32).toString("hex");
  // "wx" fails if another process created it in the meantime.
  fs.writeFileSync(file, hex + "\n", { mode: 0o600, flag: "wx" });
  return Buffer.from(hex, "hex");
}

/** Purpose-specific subkey via HKDF-SHA256. */
export function deriveKey(secret: Buffer, purpose: string): Buffer {
  return Buffer.from(crypto.hkdfSync("sha256", secret, Buffer.alloc(0), `${KEY_LABEL}:${purpose}`, 32));
}

/** HKDF labels, one per purpose. The values never change: existing encrypted data depends on them. */
const HKDF_PURPOSES: Readonly<Record<"settings", string>> = Object.freeze({ settings: "settings-encryption" });

/** The key that encrypts saved settings (the AI API key). */
export function settingsEncryption(master: Buffer): Buffer {
  return deriveKey(master, HKDF_PURPOSES.settings);
}

/** AES-256-GCM. Output: base64(iv[12] | tag[16] | ciphertext). */
export function encrypt(key: Buffer, plaintext: string, aad: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}

export function decrypt(key: Buffer, blob: string, aad: string): string {
  const raw = Buffer.from(blob, "base64");
  if (raw.length < 29) throw new Error("ciphertext too short");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function newId(): string {
  return crypto.randomUUID();
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}
