/** Words and small helpers the Subscriptions screens share. */
import type { Period, SavingTip, SubscriptionItem, SubscriptionStats, LinkSuggestion } from "@finances/shared";
import { currentLang, plural, t } from "@/lib/i18n";
import { money } from "@/lib/format";

export interface ScreenData {
  items: SubscriptionItem[]; household: string; year: number; years: number[]; today: string; totals: Record<string, any>; linkSuggestions: LinkSuggestion[];
  stats: SubscriptionStats; tips: SavingTip[]; budgetCents: number | null; currencies: string[]; ratesDate: string | null;
}

const ONE: Record<Period, string> = { daily: "day", weekly: "week", monthly: "month", quarterly: "quarter", yearly: "year" };
const MANY: Record<Period, string> = { daily: "{n} days", weekly: "{n} weeks", monthly: "{n} months", quarterly: "{n} quarters", yearly: "{n} years" };
export const PERIOD_IDS = Object.keys(ONE) as Period[];
/** "month", "2 months", "quarter"… */
export const cycleLabel = (period: Period, n = 1) => (n > 1 ? t(MANY[period], { n }) : t(ONE[period]));
/** The unit on its own, for the cycle picker: "month" or, after a number above 1, "months". */
export const unitLabel = (period: Period, n: number) => (n > 1 ? t(MANY[period], { n: "" }).trim() : t(ONE[period]));
export const whenLabel = (days: number) => (days === 0 ? t("today") : days === 1 ? t("tomorrow") : days < 0 ? plural(-days, "{n} day ago", "{n} days ago") : t("in {n} days", { n: days }));
export const groupLabel = (g: string) => (g ? t(g) : t("No category"));
export const methodLabel = (m: string) => m || t("Not filled in");

/** "US$ 20.00" for a price in another currency; euros as everywhere else in the app. */
export const priceLabel = (cents: number, currency: string) => (currency === "EUR" ? money(cents)
  : new Intl.NumberFormat(currentLang(), { style: "currency", currency, currencyDisplay: "symbol" }).format(cents / 100));

/** What PUT /subscriptions takes, from an item as it is, with changes. A price that follows the bank payments stays that way. */
export const payload = (i: Partial<SubscriptionItem>, change: Record<string, unknown> = {}) => ({
  id: i.id ?? null, key: i.key || null, name: i.name, amountCents: i.source === "bank" && !i.ownPrice ? null : i.priceCents ?? null, currency: i.currency ?? "EUR",
  period: i.period, intervalCount: i.intervalCount ?? 1, payDay: i.payDay ?? "", notes: i.notes ?? "", shared: !!i.shared, ended: !!i.ended, hidden: !!i.hidden, catalogId: i.catalogId ?? "",
  startDate: i.startDate ?? "", remindDays: i.remindDays ?? null, category: i.ownGroup ?? "", paymentMethod: i.ownPaymentMethod ?? "", url: i.url ?? "", autoRenew: i.autoRenew ?? true,
  cancelBy: i.cancelBy ?? "", replacedBy: i.replacedBy ?? null, ...change,
});
