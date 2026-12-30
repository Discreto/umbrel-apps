import { describe, expect, it } from "vitest";
import { deriveKey } from "../server/src/security/crypto.js";

// Fixed vector made with this app's label (app-id.ts): if it ever changes, every key derived from SECRET_KEY
// changes and the app can no longer read its encrypted data.
describe("key derivation", () => {
  it("keeps this app's HKDF label", () => {
    expect(deriveKey(Buffer.alloc(32, 7), "test-vector").toString("hex")).toBe("bccec70d0f051356dd5cfb769f9a4278cf0ce65f5274852dc12c3ab0c07f13a1");
  });
});
