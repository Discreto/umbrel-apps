import { describe, expect, it } from "vitest";
import { deriveKey } from "../server/src/security/crypto.js";

// Fixed vector made with this app's label before the shared crypto.ts took it from app-id.ts: if it ever
// changes, every key derived from SECRET_KEY changes and the app can no longer read its encrypted data.
describe("key derivation", () => {
  it("keeps this app's HKDF label", () => {
    expect(deriveKey(Buffer.alloc(32, 7), "test-vector").toString("hex")).toBe("6bec9faecd2bc40d46a74b56df33b650e42b3161e51e0f64aade25d724a02a60");
  });
});
