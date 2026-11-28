/**
 * Crypto helpers on the platform's Web Crypto API (A04-2), which exists both in Node and in the
 * browser preview. Random values come from the CSPRNG (A04-3). AES-256-GCM for data at rest.
 */
const subtle = globalThis.crypto.subtle;
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const randomBytes = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
/** 256-bit random token, URL-safe. */
export const randomToken = () => b64(randomBytes(32)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export async function sha256Hex(text: string) { return hex(new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(text)))); }

/** Constant-time comparison of two strings of hex or base64 text. */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const PREFIX = "enc:v1:";
export const isEncrypted = (s: string) => s.startsWith(PREFIX);

/** Encryption at rest with a 32-byte key: "enc:v1:" + base64(iv) + ":" + base64(ciphertext+tag). */
export function makeCipher(keyBytes: Uint8Array) {
  if (keyBytes.length !== 32) throw new Error("The encryption key must be 32 bytes");
  const key = subtle.importKey("raw", keyBytes as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
  return {
    async encrypt(plain: string) {
      const iv = randomBytes(12);
      const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, await key, new TextEncoder().encode(plain)));
      return `${PREFIX}${b64(iv)}:${b64(ct)}`;
    },
    async decrypt(stored: string) {
      if (!isEncrypted(stored)) return stored; // written before encryption existed; re-encrypted on next save
      const [ivB, ctB] = stored.slice(PREFIX.length).split(":");
      const pt = await subtle.decrypt({ name: "AES-GCM", iv: unb64(ivB) as BufferSource }, await key, unb64(ctB) as BufferSource);
      return new TextDecoder().decode(pt);
    },
  };
}

/** Turns a SECRET_KEY setting (64 hex characters, e.g. Umbrel's derive_entropy) into 32 key bytes. */
export function keyFromHex(s: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/i.test(s)) throw new Error("SECRET_KEY must be 64 hexadecimal characters");
  return Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16)));
}
