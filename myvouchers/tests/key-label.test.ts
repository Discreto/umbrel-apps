import { describe, expect, it } from "vitest";
import { deriveKey } from "../server/src/security/crypto.js";

// Fixed vector made with this app's label (app-id.ts): if it ever changes, every key derived from SECRET_KEY
// changes and the app can no longer read its encrypted data (voucher codes and PINs, the ntfy token).
describe("key derivation", () => {
  it("keeps this app's HKDF label", () => {
    expect(deriveKey(Buffer.alloc(32, 7), "test-vector").toString("hex")).toBe("93510d9f519777152970c5db45edb3461bfdcc6f918e6694e8b8563dcf3fa239");
  });
});
