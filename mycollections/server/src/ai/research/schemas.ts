/**
 * The JSON shapes of the three AI steps (1.14.0). Gemini keeps its answer to them (structured output), so a fast
 * model can't wander into prose or invent keys; Ollama and Claude get the same shape from the prompt. Every value is
 * still untrusted and read key by key (pipeline.ts) [L-01]. "" or an empty list is always allowed: the prompts ask
 * for "" whenever something can't be seen or isn't stated, never a guess. Gemini refuses "" as an enum value, so
 * fields that may be "" (condition, rarity) are plain strings, checked against their lists when read (1.14.2).
 */
import type { Schema } from "../gemini.js";

const str: Schema = { type: "STRING" };
const list: Schema = { type: "ARRAY", items: str };
const obj = (properties: Record<string, Schema>): Schema => ({ type: "OBJECT", properties, required: Object.keys(properties) });

/** Step 1, the photos: what is visible (LOOK). */
export const LOOK_SCHEMA = obj({
  category: str, name: str, summary: str,
  text: { type: "ARRAY", items: obj({ text: str, clear: { type: "BOOLEAN" } }) },
  logos: list, colours: list, materials: list, features: list, dates: list, marks: list, numbers: list,
  language: str, country: str,
  subjects: { type: "ARRAY", items: obj({ name: str, type: { type: "STRING", enum: ["organisation", "event", "place", "brand", "work", "person"] }, basis: { type: "STRING", enum: ["observed"] } }) },
  condition: str,
  queries: list, local_query: str, visual_words: list,
});

/** Step 3, one web page: is it about this item, and what does it say (READ). */
export const READ_SCHEMA = obj({
  same_item: { type: "BOOLEAN" },
  identity: str,
  claims: { type: "ARRAY", items: obj({ claim: str, about: { type: "STRING", enum: ["object", "subject"] }, quote: str }) },
  item: obj({ year: str, maker: str, series: str, catalogue: str, price: str, sold: { type: "BOOLEAN" }, rarity: str }),
  // 1.17.0: the campaign's or series' organiser, how many were made, a price of the same series
  context: obj({ issuer: str, quantity: str, price: str, pack: str, series: str, period: str, distribution: str }),
});

/** Step 5, the description in both languages (WRITE). */
const parts = obj({ what: str, represents: str, details: str, collector: str });
export const WRITE_SCHEMA = obj({ en: parts, pt: parts });

/** Step 2b (1.18.0): what the first results call the product, and its issuer. */
export const IDENTIFY_SCHEMA = obj({ names: list, issuer: str });

/** Agentic research (1.19.0), step 2: the model writes the searches. */
export const QUERIES_SCHEMA = obj({ queries: list, series: str });
/** Agentic research (1.19.0), step 3: every search result at once, read together. */
const field = obj({ value: str, sources: list });
export const SYNTH_SCHEMA = obj({
  relevant: list,
  ignored: { type: "ARRAY", items: obj({ id: str, why: str }) },
  identity: str,
  fields: obj({ year: field, maker: field, series: field, country: field, rarity: field, catalogue: field }),
  prices: { type: "ARRAY", items: obj({ text: str, source: str, pack: str, sold: { type: "BOOLEAN" }, exact: { type: "BOOLEAN" } }) },
  facts: { type: "ARRAY", items: obj({ claim: str, about: { type: "STRING", enum: ["object", "subject"] }, sources: list, quote: str }) },
});
