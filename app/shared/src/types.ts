/** Types shared by the server (Hono) and the web app (React). All money is in integer cents. */
import type { Cents } from "./money";

export type CategoryKind = "expense" | "income" | "transfer";
export type Direction = "any" | "out" | "in";
export type AccountKind = "bank" | "savings" | "investment" | "other";
export type MortgageType = "annuity" | "linear" | "interest_only";
export type ExtraMode = "term" | "payment";
export type Period = "daily" | "weekly" | "monthly" | "quarterly" | "yearly";

export interface Account {
  account: string;            // IBAN / account name from the bank files, or a name you made up
  name: string;
  kind: AccountKind;
  hidden: boolean;            // left out of net worth
  manualBalanceCents: Cents | null;
  manualDate: string | null;
}

export interface AccountInfo extends Account {
  count: number;
  first: string | null;
  last: string | null;
  transfers: number;
  balanceCents: Cents | null;
  balanceDate: string | null;
  balanceSource: "bank file" | "entered by you" | "your holdings" | null;
  hasTransactions: boolean;
}

/** What an account or the home was worth on a day: kept each time you enter one, or added for an earlier date. */
export interface Valuation { id: number; subject: "account" | "home"; account: string; date: string; valueCents: Cents }

export interface Goal {
  id: number;
  name: string;
  targetCents: Cents;
  targetDate: string;         // "" = no date
  account: string;            // follows this account's balance; "" = savedCents, typed by you
  savedCents: Cents;
}

export interface Category {
  id: number;
  name: string;
  color: string;
  kind: CategoryKind;
  fixed: boolean;             // fixed costs are left out of holiday totals
  icon: string;
  parentId: number | null;    // e.g. Energy belongs to Utilities
  budgetCents: number | null; // per month, main expense categories only
}

export interface Rule {
  id: number;
  pattern: string;            // regular expression, matched case-insensitively
  categoryId: number;
  direction: Direction;
  priority: number;           // your own rules 100, built-ins 0
  builtin: boolean;
  noCard: boolean;            // skip payments at a card terminal (bills aren't paid at a till)
}

export interface Transaction {
  id: number;
  importId: number | null;
  account: string;
  date: string;               // YYYY-MM-DD
  amountCents: Cents;         // negative = money out
  currency: string;
  counterparty: string;
  counterIban: string;
  description: string;
  foreignAmountCents: Cents | null;
  foreignCurrency: string | null;
  categoryId: number | null;
  categoryManual: boolean;
  country: string | null;     // ISO2; null = home / not detected
  countryManual: boolean;
  tripId: number | null;      // linked by hand
  tripExcluded: boolean;      // removed by hand from the holiday its date falls in
  note: string;
  transferId: number | null;  // the matching transaction on your other account
  balanceCents: Cents | null; // account balance after this transaction, when the file has it
  pos: number;                // order within the file, oldest first
  hash: string;
}

/** A transaction as the API returns it: with category info, effective country/trip and merchant. */
export interface TransactionView extends Transaction {
  category: string | null;
  categoryColor: string | null;
  categoryKind: CategoryKind | null;
  categoryFixed: boolean;
  categoryIcon: string | null;
  categoryParent: number | null;
  effTripId: number | null;
  effCountry: string;
  merchant: string;
  logoDomain: string | null;
}

export interface Trip { id: number; name: string; country: string | null; startDate: string; endDate: string; notes: string }
/** Holiday spending outside the bank files (cash, another card…); amountCents is positive = spent. */
export interface TripExtra { id: number; tripId: number; date: string; description: string; amountCents: number; categoryId: number | null }

export interface MortgagePart {
  id: number;
  name: string;
  principalCents: Cents;
  rateBp: number;             // yearly interest in basis points: 1.59% = 159
  type: MortgageType;
  startDate: string;          // first payment
  termMonths: number;
  fixedUntil: string | null;
  extraMode: ExtraMode;
  taxReliefBp: number;        // share of interest you get back: 40% = 4000
  firstInterestCents: Cents | null;
}

export interface MortgageEvent {
  id: number;
  partId: number;
  date: string;
  type: "extra" | "rate" | "note";
  valueCents: Cents;          // extra repayment in cents (type extra)
  rateBp: number;             // new rate (type rate), from the month of `date` on
  fixedUntil: string | null;  // type rate: the new rate is fixed until this date (renegotiation)
  note: string;
}

export interface Subscription {
  id: number;
  key: string | null;         // merchant key of one found in the bank data; null = added by hand
  name: string;
  amountCents: Cents | null;
  period: Period;
  payDay: string;
  notes: string;
  shared: boolean;
  hidden: boolean;
  ended: boolean;
  intervalCount: number;      // billing cycle: every N periods (e.g. every 2 months)
  startDate: string;          // first payment (YYYY-MM-DD); "" = unknown
  remindDays: number | null;  // remind this many days before a payment; null = no reminder
  catalogId: string;          // entry in SUBSCRIPTION_CATALOG, "" = custom
  origin: "manual" | "bank";  // added by you (also once linked to bank payments) or found in the bank data
  currency: string;           // ISO 4217 code of amountCents; everything is added up in euros
  category: string;           // your own grouping; "" = from the service catalogue or the bank category
  paymentMethod: string;      // "" = the account its payments come from
  url: string;                // the service's own page (where you change or cancel it); "" = unknown
  autoRenew: boolean;         // false: you renew it yourself
  cancelBy: string;           // "remind me to cancel on" (YYYY-MM-DD); "" = no reminder
  endedOn: string;            // when you marked it as cancelled (YYYY-MM-DD); "" = not cancelled, or before 1.4
  replacedBy: number | null;  // the subscription that took its place
}

export interface ImportRecord { id: number; filename: string; bank: string; importedAt: string; added: number; skipped: number }

export interface Settings { home_country: string; currency: string; property_value_cents: string; household_name: string }

/** One transaction read from a bank file, before it is stored. */
export interface ParsedTransaction {
  date: string;
  amountCents: Cents;
  counterparty: string;
  description: string;
  account: string;
  counterIban: string;
  currency: string;
  foreignAmountCents: Cents | null;
  foreignCurrency: string | null;
  balanceCents: Cents | null;
}

export interface ColumnMapping {
  header_row?: number;
  date?: string; amount?: string; debit?: string; credit?: string;
  description?: string; counterparty?: string; currency?: string;
}
