import { describe, expect, it } from "vitest";
import { deriveKey } from "../server/src/security/crypto.js";

// Fixed vector made with this app's label (app-id.ts): if it ever changes, every key derived from SECRET_KEY
// changes and the app can no longer read its encrypted data.
describe("key derivation", () => {
  it("keeps this app's HKDF label", () => {
    expect(deriveKey(Buffer.alloc(32, 7), "test-vector").toString("hex")).toBe("d54703992fdcdeee714ad2dfd6fb8d646bcbc220009361d012b39c2190bf7a62");
  });
});
