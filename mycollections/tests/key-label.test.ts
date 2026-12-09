import { describe, expect, it } from "vitest";
import { deriveKey } from "../server/src/security/crypto.js";

// Fixed vector made with this app's label before the shared crypto.ts took it from app-id.ts: if it ever
// changes, every key derived from SECRET_KEY changes and the app can no longer read its encrypted data.
describe("key derivation", () => {
  it("keeps this app's HKDF label", () => {
    expect(deriveKey(Buffer.alloc(32, 7), "test-vector").toString("hex")).toBe("9b43ebec63fd1f0f3b0d5c9371d86e729f3a041e4ac4e58df8a384be20e8a5ee");
  });
});
