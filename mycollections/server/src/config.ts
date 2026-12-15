import path from "node:path";
import { z } from "zod";

const MODEL = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,80}(:[A-Za-z0-9._-]{1,40})?$/;
// Optional defaults for Settings → AI (1.9.0). Settings saved in the app win; these only fill a fresh install,
// so normal setup still needs no .env edits [U-02].
const AI_DEFAULTS = {
  // the vision model reads the photo (step 1 only)
  OLLAMA_VISION_MODEL: z.string().regex(MODEL, "OLLAMA_VISION_MODEL must be an Ollama model name").optional(),
  // the text model writes the searches' reading and the description; empty = the vision model does everything
  OLLAMA_TEXT_MODEL: z.string().regex(MODEL, "OLLAMA_TEXT_MODEL must be an Ollama model name").optional(),
  // Google Lens / Cloud Vision as a fallback when the text searches find no page about the item
  ENABLE_LENS_FALLBACK: z.enum(["true", "false", "1", "0"]).default("true").transform((v) => v === "true" || v === "1"),
};
const aiSchema = z.object(AI_DEFAULTS);
export type AiDefaults = z.infer<typeof aiSchema>;
/** The AI defaults from the environment; an invalid value is ignored here (loadConfig refuses it at startup). */
export function aiDefaults(env: NodeJS.ProcessEnv = process.env): AiDefaults {
  const pick = (k: keyof typeof AI_DEFAULTS) => env[k] || undefined;
  const r = aiSchema.safeParse({ OLLAMA_VISION_MODEL: pick("OLLAMA_VISION_MODEL"), OLLAMA_TEXT_MODEL: pick("OLLAMA_TEXT_MODEL"), ENABLE_LENS_FALLBACK: pick("ENABLE_LENS_FALLBACK") });
  return r.success ? r.data : { ENABLE_LENS_FALLBACK: true };
}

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
  // Number of reverse-proxy hops to trust for X-Forwarded-* (0 = none).
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  ...AI_DEFAULTS,
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse({
    PORT: env.PORT || undefined,
    HOST: env.HOST || undefined,
    DATA_DIR: env.DATA_DIR || undefined,
    SECRET_KEY: env.SECRET_KEY || undefined,
    TRUST_PROXY: env.TRUST_PROXY || undefined,
    OLLAMA_VISION_MODEL: env.OLLAMA_VISION_MODEL || undefined,
    OLLAMA_TEXT_MODEL: env.OLLAMA_TEXT_MODEL || undefined,
    ENABLE_LENS_FALLBACK: env.ENABLE_LENS_FALLBACK || undefined,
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
