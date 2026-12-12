import path from "node:path";
import { z } from "zod";

// All deployment-time configuration. Product settings live in the database and are changed from the UI.
const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  HOST: z.string().min(1).max(255).default("0.0.0.0"),
  DATA_DIR: z
    .string()
    .default("/data")
    .refine((p) => path.isAbsolute(p), "DATA_DIR must be an absolute path"),
  // Optional. Umbrel passes a derive_entropy value. Without it a key is generated once into DATA_DIR/secret.key.
  SECRET_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64,}$/, "SECRET_KEY must be at least 64 hex characters")
    .optional(),
  // Optional: turns on flights from forwarded e-mails (flights/inbound.ts). The Email Worker signs with the same value.
  INBOUND_EMAIL_SECRET: z
    .string()
    .regex(/^[0-9a-fA-F]{64,128}$/, "INBOUND_EMAIL_SECRET must be 64 to 128 hex characters")
    .optional(),
  // Optional: the address people forward to, shown in Settings (display only).
  INBOUND_EMAIL_ADDRESS: z.string().max(254).regex(/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/, "INBOUND_EMAIL_ADDRESS must be an e-mail address").optional(),
  // Number of reverse-proxy hops to trust for X-Forwarded-* (0 = none).
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse({
    PORT: env.PORT || undefined,
    HOST: env.HOST || undefined,
    DATA_DIR: env.DATA_DIR || undefined,
    SECRET_KEY: env.SECRET_KEY || undefined,
    TRUST_PROXY: env.TRUST_PROXY || undefined,
    INBOUND_EMAIL_SECRET: env.INBOUND_EMAIL_SECRET || undefined,
    INBOUND_EMAIL_ADDRESS: env.INBOUND_EMAIL_ADDRESS || undefined,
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
