/**
 * Which sources the research trusts most, and which parts of a page the model reads.
 * Deterministic (no AI): the same page always gets the same rank and excerpt, so a report can be explained.
 *
 * SOURCE PRIORITY (the owner's order, 9 Dec 2026), judged from the web address alone:
 *   1 official organisation  – government/intergovernmental domains, or the domain of an organisation or place seen on the item
 *   2 museum                 3 historical archive
 *   4 manufacturer / brand   – the domain of a brand seen on the item
 *   5 official event website – the domain of an event seen on the item
 *   6 cultural institution   – foundations, libraries, universities, UNESCO, encyclopaedias
 *   7 reputable publication  – established newspapers and broadcasters, Wikipedia
 *   8 specialist collector database (Colnect, Numista, WorthPoint, Delcampe…)
 *   9 other: marketplaces, shops, blogs, forums (still shown, never trusted alone for the object's history)
 */

export const TIER_LABEL: Record<number, string> = {
  1: "Official organisation", 2: "Museum", 3: "Historical archive", 4: "Manufacturer or brand", 5: "Official event website",
  6: "Cultural institution", 7: "Reputable publication", 8: "Collector database", 9: "Other website",
};

/** What an item refers to. "work": a show, musical, film, series, book, album or artwork; "person": an artist, athlete… */
export interface Subject { name: string; type: "organisation" | "event" | "place" | "brand" | "work" | "person" }

const squash = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

/** The host without "www." and its registrable-ish label ("rio2016" for www.rio2016.com, "olympics" for olympics.com). */
const SOCIAL = /(^|\.)(facebook\.com|instagram\.com|x\.com|twitter\.com|linkedin\.com|youtube\.com|tiktok\.com|threads\.net)$/;
const SOCIAL_PATHS = new Set(["groups", "pages", "watch", "share", "photo", "photos", "posts", "events", "search", "hashtag", "company", "channel", "status", "story.php", "permalink.php", "profile.php", "reel", "reels", "explore", "people", "marketplace"]);
export function hostParts(url: string): { host: string; label: string } {
  let host = "";
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return { host: "", label: "" }; }
  const parts = host.split(".");
  // co.uk, com.pt, org.br…: the label is the part before the two-letter-country second level
  const label = parts.length >= 3 && parts.at(-2)!.length <= 3 && parts.at(-1)!.length === 2 ? parts.at(-3)! : parts.at(-2) ?? host;
  // a page on a social network is the account's own (1.18.0): facebook.com/nationaalcomite4en5mei is that organisation's
  if (SOCIAL.test(host)) {
    const first = (() => { try { return decodeURIComponent(new URL(url).pathname.split("/")[1] ?? "").replace(/^@/, "").toLowerCase(); } catch { return ""; } })();
    if (first.length >= 4 && !SOCIAL_PATHS.has(first)) return { host, label: first };
  }
  return { host, label };
}

/** The source's rank (1 best … 9) and the reason, from its address and the subjects seen on the item. */
export function sourceTier(url: string, subjects: Subject[]): { tier: number; kind: string } {
  const { host, label } = hostParts(url);
  const is = (re: RegExp) => re.test(host);
  const tier = ((): number => {
    if (is(/(^|\.)gov(\.[a-z]{2})?$|\.gouv\.|\.gob\.|\.gov\.|(^|\.)(int|mil)$|(^|\.)europa\.eu$|(^|\.)un\.org$/)) return 1;
    // the item's own organisation, brand, event or place: their own website
    // (the whole name squashed, "rio2016" in "Rio 2016 Olympic Games", or one of its words of 5+ letters, "olympic" in "olympics")
    const l = squash(label);
    if (l.length >= 4) {
      const hit = subjects.find((s) => {
        const n = squash(s.name);
        return (n.length >= 4 && (n.includes(l) || l.includes(n))) || s.name.split(/\s+/).map(squash).some((w) => w.length >= 5 && (l.startsWith(w) || w.startsWith(l)));
      });
      if (hit) return hit.type === "brand" ? 4 : hit.type === "event" || hit.type === "work" || hit.type === "person" ? 5 : 1;
    }
    if (is(/muse(u|um|o|e)|smithsonian|vam\.ac\.uk|britishmuseum|rijksmuseum|louvre|metmuseum|museu/)) return 2;
    if (is(/archive|arquivo|archiv|archivo|nationalarchives|europeana|loc\.gov|bnportugal|hemeroteca/)) return 3;
    if (is(/unesco|britannica|biblioteca|library|bibliotheque|fundacao|foundation|fondation|fundacion|instituto|institut|universit|\.edu$|\.ac\.[a-z]{2}$|cultura|culture/)) return 6;
    if (is(/wikipedia\.org$|bbc\.(co\.uk|com)$|reuters\.com$|apnews\.com$|theguardian\.com$|nytimes\.com$|ft\.com$|economist\.com$|nationalgeographic|publico\.pt$|expresso\.pt$|observador\.pt$|rtp\.pt$|dn\.pt$|jn\.pt$|lemonde\.fr$|elpais\.com$|spiegel\.de$|time\.com$|smithsonianmag\.com$/)) return 7;
    if (is(/colnect|numista|lastdodo|(^|\.)pacotada\.com$|worthpoint|delcampe|pinpics|lanyardworld|sugarpacket|zuckertuetchen|todocoleccion|catawiki|pintrader|pintradingdb|disneypins|pinbook/)) return 8;
    return 9;
  })();
  return { tier, kind: TIER_LABEL[tier]! };
}

export const STOP = new Set("the and for with from that this are was were has have its into about over under your our their them they what when where which while been being also than then there these those of to in on at by an a or as is it be not no www com http https".split(" "));

/** Words worth looking for in a page: from the item's text, logos, subjects and category (lowercase, 3+ letters). */
export function keywords(parts: string[]): string[] {
  const out = new Set<string>();
  // "Rio2016" on the item is "Rio 2016" on most pages: keep the word and its letter / digit parts
  for (const p of parts) for (const w of p.toLowerCase().normalize("NFC").split(/[^\p{L}\p{N}]+/u))
    for (const x of [w, ...w.split(/(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/u)]) if (x.length >= 3 && !STOP.has(x)) out.add(x);
  return [...out].slice(0, 40);
}

/**
 * The parts of a page that speak about the item: paragraphs scored by how many keywords they hold, the best
 * kept in page order, at most `max` characters. Keeps the model's reading short (a CPU reads ~1 page a minute).
 */
export function excerpt(text: string, words: string[], max: number): string {
  const paras = text.split(/\n+/).map((p) => p.trim()).filter((p) => p.length >= 40).slice(0, 600)
    .flatMap((p) => (p.length > 600 ? p.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [p] : [p])).map((p) => p.trim()).filter((p) => p.length >= 30 && p.length <= 900);
  const scored = paras.map((p, i) => {
    const low = p.toLowerCase();
    const score = words.reduce((n, w) => n + (low.includes(w) ? 1 : 0), 0);
    return { p, i, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  const keep: typeof scored = []; let size = 0;
  for (const x of scored) { if (size + x.p.length > max) continue; keep.push(x); size += x.p.length + 1; if (size >= max * 0.9) break; }
  return keep.sort((a, b) => a.i - b.i).map((x) => x.p).join("\n");
}

/** Lowercase letters and digits only, single spaces: how quotes are compared with sources. */
export const normal = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
