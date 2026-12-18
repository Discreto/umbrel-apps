/**
 * The issuer of a promotional item and its country (1.20.3). A Dutch supermarket pin reading "MEXICO" shows Mexico's
 * football shirt (the motif); it comes from the Netherlands (the issuer). The photo step often gives the motif's
 * country, which sent the searches to Mexican marketplaces and dropped marktplaats.nl as "another country".
 *
 * A fixed list of retailers, petrol stations and post offices known for collectible campaigns, each tied to one
 * country. Only chains that exist in one country are listed (no Lidl, Aldi, Spar, Shell): for those the photo's
 * reading stands. Matched as whole words on what the item shows; no web content decides what counts.
 */
export interface Issuer { name: string; country: string; language: string }

/** [name as written, other spellings…], country (canonical, as countries.ts), language (as the photo step names it) */
const LIST: [string[], string, string][] = [
  // the Netherlands
  [["Vomar"], "netherlands", "Dutch"], [["Albert Heijn"], "netherlands", "Dutch"], [["Jumbo"], "netherlands", "Dutch"],
  [["Dirk van den Broek"], "netherlands", "Dutch"], [["Hoogvliet"], "netherlands", "Dutch"], [["DekaMarkt", "Deka Markt"], "netherlands", "Dutch"],
  [["Poiesz"], "netherlands", "Dutch"], [["Nettorama"], "netherlands", "Dutch"], [["Jan Linders"], "netherlands", "Dutch"],
  [["C1000"], "netherlands", "Dutch"], [["Super de Boer"], "netherlands", "Dutch"], [["Edah"], "netherlands", "Dutch"], [["Konmar"], "netherlands", "Dutch"],
  [["Hema"], "netherlands", "Dutch"], [["Blokker"], "netherlands", "Dutch"], [["Kruidvat"], "netherlands", "Dutch"], [["Etos"], "netherlands", "Dutch"],
  [["TinQ"], "netherlands", "Dutch"],
  [["PostNL"], "netherlands", "Dutch"], [["KNVB"], "netherlands", "Dutch"],
  // Belgium
  [["Delhaize"], "belgium", "Dutch"], [["Colruyt"], "belgium", "Dutch"],
  // Portugal
  [["Continente"], "portugal", "Portuguese"], [["Pingo Doce"], "portugal", "Portuguese"], [["Minipreço", "Minipreco"], "portugal", "Portuguese"],
  [["Galp"], "portugal", "Portuguese"], [["CTT", "CTT Correios"], "portugal", "Portuguese"], [["FPF"], "portugal", "Portuguese"],
  // Spain
  [["Mercadona"], "spain", "Spanish"], [["El Corte Inglés", "El Corte Ingles"], "spain", "Spanish"], [["Correos"], "spain", "Spanish"],
  // Germany
  [["Edeka"], "germany", "German"], [["Rewe"], "germany", "German"], [["Deutsche Post"], "germany", "German"],
];

/** A name counts as written ("Vomar") or in capitals ("VOMAR"), as a whole word: "continente" in a sentence is not the chain. */
const capitalised = (w: string, text: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(text);

/** The issuer the item shows (in its text, logos, marks or subjects), or null. */
export function issuerOf(shown: string[]): Issuer | null {
  const text = shown.join(" \n ");
  for (const [names, country, language] of LIST) {
    for (const n of names) {
      if (capitalised(n, text) || capitalised(n.toUpperCase(), text)) return { name: names[0]!, country, language };
    }
  }
  return null;
}
