/** Rules, categorisation, transfer pairing and merchant names. Pure functions on plain objects. */
import { detectCountry } from "./countries";
import { CARD_PAYMENT_PATTERN, KNOWN_LOGOS } from "./data";
import type { Cents } from "./money";
import type { Category, Rule, Transaction, TransactionView } from "./types";

const CARD_RE = new RegExp(CARD_PAYMENT_PATTERN, "i");
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A payment at a card terminal (till / pin): bills like energy or insurance are never paid that way. */
export function isCardPayment(t: { description?: string; counterparty?: string }): boolean {
  return CARD_RE.test(`${t.description || ""} ${t.counterparty || ""}`);
}

/** Turn what the user typed into a rule pattern: plain text is matched literally. */
export function rulePattern(text: string, asText = true): string {
  return asText ? escapeRegExp(text.trim()) : text.trim();
}

interface CompiledRule { rx: RegExp; categoryId: number; direction: Rule["direction"]; noCard: boolean }

export function compileRules(rules: Rule[]): CompiledRule[] {
  return [...rules]
    .sort((a, b) => b.priority - a.priority || a.id - b.id)
    .map((r) => {
      let rx: RegExp;
      try { rx = new RegExp(r.pattern, "i"); } catch { rx = new RegExp(escapeRegExp(r.pattern), "i"); }
      return { rx, categoryId: r.categoryId, direction: r.direction, noCard: r.noCard };
    });
}

export const normIban = (v: string | null | undefined) => (v || "").replace(/\s/g, "").toUpperCase();

/** The category the first matching rule gives this transaction, or null. */
export function matchCategory(
  t: Pick<Transaction, "amountCents" | "counterparty" | "description" | "counterIban" | "transferId">,
  rules: CompiledRule[], ownAccounts: Set<string>, transferCategoryId: number | null, isOwnName: (name: string) => boolean = () => false,
): number | null {
  if (transferCategoryId && (t.transferId || (t.counterIban && ownAccounts.has(normIban(t.counterIban))) || isOwnName(t.counterparty))) return transferCategoryId;
  const text = `${t.counterparty || ""} | ${t.description || ""}`;
  const direction = t.amountCents < 0 ? "out" : "in";
  const card = isCardPayment(t);
  for (const r of rules) {
    if (r.direction !== "any" && r.direction !== direction) continue;
    if (r.noCard && card) continue;
    if (r.rx.test(text)) return r.categoryId;
  }
  return null;
}

const dayNumber = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);

/**
 * Link money leaving one of your accounts to the same amount arriving on another of your
 * accounts within a few days (ING → Revolut). Both sides then count as a transfer, so the
 * money isn't counted twice as income and spending. Returns id → matching id.
 */
export function pairTransfers(txs: Transaction[], categories: Category[], maxDays = 5): Map<number, number> {
  const kind = new Map(categories.map((c) => [c.id, c.kind]));
  const pool = txs.filter((t) => !t.categoryManual || (t.categoryId !== null && kind.get(t.categoryId) === "transfer"));
  const sorted = [...pool].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
  const incoming = new Map<number, Transaction[]>();
  for (const t of sorted) if (t.amountCents > 0) {
    const list = incoming.get(t.amountCents) || [];
    list.push(t);
    incoming.set(t.amountCents, list);
  }
  const pairs = new Map<number, number>();
  for (const out of sorted) {
    if (out.amountCents >= 0) continue;
    let best: [number, Transaction] | null = null;
    for (const c of incoming.get(-out.amountCents) || []) {
      if (pairs.has(c.id) || (c.account || "") === (out.account || "")) continue;
      const gap = Math.abs(dayNumber(c.date) - dayNumber(out.date));
      if (gap <= maxDays && (!best || gap < best[0])) best = [gap, c];
    }
    if (best) { pairs.set(out.id, best[1].id); pairs.set(best[1].id, out.id); }
  }
  return pairs;
}

export interface CategorizeChange { id: number; categoryId: number | null; transferId: number | null }

/**
 * Re-run transfer pairing and rules over all transactions. Transactions you categorised by
 * hand keep their category. Returns only the rows that changed.
 * Your own accounts are the ones in your bank files plus `ownAccounts`: accounts you told the app
 * are yours (a savings or joint account you don't upload). Money to or from them is a transfer.
 */
export function categorizeAll(txs: Transaction[], rules: Rule[], categories: Category[], ownAccounts: string[] = [], ownNames: string[] = []): CategorizeChange[] {
  const pairs = pairTransfers(txs, categories);
  const compiled = compileRules(rules);
  const own = new Set([...txs.filter((t) => t.account).map((t) => normIban(t.account)), ...ownAccounts.map(normIban).filter(Boolean)]);
  const transfer = categories.find((c) => c.kind === "transfer");
  const kind = new Map(categories.map((c) => [c.id, c.kind]));
  const isOwnName = ownNameMatcher(ownNames);
  const changes: CategorizeChange[] = [];
  for (const t of txs) {
    const inPool = !t.categoryManual || (t.categoryId !== null && kind.get(t.categoryId) === "transfer");
    const transferId = inPool ? pairs.get(t.id) ?? null : t.transferId;
    let categoryId = t.categoryId;
    if (!t.categoryManual) categoryId = matchCategory({ ...t, transferId }, compiled, own, transfer?.id ?? null, isOwnName);
    if (categoryId !== t.categoryId || transferId !== t.transferId) changes.push({ id: t.id, categoryId, transferId });
  }
  return changes;
}

/** Countries for every transaction not set by hand. Home country is stored as null. */
export function detectCountries(txs: Transaction[], home: string): { id: number; country: string | null }[] {
  const changes: { id: number; country: string | null }[] = [];
  for (const t of txs) {
    if (t.countryManual) continue;
    let c = detectCountry([t.counterparty, t.description], t.foreignCurrency);
    if (c === home) c = null;
    if (c !== t.country) changes.push({ id: t.id, country: c });
  }
  return changes;
}

/** A short, rule-friendly merchant name: "CCV*Cafe de Jaren,PAS123" → "Cafe de Jaren". */
export function merchantKey(counterparty: string, description = ""): string {
  let n = counterparty || description || "";
  n = n.replace(/^(ccv|sumup|zettle_?|sumup ?\*|bck|pay\.nl|mollie|adyen|stripe|sp|paypal \*|google pay|apple pay)\s*\*\s*/i, "");
  n = n.replace(/,?\s*PAS\s*\d+.*$/i, "").replace(/\b(nr|ref|kenmerk)[:\s].*$/i, "").replace(/\s+\d[\d\s\-/]*$/, "");
  return n.replace(/^[\s,.\-*]+|[\s,.\-*]+$/g, "").slice(0, 60);
}

const KNOWN = KNOWN_LOGOS.map(([p, d]) => [new RegExp(p, "i"), d] as const);
const DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
export const isValidDomain = (d: string) => DOMAIN_RE.test(d || "");

/** The merchant's website (for its logo): your own setting first, then the built-in list. */
export function domainFor(merchant: string, text: string, overrides: Record<string, string>): string | null {
  const own = overrides[(merchant || "").toLowerCase()];
  if (own) return own;
  for (const [rx, domain] of KNOWN) if (rx.test(text)) return domain;
  return null;
}

export function cleanDomain(input: string): string {
  return input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
}

/** An IBAN as written by a bank or a person ("NL91 ABNA 0417 1643 00"), checked by shape only. */
export const looksLikeIban = (v: string | null | undefined) => /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(normIban(v));

/** "A.M. Ferreira", "AM FERREIRA", "Hr A M Ferreira" → "amferreira": letters only, for comparing names banks write differently. */
export const squashName = (v: string | null | undefined) => (v || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/^(dhr|mevr|hr|mw|mr|mrs|ms|sr|sra)\.?\s+/, "").replace(/[^a-z]/g, "");

/**
 * Your own names as banks write them (you, a joint account): money to or from them is a transfer
 * between your own accounts. A counterparty matches when its letters contain one of your names
 * (at least 6 letters, so a short name can't match half the world).
 */
export function ownNameMatcher(names: string[]): (counterparty: string | null | undefined) => boolean {
  const own = [...new Set(names.map(squashName).filter((n) => n.length >= 6))];
  if (!own.length) return () => false;
  return (cp) => { const c = squashName(cp); return c.length >= 6 && own.some((n) => c === n || c.includes(n)); };
}

export interface TransferSuggestion { key: string; name: string; counterIban: string; outCents: Cents; inCents: Cents; count: number; reason: "both_ways" | "round_amounts" }

/**
 * Payments that look like money moving between your own accounts but aren't recognised as such:
 * a counterparty you both pay and receive money from (another account of yours, or a joint one),
 * or a person you send round amounts to regularly. You confirm them; nothing changes by itself.
 */
export function transferSuggestions(views: TransactionView[], dismissed: Set<string> = new Set()): TransferSuggestion[] {
  const groups = new Map<string, TransferSuggestion & { round: number }>();
  for (const t of views) {
    if (t.transferId || t.categoryKind === "transfer") continue;
    if (!t.counterIban && !t.counterparty) continue;
    if (t.categoryFixed) continue; // mortgage, utilities, subscriptions…: real bills
    const key = t.counterIban ? normIban(t.counterIban) : squashName(t.counterparty);
    if (!key || dismissed.has(key)) continue;
    const g = groups.get(key) || { key, name: t.counterparty || t.counterIban, counterIban: t.counterIban ? normIban(t.counterIban) : "", outCents: 0, inCents: 0, count: 0, round: 0, reason: "both_ways" as const };
    if (t.amountCents < 0) { g.outCents -= t.amountCents; if (t.amountCents % 1000 === 0) g.round++; } else g.inCents += t.amountCents;
    g.count++;
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => (g.outCents > 0 && g.inCents > 0 && g.count >= 2) || (g.round >= 3 && g.inCents === 0 && looksLikePerson(g.name)))
    .map(({ round, ...g }) => ({ ...g, reason: g.inCents > 0 ? "both_ways" as const : "round_amounts" as const }))
    .sort((a, b) => b.outCents - a.outCents)
    .slice(0, 8);
}
/** A person or account holder rather than a shop: no digits, two to five words, no company words. */
function looksLikePerson(name: string): boolean {
  const n = name.trim();
  if (!n || /\d/.test(n) || /\b(b\.?v\.?|n\.?v\.?|ltd|gmbh|inc|lda|s\.?a\.?|bank|store|shop|online|www|\.com|\.nl)\b/i.test(n)) return false;
  const words = n.split(/\s+/).length;
  return words >= 2 && words <= 5;
}
