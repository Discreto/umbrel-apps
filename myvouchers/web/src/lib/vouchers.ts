/** Vouchers as the API sends them, the calls, and how amounts and expiry dates are shown. */
import { api } from "./api";
import { locale, plural, t } from "./i18n";

export interface Offer { title: string; url: string; price: number | null; foundAt: number }
export interface Voucher {
  id: string; organisation: string; title: string; website: string; currency: string;
  amount: number | null; balance: number | null; expiresOn: string | null; daysLeft: number | null;
  hasCode: boolean; codeHint: string; hasPin: boolean; note: string;
  status: "active" | "used"; usedAt: number | null; expired: boolean; remind: boolean;
  offersUrl: string; offersKeywords: string; offersCheckedAt: number | null; offersError: string;
  createdAt: number; updatedAt: number;
  offers?: { items: Offer[]; watching: number };
}

export const listVouchers = (scope: "active" | "archive") => api<{ vouchers: Voucher[] }>("GET", `/api/vouchers?scope=${scope}`).then((r) => r.vouchers);
export const getVoucher = (id: string) => api<{ voucher: Voucher }>("GET", `/api/vouchers/${encodeURIComponent(id)}`).then((r) => r.voucher);
/** Lists and the side panel reload when a voucher changes anywhere. */
export const vouchersChanged = () => window.dispatchEvent(new Event("vouchers-changed"));

/** "€50.00" / "50,00 €" in the app's language; "" without an amount. */
export function money(cents: number | null | undefined, currency: string): string {
  if (cents === null || cents === undefined) return "";
  try { return new Intl.NumberFormat(locale(), { style: "currency", currency }).format(cents / 100); }
  catch { return `${(cents / 100).toFixed(2)} ${currency}`; }
}
/** What's left on it (the balance, or the full amount when no balance was given). */
export const valueOf = (v: Pick<Voucher, "balance" | "amount">) => v.balance ?? v.amount;

export type Tone = "neutral" | "positive" | "warning" | "negative";
export const TONE: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  positive: "bg-positive/10 text-positive",
  warning: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  negative: "bg-negative/10 text-negative",
};

/** The pill on a voucher: used, expired, expires today / in n days, or valid until a date. */
export function expiryOf(v: Voucher): { label: string; tone: Tone } {
  if (v.status === "used") return { label: t("Used"), tone: "neutral" };
  if (v.expired) return { label: t("Expired"), tone: "negative" };
  const d = v.daysLeft;
  if (d === null) return { label: t("No expiry date"), tone: "positive" };
  if (d === 0) return { label: t("Expires today"), tone: "negative" };
  if (d === 1) return { label: t("Expires tomorrow"), tone: "negative" };
  if (d <= 60) return { label: plural(d, "{n} day left", "{n} days left"), tone: d <= 7 ? "negative" : d <= 30 ? "warning" : "positive" };
  return { label: t("Valid"), tone: "positive" };
}

/** Euros typed as "12,50" or "12.50" → cents; "" → null; NaN when it isn't an amount. */
export function parseMoney(s: string): number | null {
  const v = s.trim().replace(/\s|€/g, "");
  if (!v) return null;
  const norm = /,\d{1,2}$/.test(v) ? v.replace(/\./g, "").replace(",", ".") : v.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(norm)) return NaN;
  return Math.round(Number(norm) * 100);
}
/** cents → "12.50" (or "12,50" in Portuguese) for an input. */
export const moneyInput = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2).replace(".", locale() === "pt-PT" ? "," : "."));

/** An organisation for the picker: the person's own (from their vouchers) and the ones MyVouchers knows. */
export interface Organisation { name: string; website: string; offersUrl: string; logo: string | null; mine: boolean }
export const listOrganisations = () => api<{ organisations: Organisation[] }>("GET", "/api/organisations").then((r) => r.organisations);
/** Looks on a website (from the Umbrel) for its offers feed or page. */
export const discoverOffers = (website: string) => api<{ offersUrl: string; kind: "feed" | "page" | null }>("POST", "/api/organisations/discover", { website });

/** The host whose logo is shown for a website ("www.ikea.com"), or null. */
export function logoHost(website: string | null | undefined): string | null {
  if (!website) return null;
  try { const u = new URL(website); return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.toLowerCase() : null; } catch { return null; }
}
