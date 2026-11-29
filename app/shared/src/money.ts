/**
 * Money is always an integer number of cents. These helpers turn bank text into cents
 * without going through floating point, and back into text for display or export.
 */
export type Cents = number;

/** Round a/b to the nearest integer (halves away from zero). a and b are integers. */
export function divRound(a: number, b: number): number {
  if (b === 0) throw new Error("division by zero");
  const neg = (a < 0) !== (b < 0);
  const A = Math.abs(a), B = Math.abs(b);
  const q = Math.floor(A / B), r = A - q * B;
  const res = r * 2 >= B ? q + 1 : q;
  return neg ? -res : res;
}

/** An amount a person typed, written the Dutch way: "10.000" is ten thousand euros (dots in groups of
 *  three are thousands separators), "10,50" and "1.234,56" have cents. Anything else as parseCents. */
export function parseTypedCents(text: string): Cents | null {
  const t = text.trim();
  return parseCents(/^[-−]?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t);
}

/**
 * Parse an amount as written in a bank file into cents: "1.234,56", "1,234.56", "-12,50",
 * "+12.50", "€ 12,50", "(12.50)", "12.50-". Returns null when there is no number.
 * Works on the digits as text, so 0.1 + 0.2 style float errors can't happen.
 */
export function parseCents(value: unknown): Cents | null {
  if (value === null || value === undefined) return null;
  let s = String(value).trim();
  if (!s) return null;
  const negative = s.startsWith("-") || s.startsWith("−") || (s.startsWith("(") && s.endsWith(")")) || s.endsWith("-");
  s = s.replace(/[^\d,.]/g, "");
  if (!/\d/.test(s)) return null;
  const commas = (s.match(/,/g) || []).length, dots = (s.match(/\./g) || []).length;
  let intPart: string, frac = "";
  const splitAt = (sep: string) => { const i = s.lastIndexOf(sep); return [s.slice(0, i), s.slice(i + 1)]; };
  if (commas && dots) {
    [intPart, frac] = s.lastIndexOf(",") > s.lastIndexOf(".") ? splitAt(",") : splitAt(".");
  } else if (commas === 1) {
    [intPart, frac] = splitAt(",");
  } else if (dots === 1) {
    [intPart, frac] = splitAt(".");
  } else {
    intPart = s; // several identical separators = thousands separators, no decimals
  }
  intPart = intPart.replace(/[^\d]/g, "") || "0";
  frac = frac.replace(/[^\d]/g, "");
  let cents = parseInt(intPart, 10) * 100 + parseInt((frac + "00").slice(0, 2), 10);
  if (frac.length > 2 && parseInt(frac[2], 10) >= 5) cents += 1; // round half up on the 3rd decimal
  return negative ? -cents : cents;
}

/** Cents to a plain decimal string with a dot, e.g. -123456 → "-1234.56" (for CSV/JSON exports). */
export function centsToDecimal(c: Cents): string {
  const neg = c < 0, a = Math.abs(c);
  return `${neg ? "-" : ""}${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}`;
}

/** Display: € 1.234,56 (Dutch style). */
export function formatEuro(c: Cents, opts: { round?: boolean; sign?: boolean } = {}): string {
  const neg = c < 0, a = Math.abs(c);
  let euros = Math.floor(a / 100), cents = a % 100;
  if (opts.round) { if (cents >= 50) euros += 1; cents = 0; }
  const intTxt = String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const body = opts.round ? intTxt : `${intTxt},${String(cents).padStart(2, "0")}`;
  const sign = neg ? "-" : opts.sign && c > 0 ? "+" : "";
  return `${sign}€ ${body}`;
}

/** Percent with basis points: 159 bp → "1.59". Rates are stored as integer basis points. */
export function bpToPercentText(bp: number): string {
  return (bp / 100).toFixed(2);
}

/** "1.59" or "1,59" → 159 basis points (exact). */
export function parseBp(value: unknown): number | null {
  const c = parseCents(value);
  return c === null ? null : c; // same maths: two decimals → integer hundredths
}
