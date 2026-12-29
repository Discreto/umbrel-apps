/**
 * Drizzle schema. Every money column is an INTEGER number of cents (`*_cents`);
 * interest rates and tax relief are INTEGER basis points (1.59% = 159).
 * Migrations in ../../drizzle are generated from this file with `npm run db:generate`.
 */
import { blob, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  color: text("color").notNull().default("#888888"),
  kind: text("kind", { enum: ["expense", "income", "transfer"] }).notNull().default("expense"),
  fixed: integer("fixed", { mode: "boolean" }).notNull().default(false),
  icon: text("icon").notNull().default("tag"),
  parentId: integer("parent_id"),
  /** what you want to spend on it per month (main expense categories only); null: no budget */
  budgetCents: integer("budget_cents"),
});

export const rules = sqliteTable("rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  pattern: text("pattern").notNull(),
  categoryId: integer("category_id").notNull().references(() => categories.id, { onDelete: "cascade" }),
  direction: text("direction", { enum: ["any", "out", "in"] }).notNull().default("any"),
  priority: integer("priority").notNull().default(0),
  builtin: integer("builtin", { mode: "boolean" }).notNull().default(false),
  noCard: integer("no_card", { mode: "boolean" }).notNull().default(false),
});

export const imports = sqliteTable("imports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  filename: text("filename").notNull().default(""),
  bank: text("bank").notNull().default(""),
  importedAt: text("imported_at").notNull(),
  added: integer("added").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
});

export const trips = sqliteTable("trips", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  country: text("country"),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  notes: text("notes").notNull().default(""),
});

/** What an account or the home was worth on a day, for net worth over time. One value per day. */
export const valuations = sqliteTable("valuations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  subject: text("subject", { enum: ["account", "home"] }).notNull(),
  account: text("account").notNull().default(""),       // "" for the home
  date: text("date").notNull(),
  valueCents: integer("value_cents").notNull(),
}, (t) => [uniqueIndex("ux_valuations_day").on(t.subject, t.account, t.date)]);

/** Savings goals. An account counts for one goal at most (checked in the API). */
export const goals = sqliteTable("goals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  targetCents: integer("target_cents").notNull(),
  targetDate: text("target_date").notNull().default(""),
  account: text("account").notNull().default(""),       // follows this account's balance; "" = saved_cents
  savedCents: integer("saved_cents").notNull().default(0),
});

/** Holiday spending that isn't in the bank files (cash, paid by someone else, another card). Counts only towards its holiday. */
export const tripExtras = sqliteTable("trip_extras", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tripId: integer("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  description: text("description").notNull(),
  amountCents: integer("amount_cents").notNull(),      // positive = spent
  categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
}, (t) => [index("ix_trip_extras_trip").on(t.tripId)]);

export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  importId: integer("import_id").references(() => imports.id, { onDelete: "cascade" }),
  account: text("account").notNull().default(""),
  date: text("date").notNull(),
  amountCents: integer("amount_cents").notNull(),
  currency: text("currency").notNull().default("EUR"),
  counterparty: text("counterparty").notNull().default(""),
  counterIban: text("counter_iban").notNull().default(""),
  description: text("description").notNull().default(""),
  foreignAmountCents: integer("foreign_amount_cents"),
  foreignCurrency: text("foreign_currency"),
  categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
  categoryManual: integer("category_manual", { mode: "boolean" }).notNull().default(false),
  country: text("country"),
  countryManual: integer("country_manual", { mode: "boolean" }).notNull().default(false),
  tripId: integer("trip_id").references(() => trips.id, { onDelete: "set null" }),
  /** Left out of the holiday its date falls in (removed by hand); a holiday linked by hand still counts. */
  tripExcluded: integer("trip_excluded", { mode: "boolean" }).notNull().default(false),
  note: text("note").notNull().default(""),
  transferId: integer("transfer_id"),
  balanceCents: integer("balance_cents"),
  pos: integer("pos").notNull().default(0),
  hash: text("hash").notNull().unique(),
}, (t) => [index("ix_transactions_date").on(t.date), index("ix_transactions_account").on(t.account)]);

/** Your own labels on transactions, next to the category. A transaction can have several. */
export const tags = sqliteTable("tags", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  color: text("color").notNull(),
});
export const transactionTags = sqliteTable("transaction_tags", {
  transactionId: integer("transaction_id").notNull().references(() => transactions.id, { onDelete: "cascade" }),
  tagId: integer("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.transactionId, t.tagId] }), index("ix_transaction_tags_tag").on(t.tagId)]);

export const accounts = sqliteTable("accounts", {
  account: text("account").primaryKey(),
  name: text("name").notNull().default(""),
  kind: text("kind", { enum: ["bank", "savings", "investment", "other"] }).notNull().default("bank"),
  manualBalanceCents: integer("manual_balance_cents"),
  manualDate: text("manual_date"),
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
});

/** Funds, shares and the like in an investment account. The account's balance is their sum, kept by the API. */
export const holdings = sqliteTable("holdings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  account: text("account").notNull().references(() => accounts.account, { onDelete: "cascade" }),
  name: text("name").notNull(),
  ticker: text("ticker").notNull().default(""),
  kind: text("kind", { enum: ["fund", "share", "bond", "crypto", "cash", "other"] }).notNull().default("fund"),
  quantityE8: integer("quantity_e8").notNull(),         // 1/100,000,000
  priceE4: integer("price_e4").notNull(),               // 1/10,000 euro
  priceDate: text("price_date").notNull(),
  costCents: integer("cost_cents"),                     // paid for all of it; null: not known
}, (t) => [index("ix_holdings_account").on(t.account)]);

export const merchantDomains = sqliteTable("merchant_domains", {
  merchant: text("merchant").primaryKey(),
  domain: text("domain").notNull(),
});

export const mortgageParts = sqliteTable("mortgage_parts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  principalCents: integer("principal_cents").notNull(),
  rateBp: integer("rate_bp").notNull(),
  type: text("type", { enum: ["annuity", "linear", "interest_only"] }).notNull().default("annuity"),
  startDate: text("start_date").notNull(),
  termMonths: integer("term_months").notNull().default(360),
  fixedUntil: text("fixed_until"),
  extraMode: text("extra_mode", { enum: ["term", "payment"] }).notNull().default("term"),
  taxReliefBp: integer("tax_relief_bp").notNull().default(0),
  firstInterestCents: integer("first_interest_cents"),
});

export const mortgageEvents = sqliteTable("mortgage_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  partId: integer("part_id").notNull().references(() => mortgageParts.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  type: text("type", { enum: ["extra", "rate", "note"] }).notNull(),
  valueCents: integer("value_cents").notNull().default(0),
  rateBp: integer("rate_bp").notNull().default(0),
  fixedUntil: text("fixed_until"),
  note: text("note").notNull().default(""),
});

export const subscriptions = sqliteTable("subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").unique(),
  name: text("name").notNull(),
  amountCents: integer("amount_cents"),
  period: text("period", { enum: ["daily", "weekly", "monthly", "quarterly", "yearly"] }).notNull().default("monthly"),
  payDay: text("pay_day").notNull().default(""),
  notes: text("notes").notNull().default(""),
  shared: integer("shared", { mode: "boolean" }).notNull().default(false),
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
  ended: integer("ended", { mode: "boolean" }).notNull().default(false),
  // 0.8: billing cycle "every N periods", first payment date, reminder and the service from the catalogue
  intervalCount: integer("interval_count").notNull().default(1),
  startDate: text("start_date").notNull().default(""),
  remindDays: integer("remind_days"),
  catalogId: text("catalog_id").notNull().default(""),
  // 0.10: "manual" for subscriptions you added yourself (also once linked to bank payments), "bank" for detected ones
  origin: text("origin", { enum: ["manual", "bank"] }).notNull().default("bank"),
  // 1.4: currency, grouping, how it's paid, the service's page, cancelling
  currency: text("currency").notNull().default("EUR"),
  category: text("category").notNull().default(""),
  paymentMethod: text("payment_method").notNull().default(""),
  url: text("url").notNull().default(""),
  autoRenew: integer("auto_renew", { mode: "boolean" }).notNull().default(true),
  cancelBy: text("cancel_by").notNull().default(""),
  endedOn: text("ended_on").notNull().default(""),
  replacedBy: integer("replaced_by"),
});

/** Phone notifications already sent, so each goes out once: kind "due" (for a payment date) or "cancel". */
export const subscriptionNotices = sqliteTable("subscription_notices", {
  subscriptionId: integer("subscription_id").notNull().references(() => subscriptions.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["due", "cancel"] }).notNull(),
  date: text("date").notNull(),
}, (t) => [primaryKey({ columns: [t.subscriptionId, t.kind, t.date] })]);

/** "These payments are not my subscription": suggestions you said no to are not asked again. */
export const subscriptionLinkDismissals = sqliteTable("subscription_link_dismissals", {
  subscriptionId: integer("subscription_id").notNull().references(() => subscriptions.id, { onDelete: "cascade" }),
  bankKey: text("bank_key").notNull(),
}, (t) => [primaryKey({ columns: [t.subscriptionId, t.bankKey] })]);

export const subscriptionPayers = sqliteTable("subscription_payers", {
  subscriptionId: integer("subscription_id").notNull().references(() => subscriptions.id, { onDelete: "cascade" }),
  year: integer("year").notNull(),
  payer: text("payer").notNull(),
}, (t) => [primaryKey({ columns: [t.subscriptionId, t.year] })]);

// Dutch Tax Helper module (@myfinances/dutch-tax-module): its figures as JSON per key, and uploaded documents.
export const taxKv = sqliteTable("tax_kv", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
export const taxBlobs = sqliteTable("tax_blobs", {
  id: text("id").primaryKey(),
  bytes: blob("bytes", { mode: "buffer" }).notNull(),
});

// ---------------------------------------------------------------- the app's own login (CLAUDE.md U-06, A07)
/**
 * The people who use the app. password_hash is Argon2id (encoded string). The first account (id 1) is an
 * admin and its finances are in this database; everyone else's are in a database of their own (data_key).
 */
export const authUser = sqliteTable("auth_user", {
  id: integer("id").primaryKey(),
  /** Sign-in name (lower case). Null for accounts made before 0.13: chosen at the next sign-in. */
  username: text("username"),
  passwordHash: text("password_hash").notNull(),
  createdAt: text("created_at").notNull(),
  passwordChangedAt: text("password_changed_at").notNull(),
  /** admin: approves account requests and manages people and app-wide settings; user: their own finances. */
  role: text("role", { enum: ["admin", "user"] }).notNull().default("user"),
  /** pending: asked for an account on the sign-in page, not approved yet; disabled: turned off by an admin. */
  status: text("status", { enum: ["pending", "active", "disabled"] }).notNull().default("active"),
  /** Random name of this person's own database (people/<key>.db); null: their finances are in this database. */
  dataKey: text("data_key"),
});
/** Recovery codes (A07-7): SHA-256 of 128-bit random codes, single use. */
export const authRecoveryCodes = sqliteTable("auth_recovery_codes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().default(1),
  codeHash: text("code_hash").notNull().unique(),
  usedAt: text("used_at"),
  createdAt: text("created_at").notNull(),
});
/** Sessions (A07-3): only the SHA-256 of the cookie token is stored. Times in epoch milliseconds. */
export const authSessions = sqliteTable("auth_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().default(1),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: integer("created_at").notNull(),
  lastSeenAt: integer("last_seen_at").notNull(),
  reauthAt: integer("reauth_at"),
  ip: text("ip").notNull().default(""),
  userAgent: text("user_agent").notNull().default(""),
  /** Opened with Pocket ID (security/sso.ts): ends after 24 hours at most. */
  viaSso: integer("via_sso", { mode: "boolean" }).notNull().default(false),
});
/** Pocket ID (OpenID Connect) links: a person here is matched by the identity server's issuer + sub only. */
export const oidcLinks = sqliteTable("oidc_links", {
  issuer: text("issuer").notNull(),
  sub: text("sub").notNull(),
  userId: integer("user_id").notNull(),
  linkedAt: integer("linked_at").notNull(),
}, (t) => [primaryKey({ columns: [t.issuer, t.sub] }), uniqueIndex("oidc_links_user").on(t.userId, t.issuer)]);
/** A person's private calendar address (main database): the token as a hash to look it up, and encrypted so its owner can copy it again. */
export const calendarFeeds = sqliteTable("calendar_feeds", {
  userId: integer("user_id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  tokenEnc: text("token_enc").notNull(),
  createdAt: integer("created_at").notNull(),
  lastUsedAt: integer("last_used_at"),
});
/** Security events (A09-1, A09-4): shown under Settings → Security; the newest 1000 are kept. */
export const securityEvents = sqliteTable("security_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  at: text("at").notNull(),
  event: text("event").notNull(),
  ip: text("ip").notNull().default(""),
  requestId: text("request_id").notNull().default(""),
  detail: text("detail").notNull().default(""),
  /** Whose event it is (null: nobody signed in). Admins see everyone's, others their own. */
  userId: integer("user_id"),
}, (t) => [index("security_events_at").on(t.at)]);
