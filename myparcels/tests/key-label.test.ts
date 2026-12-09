import { describe, expect, it } from "vitest";
import { deriveKey } from "../server/src/security/crypto.js";

// Fixed vector made with this app's label before the shared crypto.ts took it from app-id.ts: if it ever
// changes, every key derived from SECRET_KEY changes and the app can no longer read its encrypted data.
describe("key derivation", () => {
  it("keeps this app's HKDF label", () => {
    expect(deriveKey(Buffer.alloc(32, 7), "test-vector").toString("hex")).toBe("1c06900470c481c76d0b7b490d537856e0431edc0a98612b9d13bb47c6ea10f0");
  });
});
