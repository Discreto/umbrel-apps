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

/** Dutch postcode (1234AB), used by PostNL for full details; null when not a postcode. */
export function cleanPostcode(raw: string): string | null {
  const p = raw.toUpperCase().split(" ").join("");
  if (!p) return "";
  return p.length === 6 && allDigits(p.slice(0, 4)) && allLetters(p.slice(4)) ? p : null;
}
