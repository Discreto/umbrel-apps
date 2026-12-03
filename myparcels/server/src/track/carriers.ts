/**
 * Tracking numbers: cleaned up and recognised locally (PostNL and DHL first), only as a hint.
 * 17TRACK recognises the carrier itself when we don't know it.
 */
export interface CarrierHint { key: "postnl" | "dhl" | "other"; name: string }

/** Upper case, without spaces, dashes or dots; null when it can't be a tracking number. */
export function cleanNumber(raw: string): string | null {
  let out = "";
  for (const ch of raw.slice(0, 80).toUpperCase()) {
    if ((ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9")) out += ch;
    else if (ch !== " " && ch !== "-" && ch !== "." && ch !== "/") return null;
  }
  return out.length >= 6 && out.length <= 40 ? out : null;
}

const allDigits = (s: string) => s.length > 0 && [...s].every((c) => c >= "0" && c <= "9");
const allLetters = (s: string) => s.length > 0 && [...s].every((c) => c >= "A" && c <= "Z");

/** Best guess from the number's shape. The input is already cleaned (A-Z, 0-9, max 40 characters). */
export function guessCarrier(n: string): CarrierHint {
  // PostNL: 3S + 4 letters (sender code) + digits, e.g. 3SABCD123456789; KG/KX for parcels from abroad
  if (n.startsWith("3S") && n.length >= 13 && n.length <= 18 && allLetters(n.slice(2, 6)) && allDigits(n.slice(6))) return { key: "postnl", name: "PostNL" };
  if ((n.startsWith("KG") || n.startsWith("KX")) && n.length >= 12) return { key: "postnl", name: "PostNL" };
  // International post (UPU S10): 2 letters, 9 digits, 2 letters; NL at the end is PostNL
  if (n.length === 13 && allLetters(n.slice(0, 2)) && allDigits(n.slice(2, 11)) && allLetters(n.slice(11))) {
    return n.endsWith("NL") ? { key: "postnl", name: "PostNL" } : { key: "other", name: "" };
  }
  // DHL: JVGL / JJD / JD + digits (DHL Parcel, eCommerce), GM (eCommerce), 10-digit Express waybills
  if (n.startsWith("JVGL") || n.startsWith("JJD") || (n.startsWith("JD") && allDigits(n.slice(2)))) return { key: "dhl", name: "DHL" };
  if (n.startsWith("GM") && allDigits(n.slice(2)) && n.length >= 16) return { key: "dhl", name: "DHL" };
  if (allDigits(n) && n.length === 10) return { key: "dhl", name: "DHL Express" };
  return { key: "other", name: "" };
}

const dutch = (s: string) => { const p = s.split(" ").join(""); return p.length === 6 && allDigits(p.slice(0, 4)) && allLetters(p.slice(4)) ? p : null; };
const POSTCODE_CHARS = (s: string) => [...s].every((c) => (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === " " || c === "-");

/**
 * The postcode the package goes to, with its country, the way 17TRACK asks for it: Alpha-2 country code, a dash,
 * the postcode ("NL-1234AB", "FR-75001", "GB-SW1A 1AA"). A Dutch postcode on its own (1234 AB) gets "NL-".
 * "" when empty; null when it can't be one. Only A-Z, 0-9, spaces and dashes get through.
 */
export function cleanPostcode(raw: string): string | null {
  const s = raw.toUpperCase().trim().split(/\s+/).join(" ");
  if (!s) return "";
  if (s.length > 16 || !POSTCODE_CHARS(s)) return null;
  const m = /^([A-Z]{2}) ?- ?(.+)$/.exec(s);
  if (!m) { const nl = dutch(s); return nl ? `NL-${nl}` : null; }
  const country = m[1] ?? "", code = m[2] ?? "";
  if (country === "NL") { const nl = dutch(code); return nl ? `NL-${nl}` : null; }
  return code.length >= 2 && code.length <= 10 && /^[A-Z0-9]/.test(code) && /[A-Z0-9]$/.test(code) ? `${country}-${code}` : null;
}

/** Country and postcode of a saved postcode (also the older Dutch-only "1234AB"); null when there's none. */
export function postcodeParts(saved: string): { country: string; code: string } | null {
  const c = cleanPostcode(saved);
  return c ? { country: c.slice(0, 2), code: c.slice(3) } : null;
}

/**
 * The carrier's own tracking page for a number. Carriers build these links differently; the number is
 * already cleaned (A-Z, 0-9) and the postcode only has A-Z, 0-9, spaces and dashes, so nothing else gets into the
 * link. Unknown carriers get 17TRACK's page, which looks the number up itself.
 */
export function trackingUrl(carrier: string, number: string, postcode = ""): string {
  const c = carrier.toLowerCase().replace(/[^a-z0-9]/g, "");
  const n = encodeURIComponent(number), pp = postcodeParts(postcode);
  if (c.includes("postnl")) return pp ? `https://jouw.postnl.nl/track-and-trace/${n}-${pp.country}-${encodeURIComponent(pp.code.split(" ").join(""))}` : `https://jouw.postnl.nl/track-and-trace/${n}`;
  if (c.includes("dhl")) {
    if (c.includes("express") || (/^\d{10}$/.test(number))) return `https://www.dhl.com/nl-en/home/tracking/tracking-express.html?submit=1&tracking-id=${n}`;
    // DHL eCommerce / Parcel NL (JVGL…, JJD…, 3S… from DHL): the Dutch "my" page
    return `https://my.dhlecommerce.nl/home/tracktrace/${n}`;
  }
  if (c.includes("dpd")) return `https://tracking.dpd.de/status/nl_NL/parcel/${n}`;
  if (c.includes("gls")) return `https://gls-group.com/NL/nl/pakket-volgen?match=${n}`;
  if (c.includes("ups")) return `https://www.ups.com/track?loc=nl_NL&tracknum=${n}`;
  if (c.includes("fedex") || c.includes("tnt")) return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
  if (c.includes("amazon") || number.startsWith("TBA")) return `https://track.amazon.com/tracking/${n}`;
  if (c.includes("budbee")) return `https://tracking.budbee.com/${n}`;
  if (c.includes("bpost")) return `https://track.bpost.cloud/btr/web/#/search?itemCode=${n}&lang=nl`;
  if (c.includes("royalmail")) return `https://www.royalmail.com/track-your-item#/tracking-results/${n}`;
  if (c.includes("ctt")) return `https://www.ctt.pt/feapl_2/app/open/objectSearch/objectSearch.jspx?objects=${n}`;
  if (c.includes("deutschepost") || c.includes("dhlpaket")) return `https://www.dhl.de/de/privatkunden/pakete-empfangen/verfolgen.html?piececode=${n}`;
  if (c.includes("cainiao") || c.includes("aliexpress")) return `https://global.cainiao.com/newDetail.htm?mailNoList=${n}`;
  return `https://t.17track.net/en#nums=${n}`;
}
