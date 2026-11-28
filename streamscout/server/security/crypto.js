"use strict";
// Per-install secret key and AES-256-GCM for extra-sensitive settings [A04-2, A04-4].

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

// SECRET_KEY comes from Umbrel's derive_entropy. Without Umbrel, generate it once into /data/secret.key (0600).
function loadSecretKey(config) {
  const hexFromEnv = config.secretKey;
  if (hexFromEnv) return Buffer.from(hexFromEnv, "hex");
  const file = path.join(config.dataDir, "secret.key");
  try {
    const hex = fs.readFileSync(file, "utf8").trim();
    if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error(`${file} is corrupt; delete it only if you accept losing stored API keys`);
    return Buffer.from(hex, "hex");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    const hex = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(file, hex + "\n", { mode: 0o600, flag: "wx" });
    return Buffer.from(hex, "hex");
  }
}

function deriveKey(masterKey, label) {
  return Buffer.from(crypto.hkdfSync("sha256", masterKey, Buffer.alloc(0), `streamscout:${label}:v1`, 32));
}

function makeCipher(masterKey) {
  const key = deriveKey(masterKey, "settings-encryption");
  return {
    encrypt(plaintext) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
      const enc = Buffer.concat([c.update(String(plaintext), "utf8"), c.final()]);
      return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
    },
    decrypt(token) {
      const [v, iv, tag, data] = String(token).split(".");
      if (v !== "v1" || !iv || !tag || data === undefined) throw new Error("Unknown ciphertext format");
      const tagBuf = Buffer.from(tag, "base64");
      if (tagBuf.length !== 16) throw new Error("Invalid authentication tag");
      const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"), { authTagLength: 16 });
      d.setAuthTag(tagBuf);
      return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
    },
  };
}

const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

module.exports = { loadSecretKey, makeCipher, deriveKey, randomToken, sha256, safeEqual };
