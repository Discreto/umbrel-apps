import { describe, expect, it } from "vitest";
import { deriveKey } from "../server/src/security/crypto.js";

// Fixed vector made with this app's label before the shared crypto.ts took it from app-id.ts: if it ever
// changes, every key derived from SECRET_KEY changes and the app can no longer read its encrypted data.
describe("key derivation", () => {
  it("keeps this app's HKDF label", () => {
    expect(deriveKey(Buffer.alloc(32, 7), "test-vector").toString("hex")).toBe("4d24e7d667ee0ba230cd995505dcd8776f58a49f79a54335312695b4becce426");
  });
});
