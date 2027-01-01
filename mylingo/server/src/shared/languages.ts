/** The languages to practise and to explain in. Shared by the server (validation, prompts) and the web app. */
export interface Language { id: string; /** English name, also what the AI is told */ name: string; /** flag */ country: string; /** for the browser's voices */ locale: string; /** extra advice for the AI */ hint: string }
export const LANGUAGES: readonly Language[] = [
  { id: "nl", name: "Dutch", country: "NL", locale: "nl-NL", hint: "Use the Dutch of the Netherlands. Give nouns with their article (de or het)." },
  { id: "en", name: "English", country: "GB", locale: "en-GB", hint: "Use British English spelling and words." },
  { id: "pt", name: "Portuguese", country: "PT", locale: "pt-PT", hint: "Use European Portuguese, never Brazilian Portuguese. Give nouns with their article (o or a)." },
  { id: "es", name: "Spanish", country: "ES", locale: "es-ES", hint: "Use the Spanish of Spain. Give nouns with their article (el or la)." },
  { id: "fr", name: "French", country: "FR", locale: "fr-FR", hint: "Use the French of France. Give nouns with their article (le or la, un or une before a vowel)." },
  { id: "de", name: "German", country: "DE", locale: "de-DE", hint: "Use the German of Germany. Give nouns with their article (der, die or das)." },
  { id: "it", name: "Italian", country: "IT", locale: "it-IT", hint: "Give nouns with their article (il, lo or la)." },
];
export const LANGUAGE_IDS = LANGUAGES.map((l) => l.id);
export const languageOf = (id: string): Language => LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0]!;

export const LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
export type Level = (typeof LEVELS)[number];
/** What a level means: shown to the person (translated) and told to the AI. */
export const LEVEL_TEXT: Record<Level, string> = {
  A1: "Beginner: very short sentences and everyday words",
  A2: "Elementary: simple sentences about familiar things",
  B1: "Intermediate: can manage most everyday situations",
  B2: "Upper intermediate: can discuss most subjects",
  C1: "Advanced: fluent, works on nuance",
};

export const EXPLAIN = ["en-GB", "pt-PT"] as const;
export type Explain = (typeof EXPLAIN)[number];
export const EXPLAIN_NAME: Record<Explain, string> = { "en-GB": "British English", "pt-PT": "European Portuguese (Portugal, not Brazil)" };
