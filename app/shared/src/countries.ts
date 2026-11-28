/** Country data and detection of the country a transaction happened in. */
import { AMBIGUOUS_ISO3, COUNTRY_DATA } from "./data";

export interface Country { code: string; iso3: string; name: string }

export const COUNTRIES: Record<string, Country> = {};
const ISO3: Record<string, string> = {};
const NAMES: Record<string, string> = {};
const CURRENCY: Record<string, string> = {};
for (const [c2, c3, name, other, cur] of COUNTRY_DATA) {
  COUNTRIES[c2] = { code: c2, iso3: c3, name };
  ISO3[c3] = c2;
  for (const n of [name.toUpperCase(), ...other]) NAMES[n] = c2;
  if (cur !== "EUR" && !CURRENCY[cur]) CURRENCY[cur] = c2;
}
const NAMES_BY_LENGTH = Object.keys(NAMES).sort((a, b) => b.length - a.length);

export const stripAccents = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "");

export function countryList(): Country[] {
  return Object.values(COUNTRIES).sort((a, b) => a.name.localeCompare(b.name));
}

export const countryName = (code: string | null | undefined) => (code && COUNTRIES[code]?.name) || code || "";

export function currencyCountry(currency: string | null | undefined): string | null {
  return CURRENCY[(currency || "").toUpperCase()] || null;
}

/**
 * Return an ISO2 code if the transaction text points to a country, else null.
 * Signals, strongest first: "Land: PRT" markers (ABN AMRO), a trailing ISO3 code after a
 * merchant/city (card payments abroad), a country name at the end of a
 * "merchant CITY COUNTRY" segment, then a foreign currency.
 */
export function detectCountry(texts: (string | null | undefined)[], foreignCurrency?: string | null): string | null {
  const joined = stripAccents(texts.filter(Boolean).join(" | ")).toUpperCase();
  if (joined) {
    let m = joined.match(/\bLAND:\s*([A-Z]{3})\b/);
    if (m && ISO3[m[1]]) return ISO3[m[1]];
    m = joined.match(/\bLAND:\s*([A-Z][A-Z \-]+)/);
    if (m) {
      const nm = m[1].trim();
      for (const n of NAMES_BY_LENGTH) if (nm.startsWith(n)) return NAMES[n];
    }
    const segments = joined.split(/\s*\|\s*|,|>|\s{2,}/).map((s) => s.trim());
    for (const seg of segments) {
      const words = seg.match(/[A-Z]+/g) || [];
      if (words.length >= 2) {
        const last = words[words.length - 1];
        if (ISO3[last] && !AMBIGUOUS_ISO3.has(last)) return ISO3[last];
      }
    }
    // A country name only counts at the end of a "merchant CITY COUNTRY" segment,
    // so names like "Pizzeria Italia" or "India Palace" don't trigger it.
    for (const seg of segments) {
      const words = seg.match(/[A-Z\-]+/g) || [];
      if (words.length >= 3) {
        const tail = words.join(" ");
        for (const n of NAMES_BY_LENGTH) if (tail.endsWith(" " + n)) return NAMES[n];
      }
    }
  }
  return currencyCountry(foreignCurrency);
}
