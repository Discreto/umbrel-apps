import path from "node:path";
import { z } from "zod";

// All deployment-time configuration. Product settings (API key, model,
// retention) live in the database and are changed from the UI.
const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  HOST: z.string().min(1).max(255).default("0.0.0.0"),
  DATA_DIR: z
    .string()
    .default("/data")
    .refine((p) => path.isAbsolute(p), "DATA_DIR must be an absolute path"),
  // Optional. Umbrel passes a derive_entropy value. Without it a key is
  // generated once into DATA_DIR/secret.key.
  SECRET_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64,}$/, "SECRET_KEY must be at least 64 hex characters")
    .optional(),
  // Number of reverse-proxy hops to trust for X-Forwarded-* (0 = none).
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  // Host of the AI API. Fixed allowlist; not user-supplied (no SSRF surface).
  AI_API_BASE: z.enum(["https://api.anthropic.com"]).default("https://api.anthropic.com"),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse({
    PORT: env.PORT || undefined,
    HOST: env.HOST || undefined,
    DATA_DIR: env.DATA_DIR || undefined,
    SECRET_KEY: env.SECRET_KEY || undefined,
    TRUST_PROXY: env.TRUST_PROXY || undefined,
    AI_API_BASE: env.AI_API_BASE || undefined,
  });
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new ConfigError(problems);
  }
  return parsed.data;
}

export class ConfigError extends Error {
  constructor(public problems: string[]) {
    super("Invalid configuration: " + problems.join("; "));
  }
}
