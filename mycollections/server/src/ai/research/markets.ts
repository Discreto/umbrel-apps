/**
 * Local marketplaces and collector sites, by the country shown on the item or else the language of its text.
 * Used for one extra search (round 2) so items from all over the world are looked for where they are sold.
 * Deterministic: a fixed list, chosen from the observation only (never from a web page).
 */

/** countries: whole names (lower case); languages: how the language name starts ("portugu" for Portuguese) */
type Market = { countries: string[]; languages?: string[]; domains: string[] };

const MARKETS: Market[] = [
  { countries: ["portugal", "portuguese republic"], languages: ["portugu"], domains: ["olx.pt", "custojusto.pt", "ebay.es", "todocoleccion.net"] },
  { countries: ["brazil", "brasil"], domains: ["mercadolivre.com.br", "enjoei.com.br", "olx.com.br"] },
  { countries: ["spain", "espana", "españa"], languages: ["spanish", "castilian", "catalan"], domains: ["todocoleccion.net", "wallapop.com", "milanuncios.com", "ebay.es"] },
  { countries: ["mexico", "méxico", "argentina", "chile", "colombia", "peru", "perú", "uruguay"], domains: ["mercadolibre.com.mx", "mercadolibre.com.ar", "mercadolibre.cl", "mercadolibre.com.co"] },
  { countries: ["france", "monaco"], languages: ["french"], domains: ["leboncoin.fr", "ebay.fr", "delcampe.net"] },
  { countries: ["germany", "deutschland"], languages: ["german"], domains: ["kleinanzeigen.de", "ebay.de", "delcampe.net"] },
  { countries: ["austria", "österreich", "osterreich"], domains: ["willhaben.at", "ebay.at", "kleinanzeigen.de"] },
  { countries: ["switzerland", "schweiz", "suisse", "svizzera"], domains: ["ricardo.ch", "anibis.ch", "ebay.de"] },
  { countries: ["netherlands", "the netherlands", "holland", "nederland"], languages: ["dutch", "flemish"], domains: ["marktplaats.nl", "catawiki.com", "ebay.nl"] },
  { countries: ["belgium", "belgique", "belgië", "belgie"], domains: ["2dehands.be", "2ememain.be", "catawiki.com", "ebay.be"] },
  { countries: ["italy", "italia"], languages: ["italian"], domains: ["subito.it", "ebay.it", "catawiki.com"] },
  { countries: ["united kingdom", "uk", "great britain", "england", "scotland", "wales", "northern ireland", "ireland"], domains: ["ebay.co.uk", "ebay.ie", "worthpoint.com"] },
  { countries: ["united states", "usa", "us", "united states of america", "america"], domains: ["ebay.com", "etsy.com", "worthpoint.com"] },
  { countries: ["canada"], domains: ["ebay.ca", "kijiji.ca"] },
  { countries: ["australia", "new zealand"], domains: ["ebay.com.au", "gumtree.com.au", "trademe.co.nz"] },
  { countries: ["poland", "polska"], languages: ["polish"], domains: ["allegro.pl", "olx.pl"] },
  { countries: ["czech republic", "czechia", "slovakia"], languages: ["czech", "slovak"], domains: ["aukro.cz", "bazos.cz"] },
  { countries: ["sweden", "sverige"], languages: ["swedish"], domains: ["tradera.com", "blocket.se"] },
  { countries: ["norway", "norge"], languages: ["norwegian"], domains: ["finn.no"] },
  { countries: ["denmark", "danmark"], languages: ["danish"], domains: ["dba.dk", "lauritz.com"] },
  { countries: ["finland", "suomi"], languages: ["finnish"], domains: ["tori.fi", "huuto.net"] },
  { countries: ["greece", "hellas"], languages: ["greek"], domains: ["xe.gr", "ebay.com"] },
  { countries: ["turkey", "türkiye", "turkiye"], languages: ["turkish"], domains: ["sahibinden.com", "letgo.com"] },
  { countries: ["japan", "nippon"], languages: ["japanese"], domains: ["auctions.yahoo.co.jp", "jp.mercari.com", "ebay.com"] },
  { countries: ["south korea", "korea", "republic of korea"], languages: ["korean"], domains: ["bunjang.co.kr", "ebay.com"] },
  { countries: ["china", "hong kong", "taiwan", "singapore", "malaysia"], languages: ["chinese", "mandarin", "cantonese"], domains: ["carousell.com", "ruten.com.tw", "ebay.com"] },
  { countries: ["india"], languages: ["hindi"], domains: ["olx.in", "ebay.com"] },
  { countries: ["south africa"], domains: ["bobshop.co.za", "gumtree.co.za"] },
];

const low = (s: string) => s.trim().toLowerCase();

/** The local marketplaces for an item: by the country shown on it, else by the language of its text; [] when unknown. */
export function localMarkets(country: string, language: string): string[] {
  const c = low(country), l = low(language);
  const m = (c && MARKETS.find((x) => x.countries.includes(c))) || (l && !l.startsWith("english") ? MARKETS.find((x) => x.languages?.some((p) => l.startsWith(p))) : undefined);
  return m ? m.domains : [];
}

/** Marketplace websites: their pages are listings (never a price guide). */
const LISTING_SITES = ["ebay", "olx", "vinted", "todocoleccion.net", "delcampe.net", "catawiki", "custojusto.pt", "mercadolibre", "mercadolivre", "enjoei.com.br",
  "wallapop.com", "milanuncios.com", "leboncoin.fr", "kleinanzeigen.de", "willhaben.at", "ricardo.ch", "anibis.ch", "marktplaats.nl", "2dehands.be", "2ememain.be",
  "subito.it", "etsy.com", "kijiji.ca", "gumtree", "trademe.co.nz", "allegro.pl", "aukro.cz", "bazos.cz", "tradera.com", "blocket.se", "finn.no", "dba.dk",
  "lauritz.com", "tori.fi", "huuto.net", "xe.gr", "sahibinden.com", "letgo.com", "auctions.yahoo.co.jp", "mercari.com", "bunjang.co.kr", "carousell", "ruten.com.tw", "bobshop.co.za"];

/** Is this host a marketplace? A name with a dot is the host or its parent; one without (ebay) is any of its labels but the last (ebay.de, ebay.com.au). */
export function isListingHost(host: string): boolean {
  const h = host.toLowerCase(), labels = h.split(".").slice(0, -1);
  return LISTING_SITES.some((d) => (d.includes(".") ? h === d || h.endsWith(`.${d}`) : labels.includes(d)));
}
