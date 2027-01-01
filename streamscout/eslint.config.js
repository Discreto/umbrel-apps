"use strict";
const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
  { ignores: ["node_modules/**", "data/**", "dist/**", "web/**"] }, // web/ is TypeScript, checked by tsc (npm run typecheck)
  js.configs.recommended,
  {
    files: ["server/**/*.js", "tests/**/*.js", "scripts/*.js", "eslint.config.js"],
    languageOptions: { sourceType: "commonjs", ecmaVersion: 2024, globals: { ...globals.node } },
  },
  {
    files: ["server/**/*.mjs"],
    languageOptions: { sourceType: "module", ecmaVersion: 2024, globals: { ...globals.node } },
  },
  {
    files: ["web/public/**/*.js", "scripts/test-page/**/*.js"],
    languageOptions: { sourceType: "script", ecmaVersion: 2024, globals: { ...globals.browser } },
  },
  {
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-restricted-properties": ["error",
        { property: "innerHTML", message: "Use textContent / UI.h() [A05-3]." },
        { property: "outerHTML", message: "Use DOM methods [A05-3]." },
        { object: "document", property: "write", message: "Not allowed [A05-3]." }],
    },
  },
];
