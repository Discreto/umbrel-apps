/** Rough language of a CV (English, Dutch, Portuguese, German, French, Spanish) by counting common words; no regex on the text. */
const COMMON: Record<string, string[]> = {
  English: ["the", "and", "with", "for", "of", "experience", "in", "to", "years"],
  Dutch: ["de", "het", "en", "van", "met", "een", "voor", "ervaring", "jaar"],
  Portuguese: ["de", "e", "com", "para", "em", "da", "do", "experiência", "anos"],
  German: ["und", "der", "die", "mit", "für", "von", "erfahrung", "jahre", "ich"],
  French: ["et", "de", "la", "le", "avec", "pour", "des", "expérience", "ans"],
  Spanish: ["y", "de", "con", "para", "en", "la", "el", "experiencia", "años"],
};

export function cvLanguage(text: string): string {
  const counts = new Map<string, number>();
  let w = "";
  const flush = () => { if (w) counts.set(w, (counts.get(w) ?? 0) + 1); w = ""; };
  for (const ch of text.slice(0, 20_000).toLowerCase()) { if (ch.trim() === "" || ",.;:()[]/|!?\"'-".includes(ch)) flush(); else w += ch; }
  flush();
  let best = "", top = 0;
  for (const [lang, list] of Object.entries(COMMON)) {
    const n = list.reduce((a, x) => a + (counts.get(x) ?? 0), 0);
    if (n > top) { top = n; best = lang; }
  }
  return top >= 5 ? best : "";
}
