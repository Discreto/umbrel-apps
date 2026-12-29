import { describe, expect, it } from "vitest";
import { deriveKey } from "../server/src/security/crypto.js";

// Fixed vector made with this app's label (app-id.ts): if it ever changes, every key derived from SECRET_KEY
// changes and the app can no longer read its encrypted data.
describe("key derivation", () => {
  it("keeps this app's HKDF label", () => {
    expect(deriveKey(Buffer.alloc(32, 7), "test-vector").toString("hex")).toBe("953ed0e06a515d714b531a1226e1a85bfd1ca3029d4d7974d85dfec070bb3df1");
  });
});
