"use strict";
// Startup configuration. Validated once; on a bad value we log a clear message and exit [A02-4].

const fs = require("node:fs");
const path = require("node:path");

class ConfigError extends Error {}

function loadConfig(env = process.env) {
  const errors = [];
  const nodeEnv = env.NODE_ENV || "production";
  if (!["production", "development", "test"].includes(nodeEnv)) errors.push(`NODE_ENV must be production, development or test (got "${nodeEnv}")`);

  const port = Number(env.PORT || 3000);
  const minPort = nodeEnv === "test" ? 0 : 1; // port 0 (random) only for tests
  if (!Number.isInteger(port) || port < minPort || port > 65535) errors.push(`PORT must be a number from 1 to 65535 (got "${env.PORT}")`);

  const host = env.HOST || "0.0.0.0";
  if (!/^[0-9a-fA-F.:]+$|^[a-zA-Z0-9.-]+$/.test(host)) errors.push(`HOST is not a valid address (got "${host}")`);

  const dataDir = env.DATA_DIR || "/data";
  if (!path.isAbsolute(dataDir)) errors.push(`DATA_DIR must be an absolute path (got "${dataDir}")`);

  const secretKey = env.SECRET_KEY || "";
  if (secretKey && !/^[0-9a-fA-F]{64,}$/.test(secretKey)) errors.push("SECRET_KEY must be at least 64 hex characters (Umbrel's derive_entropy output)");

  const homeCountry = (env.HOME_COUNTRY || "NL").toUpperCase();
  if (!/^[A-Z]{2}$/.test(homeCountry)) errors.push(`HOME_COUNTRY must be a 2-letter country code (got "${env.HOME_COUNTRY}")`);

  // Upstream base URLs can only be overridden in tests, so production can never be pointed at an internal host.
  let testBases = null;
  if (env.STREAMSCOUT_TEST_BASES) {
    if (nodeEnv !== "test") errors.push("STREAMSCOUT_TEST_BASES is only allowed when NODE_ENV=test");
    else {
      try { testBases = JSON.parse(env.STREAMSCOUT_TEST_BASES); } catch { errors.push("STREAMSCOUT_TEST_BASES is not valid JSON"); }
    }
  }

  if (!errors.length) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.accessSync(dataDir, fs.constants.W_OK);
    } catch {
      errors.push(`DATA_DIR "${dataDir}" is not writable by this user (uid ${process.getuid?.() ?? "?"}). Check the volume mount and ownership.`);
    }
  }

  if (errors.length) throw new ConfigError("Invalid configuration:\n  - " + errors.join("\n  - "));
  return Object.freeze({ nodeEnv, port, host, dataDir, secretKey, homeCountry, testBases, isTest: nodeEnv === "test" });
}

module.exports = { loadConfig, ConfigError };
