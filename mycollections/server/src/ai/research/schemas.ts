/**
 * The JSON shapes of the three AI steps (1.14.0). Gemini keeps its answer to them (structured output), so a fast
 * model can't wander into prose or invent keys; Ollama and Claude get the same shape from the prompt. Every value is
 * still untrusted and read key by key (pipeline.ts) [L-01]. "" or an empty list is always allowed: the prompts ask
 * for "" whenever something can't be seen or isn't stated, never a guess.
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
  condition: { type: "STRING", enum: ["new", "mint", "very good", "good", "fair", "poor", ""] },
  queries: list, local_query: str,
});

/** Step 3, one web page: is it about this item, and what does it say (READ). */
export const READ_SCHEMA = obj({
  same_item: { type: "BOOLEAN" },
  identity: str,
  claims: { type: "ARRAY", items: obj({ claim: str, about: { type: "STRING", enum: ["object", "subject"] }, quote: str }) },
  item: obj({ year: str, maker: str, series: str, catalogue: str, price: str, sold: { type: "BOOLEAN" }, rarity: { type: "STRING", enum: ["common", "uncommon", "rare", "very rare", "extremely rare", ""] } }),
});

/** Step 5, the description in both languages (WRITE). */
const parts = obj({ what: str, represents: str, details: str });
export const WRITE_SCHEMA = obj({ en: parts, pt: parts });
