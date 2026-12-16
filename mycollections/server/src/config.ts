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
  // Gemini's model when Gemini is chosen in Settings → AI (1.14.0); default gemini-3.5-flash-lite
  GEMINI_MODEL: z.string().regex(/^gemini-[a-z0-9][a-z0-9.-]{1,60}$/, "GEMINI_MODEL must be a Gemini model name, e.g. gemini-3.5-flash-lite").optional(),
  // the web search service for a fresh install (its key in Settings → APIs, or RAPIDAPI_KEY for RapidAPI)
  SEARCH_PROVIDER: z.enum(["none", "tavily", "rapidapi", "brave", "serper", "searxng"]).optional(),
  // Google Lens / Cloud Vision as a fallback when the text searches find no page about the item
  ENABLE_LENS_FALLBACK: z.enum(["true", "false", "1", "0"]).default("true").transform((v) => v === "true" || v === "1"),
};
const aiSchema = z.object(AI_DEFAULTS);
export type AiDefaults = z.infer<typeof aiSchema>;
/** The AI defaults from the environment; an invalid value is ignored here, alone (loadConfig refuses it at startup). */
export function aiDefaults(env: NodeJS.ProcessEnv = process.env): AiDefaults {
  const raw = Object.fromEntries((Object.keys(AI_DEFAULTS) as (keyof typeof AI_DEFAULTS)[]).map((k) => [k, env[k] || undefined])) as Record<keyof typeof AI_DEFAULTS, string | undefined>;
  for (const k of Object.keys(raw) as (keyof typeof AI_DEFAULTS)[]) if (!AI_DEFAULTS[k].safeParse(raw[k]).success) raw[k] = undefined;
  return aiSchema.parse(raw);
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
    GEMINI_MODEL: env.GEMINI_MODEL || undefined,
    SEARCH_PROVIDER: env.SEARCH_PROVIDER || undefined,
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
