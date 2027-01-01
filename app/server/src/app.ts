/**
 * The HTTP API (Hono). Runs on the Umbrel (Node + better-sqlite3) and, unchanged, inside the
 * browser for the preview (sql.js). All amounts in requests and responses are integer cents.
 */
import {
  ALL_PERIODS, ImportError, NeedsMapping, accountsInfo, balancesOn, incomeByPayer, merchantKey, mortgageInterestForYear, taxOfficeFlows, buildSummary, buildViews, categorizeAll, looksLikeIban, normIban, centsToDecimal, cleanDomain, countryList,
  defaultRange, detectCountries, isValidDomain, mortgageOverview, monthReport, monthBudgets, goalViews, netWorthHistory, cashFlow, tagTotals, tagsByTransaction, holdingsOverview, holdingValue, HOLDING_KINDS, PRICE_MAX, QUANTITY_MAX, VALUE_MAX, type AccountInfo, type Holding, TAG_COLORS, transferSuggestions, netWorth, parseBankFile,
  rulePattern, transactionHash, tripRemoved, tripSpending, tripSuggestions, tripTotals,
  type Account, type Category, type ColumnMapping, type ImportRecord, type MortgageEvent, type MortgagePart, type Rule,
  type Transaction, type TransactionView, type Trip,
  CATALOG_BY_ID,
} from "@finances/shared";
import { and, eq, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import * as S from "./db/schema";
import { cleanPublicAddress } from "./security/public-address";
import type { DB } from "./db/types";
import { seed } from "./db/seed";
import { bodyLimit } from "hono/body-limit";
import { taxRouter, type SharedKeys } from "./tax";
import { createAuth, MAX_PENDING, MAX_USERS, newDataKey, type Me, type OwnerFolder } from "./security/auth";
import { createSso, SSO_SETTINGS } from "./security/sso";
import { makeCipher, randomBytes, randomToken, sha256Hex } from "./security/crypto";
import { HttpError, bad } from "./errors";
import { CURRENCIES, PRIVATE_SETTINGS, phoneSettings, refreshRates, savePhoneSettings, sendNote, storedRates, subscriptionData as subscriptionsOf, subscriptionScreen, subscriptionsCalendar, type FetchRates, type Ntfy } from "./subscriptions";
import { clientIp, csrfGuard, securityHeaders } from "./security/http";
import { log } from "./security/log";
import { RateLimiter } from "./security/ratelimit";
import { looksLikeTextFile } from "./security/uploads";

export interface AppOptions {
  db: DB;
  /** Today's date as YYYY-MM-DD (tests pass a fixed date). */
  today?: () => string;
  /** Downloads a merchant's icon (Umbrel only; the preview has none). */
  fetchLogo?: (domain: string) => Promise<{ bytes: Uint8Array; type: string } | null>;
  /** Dutch Tax Helper module: may it send documents to the Anthropic API (with the user's own key)? false in the preview. */
  taxCanExtract?: boolean;
  /** 32-byte key for encrypting secrets at rest (the tax module's API key). From SECRET_KEY or /data/secret.key. */
  secretKey?: Uint8Array;
  /** Clock in epoch milliseconds (tests move it forward to check timeouts). */
  now?: () => number;
  /** Browser preview only: told the session cookie, since a page can't read Set-Cookie. */
  onSessionCookie?: (cookie: string) => void;
  /** For the owner reset: a folder created in the data folder proves control of the server. */
  ownerFolder?: OwnerFolder;
  /** Sign in with Pocket ID (security/sso.ts); off in the browser preview. */
  /** the Anthropic key from the MyKeys app (Node only) */
  myKeys?: SharedKeys;
  sso?: boolean;
  /** Reads the euro exchange rates (rates.ts). Without it subscriptions are in euros only (the browser preview). */
  fetchRates?: FetchRates;
  /** Phone notifications (ntfy.ts). Without it, and in the browser preview, they can't be set up. */
  ntfy?: Ntfy;
  /** The private calendar address; off in the browser preview, which no calendar can reach. */
  calendarFeed?: boolean;
  /** Everyone but the first account has their own database (people-data.ts, Node only). Without it only
   *  people whose finances are in the main database can use the app (the browser preview). */
  people?: {
    run<T>(db: DB, fn: () => T): T;
    current(): DB | undefined;
    open(key: string): DB;
    remove(key: string): void;
  };
}


const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** A day that exists: not 30 February. */
const realDate = (v: unknown): v is string => isDate(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const isCents = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);
const optCents = (v: unknown, field: string): number | null => {
  if (v === null || v === undefined || v === "") return null;
  if (!isCents(v)) throw bad(`${field} must be a whole number of cents`);
  return v;
};
const reqCents = (v: unknown, field: string): number => { const c = optCents(v, field); if (c === null) throw bad(`${field} is required`); return c; };
/** Text input, capped at 500 characters (A05-4). */
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v.slice(0, 500) : fallback);

/** Data tables of a person's finances, children first (for wiping them). */
const DATA_TABLES = [S.transactionTags, S.tags, S.valuations, S.goals, S.subscriptionNotices, S.subscriptionLinkDismissals, S.subscriptionPayers, S.subscriptions, S.mortgageEvents, S.mortgageParts, S.transactions, S.imports, S.tripExtras, S.trips, S.holdings, S.accounts, S.merchantDomains, S.rules, S.categories];
/** Settings that belong to the whole app (kept in the main database, never part of someone's finances). */
const APP_SETTINGS = new Set<string>(["public_address", "public_address_redirect", "signup_open", "fx_rates", ...SSO_SETTINGS]);
const appSetting = (key: string) => APP_SETTINGS.has(key) || key.startsWith("mykeys"); // and what MyKeys gave this app

export function createApp({ db: mainDb, myKeys, today = () => new Date().toISOString().slice(0, 10), fetchLogo, taxCanExtract = true, secretKey = randomBytes(32), now = Date.now, onSessionCookie, ownerFolder, people, sso = false, fetchRates, ntfy, calendarFeed = false }: AppOptions) {
  const app = new Hono().basePath("/api");
  /** Removing the first account (whose finances are in the main database) empties those finances. */
  const wipeMainFinances = () => {
    mainDb.transaction((tx) => {
      for (const t of [...DATA_TABLES, S.taxKv, S.taxBlobs]) tx.delete(t).run();
      for (const r of tx.select().from(S.settings).all()) if (!appSetting(r.key)) tx.delete(S.settings).where(eq(S.settings.key, r.key)).run();
    });
    seed(mainDb);
  };
  const auth = createAuth(mainDb, now, onSessionCookie, ownerFolder, {
    onDeleteUser: (u) => { mainDb.delete(S.calendarFeeds).where(eq(S.calendarFeeds.userId, u.id)).run(); if (u.dataKey) people?.remove(u.dataKey); else wipeMainFinances(); },
  });
  /**
   * The signed-in person's database. Every data route below uses `db`, which is always the current
   * request's own database: the main one for the first account, their own file for everyone else.
   */
  const db: DB = people
    ? new Proxy(mainDb, { get(_t, prop) { const d = people.current() ?? mainDb; const v = Reflect.get(d as object, prop, d); return typeof v === "function" ? v.bind(d) : v; } })
    : mainDb;

  // Global error handler (A10-2): generic message to the browser, details only in the log.
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ detail: err.message }, err.status);
    log("error", "unhandled_error", { requestId: c.get("requestId" as never), path: c.req.path, error: String(err), stack: err instanceof Error ? err.stack?.split("\n").slice(0, 6).join(" | ") : undefined });
    return c.json({ detail: "Something went wrong on the server." }, 500);
  });
  app.notFound((c) => c.json({ detail: "Not found" }, 404));

  // Order matters: every request passes these before reaching any route, including the tax module.
  app.use("*", async (c, next) => { c.set("requestId" as never, Array.from(randomBytes(8), (b) => b.toString(16).padStart(2, "0")).join("") as never); await next(); c.header("X-Request-Id", c.get("requestId" as never) as string); });
  app.use("*", securityHeaders());
  app.use("*", csrfGuard());
  app.use("*", auth.requireSession);   // no request body is read before the session check
  // the signed-in person's own database for the rest of the request; fail closed when it can't be chosen
  app.use("*", async (c, next) => {
    const me = c.get("me" as never) as Me | undefined;
    if (!me?.dataKey) return next();
    if (!people) return c.json({ detail: "This account can't be used here." }, 503);
    return people.run(people.open(me.dataKey), () => next());
  });
  app.use("*", bodyLimit({ maxSize: 16 * 1024 * 1024, onError: (c) => c.json({ detail: "That's too large (16 MB at most)." }, 413) }));
  /** Per-IP limits on expensive operations (A06-2, A06-3). */
  const limit = (max: number, windowMs: number) => { const rl = new RateLimiter(max, windowMs); return async (c: Context, next: () => Promise<void>) => {
    const wait = rl.hit(clientIp(c), now());
    if (wait) { c.header("Retry-After", String(wait)); return c.json({ detail: "Slow down a little and try again shortly." }, 429); }
    return next();
  }; };
  app.use("/import", limit(60, 10 * 60_000));
  app.use("/rules/apply", limit(30, 10 * 60_000));
  app.use("/export/*", limit(30, 10 * 60_000));
  app.use("/logo/*", limit(300, 60_000));
  app.use("/calendar.ics", limit(60, 10 * 60_000));
  app.use("/subscriptions/phone/test", limit(10, 10 * 60_000));
  app.use("/tax/files/:id/extract", limit(10, 10 * 60_000));
  if (sso) {
    // Sign in with Pocket ID (security/sso.ts); its admin routes go behind the people routes' admin check
    const s = createSso({ db: mainDb, secretKey, now, currentSession: auth.currentSession, startSession: auth.startSession, event: auth.event,
      signupOpen: auth.signupOpen, requireRecentAuth: auth.requireRecentAuth, limits: { maxUsers: MAX_USERS, maxPending: MAX_PENDING }, newDataKey });
    auth.setSso(s);
    app.use("/auth/oidc/*", limit(30, 60_000));
    app.route("/auth/oidc", s.routes);
    auth.admin.route("/", s.admin);
  }
  /** The key from MyKeys is the owner's: it serves the first account's Taxes. Everyone else has a key of their own, or none. */
  const sharedKeys = () => (myKeys && !people?.current() ? myKeys : null);
  app.route("/auth", auth.routes);
  app.route("/admin", auth.admin); // people and account requests (admins only)
  app.route("/tax", taxRouter(db, { canExtract: taxCanExtract, secretKey, shared: sharedKeys, onEvent: (c, name, detail) => auth.event(c, name, detail) })); // Dutch Tax Helper module

  // ---------------------------------------------------------------- data access helpers
  const getSettings = (): Record<string, string> => Object.fromEntries(db.select().from(S.settings).all().map((r) => [r.key, r.value]));
  /** Penalty-free extra mortgage repayments per calendar year, in basis points of everything borrowed.
   *  Not set: 10%, the usual limit in the Netherlands. 0: no limit. */
  const DEFAULT_EXTRA_LIMIT_BP = 1000;
  const extraLimitBp = () => {
    const v = getSettings().mortgage_extra_limit_bp;
    return v === undefined || v === "" ? DEFAULT_EXTRA_LIMIT_BP : Number(v);
  };
  const home = () => getSettings().home_country || "NL";
  const jsonList = (v: string | undefined): string[] => { try { const a = JSON.parse(v || "[]"); return Array.isArray(a) ? a.filter((x) => typeof x === "string") : []; } catch { return []; } };
  /** Your names as banks write them: money to or from them is a transfer between your own accounts. */
  const ownNames = () => jsonList(getSettings().own_names);
  const allCategories = (): Category[] => db.select().from(S.categories).all();
  const allRules = (): Rule[] => db.select().from(S.rules).all();
  const allTrips = (): Trip[] => db.select().from(S.trips).all();
  const allTx = (): Transaction[] => db.select().from(S.transactions).all();
  const merchantDomains = () => Object.fromEntries(db.select().from(S.merchantDomains).all().map((r) => [r.merchant.toLowerCase(), r.domain]));
  const views = (): TransactionView[] => buildViews(allTx(), allCategories(), allTrips(), home(), merchantDomains());

  /** Re-run transfer pairing, rules and country detection over everything; returns how many changed category. */
  function recategorize(): number {
    let changed = 0;
    db.transaction((tx) => {
      const txs = tx.select().from(S.transactions).all();
      const own = tx.select({ account: S.accounts.account }).from(S.accounts).all().map((a) => a.account);
      for (const ch of categorizeAll(txs, tx.select().from(S.rules).all(), tx.select().from(S.categories).all(), own, ownNames())) {
        const before = txs.find((t) => t.id === ch.id)!;
        if (before.categoryId !== ch.categoryId) changed++;
        tx.update(S.transactions).set({ categoryId: ch.categoryId, transferId: ch.transferId }).where(eq(S.transactions.id, ch.id)).run();
      }
    });
    return changed;
  }
  function redetectCountries() {
    const h = home();
    db.transaction((tx) => {
      for (const ch of detectCountries(tx.select().from(S.transactions).all(), h))
        tx.update(S.transactions).set({ country: ch.country }).where(eq(S.transactions.id, ch.id)).run();
    });
  }
  const body = async (c: Context): Promise<Record<string, any>> => { try { return await c.req.json(); } catch { throw bad("Expected a JSON body"); } };
  const idParam = (c: Context) => { const n = Number(c.req.param("id")); if (!Number.isInteger(n)) throw bad("Bad id"); return n; };

  app.get("/health", (c) => c.json({ ok: true }));

  // ---------------------------------------------------------------- import
  app.post("/import", async (c) => {
    const form = await c.req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") throw bad("No file uploaded");
    if (file.size > 10 * 1024 * 1024) throw new HttpError(413, "That file is larger than 10 MB. Bank exports are much smaller; check it's the right file.");
    const mappingText = str(form.get("mapping"));
    const account = str(form.get("account")).trim();
    let parsed;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // A05-6: only text exports (CSV, TXT, CAMT.053 XML); binaries such as Excel, zip or PDF are refused by content, not by name
      const kind = looksLikeTextFile(bytes);
      if (kind !== "text") throw bad(kind === "excel" ? "Excel files can't be read. Export CSV or CAMT.053 from your bank instead." : "That isn't a text bank export (CSV, TXT or CAMT.053 XML).");
      let mapping: ColumnMapping | null = null;
      if (mappingText) { try { mapping = JSON.parse(mappingText) as ColumnMapping; } catch { throw bad("The column choice couldn't be read."); } if (!mapping || typeof mapping !== "object") throw bad("The column choice couldn't be read."); }
      parsed = parseBankFile((file.name || "upload.csv").slice(0, 200), bytes, mapping);
    } catch (e) {
      if (e instanceof NeedsMapping) return c.json({ needsMapping: true, columns: e.columns, headerRow: e.headerRow, sample: e.sample.map((r) => r.map(String)) });
      if (e instanceof ImportError) throw bad(e.message);
      throw bad(`Couldn't read this file: ${(e as Error).message}`);
    }
    const txs = parsed.transactions.filter((t) => isDate(t.date) && Number.isSafeInteger(t.amountCents));
    if (!txs.length) throw bad("No transactions found in this file.");
    const newestFirst = txs[0].date > txs[txs.length - 1].date; // ING CSV exports are newest first
    let added = 0, skipped = 0, importId = 0;
    db.transaction((tx) => {
      importId = tx.insert(S.imports).values({ filename: file.name, bank: parsed.bank, importedAt: new Date().toISOString().slice(0, 19).replace("T", " ") }).returning({ id: S.imports.id }).get().id;
      const existing = new Set(tx.select({ hash: S.transactions.hash }).from(S.transactions).all().map((r) => r.hash));
      const seen = new Map<string, number>();
      txs.forEach((t, idx) => {
        // files without an account number (e.g. Revolut) get a name, so transfers between your accounts can be recognised
        if (!t.account) t.account = account || parsed.bank;
        const base = transactionHash(t, 1);
        const n = (seen.get(base) || 0) + 1;
        seen.set(base, n);
        const hash = n === 1 ? base : transactionHash(t, n);
        if (existing.has(hash)) { skipped++; return; }
        existing.add(hash);
        tx.insert(S.transactions).values({ ...t, importId, pos: newestFirst ? txs.length - idx : idx, hash }).run();
        added++;
      });
      if (added) tx.update(S.imports).set({ added, skipped }).where(eq(S.imports.id, importId)).run();
      else tx.delete(S.imports).where(eq(S.imports.id, importId)).run();
    });
    recategorize();
    redetectCountries();
    const dates = txs.map((t) => t.date).sort();
    const uncategorized = added ? db.select({ n: sql<number>`count(*)` }).from(S.transactions)
      .where(and(eq(S.transactions.importId, importId), sql`${S.transactions.categoryId} IS NULL`)).get()!.n : 0;
    const names = new Map(db.select().from(S.accounts).all().map((a) => [a.account, a.name]));
    const accounts = [...new Set(parsed.transactions.map((t) => t.account))].filter(Boolean).map((account) => ({ account, name: names.get(account) || "" }));
    return c.json({ bank: parsed.bank, added, skipped, from: dates[0], to: dates[dates.length - 1], uncategorized, accounts });
  });

  app.get("/imports", (c) => c.json(db.select().from(S.imports).all().reverse()));
  app.delete("/imports/:id", (c) => {
    const id = idParam(c);
    auth.event(c, "upload_removed", { importId: id });
    db.transaction((tx) => {
      tx.delete(S.transactions).where(eq(S.transactions.importId, id)).run();
      tx.delete(S.imports).where(eq(S.imports.id, id)).run();
    });
    recategorize();
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- transactions
  const allTags = () => db.select().from(S.tags).all();
  const tagLinks = () => db.select().from(S.transactionTags).all();
  const TX_FILTERS = ["q", "category", "country", "month", "trip", "tag", "direction", "start", "end"];
  const filteredTx = (q: Record<string, string | undefined>): TransactionView[] => {
    let items = views();
    if (q.q) { const n = q.q.toLowerCase(); items = items.filter((t) => [t.counterparty, t.description, t.note].some((v) => (v || "").toLowerCase().includes(n))); }
    if (q.category === "none") items = items.filter((t) => t.categoryId === null);
    else if (q.category) { const id = Number(q.category); items = items.filter((t) => t.categoryId === id || t.categoryParent === id); } // main category includes its sub-categories
    if (q.country) items = items.filter((t) => t.effCountry === q.country);
    if (q.month) items = items.filter((t) => t.date.slice(0, 7) === q.month);
    if (q.trip) items = items.filter((t) => t.effTripId === Number(q.trip));
    if (q.direction === "out") items = items.filter((t) => t.amountCents < 0);
    if (q.direction === "in") items = items.filter((t) => t.amountCents > 0);
    if (q.start) items = items.filter((t) => t.date >= q.start!);
    if (q.tag) { const id = Number(q.tag), tagged = new Set(tagLinks().filter((l) => l.tagId === id).map((l) => l.transactionId)); items = items.filter((t) => tagged.has(t.id)); }
    if (q.end) items = items.filter((t) => t.date <= q.end!);
    return items;
  };
  app.get("/transactions", (c) => {
    const q = c.req.query(), items = filteredTx(q), tagged = tagsByTransaction(tagLinks());
    const offset = Math.max(0, Number(q.offset) || 0), limit = Math.min(500, Math.max(1, Number(q.limit) || 100));
    return c.json({ items: items.slice(offset, offset + limit).map((t) => ({ ...t, tagIds: tagged.get(t.id) ?? [] })), total: items.length, sumCents: items.reduce((a, t) => a + t.amountCents, 0) });
  });

  app.patch("/transactions/:id", async (c) => {
    const id = idParam(c), b = await body(c);
    const t = db.select().from(S.transactions).where(eq(S.transactions.id, id)).get();
    if (!t) throw new HttpError(404, "No such transaction");
    const set: Partial<typeof S.transactions.$inferInsert> = {};
    if (b.clearCategory) Object.assign(set, { categoryId: null, categoryManual: true });
    else if (b.categoryId !== undefined) Object.assign(set, { categoryId: Number(b.categoryId), categoryManual: true });
    if (b.country !== undefined) {
      if (b.country === "") set.countryManual = false;
      else Object.assign(set, { country: String(b.country).toUpperCase(), countryManual: true });
    }
    if (b.tripId !== undefined) { set.tripId = b.tripId ? Number(b.tripId) : null; if (set.tripId) set.tripExcluded = false; }
    if (b.tripExcluded !== undefined) set.tripExcluded = b.tripExcluded === true;
    if (b.note !== undefined) set.note = String(b.note);
    if (Object.keys(set).length) db.update(S.transactions).set(set).where(eq(S.transactions.id, id)).run();
    if (b.country === "") redetectCountries();
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- tags
  const tagOr404 = (id: number) => { const t = db.select().from(S.tags).where(eq(S.tags.id, id)).get(); if (!t) throw new HttpError(404, "No such tag"); return t; };
  const tagValues = (b: Record<string, any>, id: number | null) => {
    const name = str(b.name).trim().replace(/\s+/g, " "), tags = allTags();
    if (!name) throw bad("Give the tag a name");
    if (name.length > 40) throw bad("Tag name: 40 characters at most");
    if (tags.some((t) => t.id !== id && t.name.toLowerCase() === name.toLowerCase())) throw bad("A tag with that name already exists");
    const color = b.color ?? tags.find((t) => t.id === id)?.color ?? TAG_COLORS[tags.length % TAG_COLORS.length];
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) throw bad("That colour isn't valid");
    return { name, color };
  };
  /** Every tag with what it adds up to, over everything or between two dates. */
  app.get("/tags", (c) => {
    const { start, end } = c.req.query();
    if ((start && !realDate(start)) || (end && !realDate(end)) || (start && end && start > end)) throw bad("That date isn't valid");
    return c.json({ tags: tagTotals(allTags(), tagLinks(), views().filter((t) => (!start || t.date >= start) && (!end || t.date <= end))) });
  });
  app.post("/tags", async (c) => {
    const v = tagValues(await body(c), null);
    if (allTags().length >= 200) throw bad("200 tags at most");
    return c.json({ id: db.insert(S.tags).values(v).returning({ id: S.tags.id }).get().id });
  });
  app.put("/tags/:id", async (c) => {
    const { id } = tagOr404(idParam(c));
    db.update(S.tags).set(tagValues(await body(c), id)).where(eq(S.tags.id, id)).run();
    return c.json({ ok: true });
  });
  app.delete("/tags/:id", (c) => {
    db.delete(S.tags).where(eq(S.tags.id, tagOr404(idParam(c)).id)).run(); // its labels go with it, the transactions stay
    return c.json({ ok: true });
  });
  /** The tags of one transaction: { tagIds } replaces the ones it had. */
  app.put("/transactions/:id/tags", async (c) => {
    const id = idParam(c), { tagIds } = await body(c);
    if (!db.select({ id: S.transactions.id }).from(S.transactions).where(eq(S.transactions.id, id)).get()) throw new HttpError(404, "No such transaction");
    const known = new Set(allTags().map((t) => t.id));
    if (!Array.isArray(tagIds) || tagIds.length > 200 || tagIds.some((x) => !known.has(x))) throw bad("Unknown tag");
    db.transaction((tx) => {
      tx.delete(S.transactionTags).where(eq(S.transactionTags.transactionId, id)).run();
      for (const tagId of new Set<number>(tagIds)) tx.insert(S.transactionTags).values({ transactionId: id, tagId }).run();
    });
    return c.json({ ok: true });
  });
  /** Puts a tag on (or takes it off) every transaction a filter finds: { tagId, add, filter }. Never on everything: a filter is needed. */
  app.post("/transactions/tag", async (c) => {
    const b = await body(c), { id: tagId } = tagOr404(Number(b.tagId)), f = b.filter;
    if (typeof b.add !== "boolean") throw bad("Say whether to add or remove the tag");
    if (!f || typeof f !== "object" || Array.isArray(f) || Object.entries(f).some(([k, v]) => !TX_FILTERS.includes(k) || typeof v !== "string" || v.length > 200)) throw bad("Unknown filter");
    if (!Object.values(f).some(Boolean)) throw bad("Search or filter first");
    const has = new Set(tagLinks().filter((l) => l.tagId === tagId).map((l) => l.transactionId));
    const ids = filteredTx(f).map((t) => t.id).filter((id) => has.has(id) !== b.add);
    db.transaction((tx) => {
      for (const transactionId of ids) {
        if (b.add) tx.insert(S.transactionTags).values({ transactionId, tagId }).run();
        else tx.delete(S.transactionTags).where(and(eq(S.transactionTags.transactionId, transactionId), eq(S.transactionTags.tagId, tagId))).run();
      }
    });
    return c.json({ changed: ids.length });
  });

  app.put("/merchants", async (c) => {
    const b = await body(c);
    const merchant = str(b.merchant).trim(), domain = cleanDomain(str(b.domain));
    if (!merchant) throw bad("Merchant is missing");
    if (!domain) db.delete(S.merchantDomains).where(eq(S.merchantDomains.merchant, merchant)).run();
    else if (!isValidDomain(domain)) throw bad("That doesn't look like a website, e.g. ah.nl");
    else db.insert(S.merchantDomains).values({ merchant, domain }).onConflictDoUpdate({ target: S.merchantDomains.merchant, set: { domain } }).run();
    return c.json({ domain });
  });

  app.get("/logo/:domain", async (c) => {
    const domain = c.req.param("domain").toLowerCase();
    const found = fetchLogo && isValidDomain(domain) ? await fetchLogo(domain) : null;
    if (!found) return c.json({ detail: "No logo" }, 404);
    return c.body(found.bytes as unknown as ArrayBuffer, 200, {
      "Content-Type": found.type, "Cache-Control": "public, max-age=2592000",
      "Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-Type-Options": "nosniff",
    });
  });

  // ---------------------------------------------------------------- categories & rules
  app.get("/categories", (c) => {
    const counts = new Map(db.select({ id: S.transactions.categoryId, n: sql<number>`count(*)` }).from(S.transactions).groupBy(S.transactions.categoryId).all().map((r) => [r.id, r.n]));
    return c.json(allCategories().map((cat) => ({ ...cat, count: counts.get(cat.id) || 0 })));
  });

  function checkParent(catId: number | null, parentId: number | null): number | null {
    if (parentId === null || parentId === undefined) return null;
    if (parentId === catId) throw bad("A category can't be inside itself");
    const p = db.select().from(S.categories).where(eq(S.categories.id, parentId)).get();
    if (!p) throw bad("Unknown parent category");
    if (p.parentId !== null) throw bad("Only one level of sub-categories is supported");
    if (catId && db.select().from(S.categories).where(eq(S.categories.parentId, catId)).get()) throw bad("This category has its own sub-categories");
    return parentId;
  }
  const categoryValues = (b: Record<string, any>, id: number | null) => {
    const name = str(b.name).trim();
    if (!name) throw bad("Give the category a name");
    const kind = ["expense", "income", "transfer"].includes(b.kind) ? b.kind : "expense";
    return { name, color: str(b.color, "#888888"), kind, fixed: !!b.fixed, icon: str(b.icon, "tag"), parentId: checkParent(id, b.parentId ?? null) };
  };
  app.post("/categories", async (c) => {
    const v = categoryValues(await body(c), null);
    if (db.select().from(S.categories).where(eq(S.categories.name, v.name)).get()) throw bad("A category with that name already exists");
    return c.json({ id: db.insert(S.categories).values(v).returning({ id: S.categories.id }).get().id });
  });
  app.put("/categories/:id", async (c) => {
    const id = idParam(c);
    const v = categoryValues(await body(c), id);
    // only main expense categories have a budget
    db.update(S.categories).set(v.parentId !== null || v.kind !== "expense" ? { ...v, budgetCents: null } : v).where(eq(S.categories.id, id)).run();
    return c.json({ ok: true });
  });
  /** Monthly budgets: { budgets: { "<category id>": cents, or null for none } }. All of them are saved, or none. */
  app.put("/budgets", async (c) => {
    const b = (await body(c)).budgets;
    if (!b || typeof b !== "object" || Array.isArray(b)) throw bad("No budgets given");
    const cats = new Map(allCategories().map((x) => [String(x.id), x]));
    const list = Object.entries(b).map(([id, v]) => {
      const cat = cats.get(id), cents = optCents(v, "Budget");
      if (!cat) throw bad("Unknown category");
      if (cat.kind !== "expense" || cat.parentId !== null) throw bad("Only main spending categories can have a budget");
      if (cents !== null && (cents < 0 || cents > 100_000_000)) throw bad("Budget: 0 to 1,000,000 euros");
      return [cat.id, cents] as const;
    });
    db.transaction((tx) => { for (const [id, budgetCents] of list) tx.update(S.categories).set({ budgetCents }).where(eq(S.categories.id, id)).run(); });
    return c.json({ ok: true });
  });
  app.delete("/categories/:id", (c) => {
    const id = idParam(c);
    db.transaction((tx) => {
      tx.update(S.categories).set({ parentId: null }).where(eq(S.categories.parentId, id)).run();
      tx.delete(S.categories).where(eq(S.categories.id, id)).run();
    });
    return c.json({ ok: true });
  });

  app.get("/rules", (c) => {
    const cats = new Map(allCategories().map((x) => [x.id, x]));
    const rows = allRules().map((r) => ({ ...r, category: cats.get(r.categoryId)?.name, color: cats.get(r.categoryId)?.color, icon: cats.get(r.categoryId)?.icon }));
    return c.json(rows.sort((a, b) => Number(a.builtin) - Number(b.builtin) || b.priority - a.priority || a.id - b.id));
  });
  app.post("/rules", async (c) => {
    const b = await body(c);
    // user text is always matched literally (escaped), so a rule can never be a slow regular expression (ReDoS)
    const pattern = rulePattern(str(b.pattern).slice(0, 200), true);
    if (!pattern) throw bad("Pattern is empty");
    if (!db.select().from(S.categories).where(eq(S.categories.id, Number(b.categoryId))).get()) throw bad("Unknown category");
    const direction = ["any", "out", "in"].includes(b.direction) ? b.direction : "any";
    db.insert(S.rules).values({ pattern, categoryId: Number(b.categoryId), direction, priority: 100, builtin: false, noCard: false }).run();
    return c.json({ changed: b.applyNow === false ? 0 : recategorize() });
  });
  app.delete("/rules/:id", (c) => {
    db.delete(S.rules).where(eq(S.rules.id, idParam(c))).run();
    recategorize();
    return c.json({ ok: true });
  });
  app.post("/rules/apply", (c) => c.json({ changed: recategorize() }));

  // ---------------------------------------------------------------- overview
  app.get("/years", (c) => c.json([...new Set(allTx().map((t) => t.date.slice(0, 4)))].sort().reverse()));
  app.get("/summary", (c) => {
    const v = views();
    let { start, end } = c.req.query();
    if (!start || !end) ({ start, end } = { ...defaultRange(v, today()), ...(start ? { start } : {}), ...(end ? { end } : {}) });
    return c.json(buildSummary(v, allCategories(), start, end));
  });
  app.get("/cashflow", (c) => {
    const { start, end } = c.req.query();
    if (!realDate(start) || !realDate(end) || end < start) throw bad("Start and end dates are required");
    return c.json(cashFlow(views(), allCategories(), start, end));
  });
  app.get("/countries", (c) => c.json(countryList()));

  // ---------------------------------------------------------------- holidays
  const tripValues = (b: Record<string, any>) => {
    if (!str(b.name).trim()) throw bad("Give the holiday a name");
    if (!isDate(b.startDate) || !isDate(b.endDate)) throw bad("Start and end dates are required");
    if (b.endDate < b.startDate) throw bad("End date is before start date");
    return { name: str(b.name).trim(), country: str(b.country).toUpperCase() || null, startDate: b.startDate, endDate: b.endDate, notes: str(b.notes) };
  };
  const allExtras = () => db.select().from(S.tripExtras).all();
  app.get("/trips", (c) => {
    const v = views(), extras = allExtras(), cats = allCategories();
    return c.json(allTrips().sort((a, b) => (a.startDate < b.startDate ? 1 : -1)).map((t) => tripTotals(t, v, extras, cats, home())));
  });
  app.get("/trips/suggestions", (c) => c.json(tripSuggestions(allTx(), allTrips(), home(), jsonList(getSettings().ignored_countries), jsonList(getSettings().trip_suggestions_dismissed))));
  /** "Not a holiday": the suggestion doesn't come back. */
  app.post("/trips/suggestions/dismiss", async (c) => {
    const key = str((await body(c)).key);
    if (!/^[A-Z]{2}:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}$/.test(key)) throw bad("Bad suggestion");
    const v = JSON.stringify([...new Set([...jsonList(getSettings().trip_suggestions_dismissed), key])].slice(-500));
    db.insert(S.settings).values({ key: "trip_suggestions_dismissed", value: v }).onConflictDoUpdate({ target: S.settings.key, set: { value: v } }).run();
    return c.json({ ok: true });
  });
  /** Leave a country out of "spending abroad" and the holiday suggestions (e.g. online shops based there), or bring it back. */
  app.put("/countries/ignored", async (c) => {
    const b = await body(c);
    const code = str(b.code).toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) throw bad("Bad country code");
    const now = new Set(jsonList(getSettings().ignored_countries));
    if (b.ignored === true) now.add(code); else now.delete(code);
    const v = JSON.stringify([...now].slice(0, 300));
    db.insert(S.settings).values({ key: "ignored_countries", value: v }).onConflictDoUpdate({ target: S.settings.key, set: { value: v } }).run();
    return c.json({ ok: true, ignored: [...now] });
  });
  app.post("/trips", async (c) => c.json({ id: db.insert(S.trips).values(tripValues(await body(c))).returning({ id: S.trips.id }).get().id }));
  app.put("/trips/:id", async (c) => {
    db.update(S.trips).set(tripValues(await body(c))).where(eq(S.trips.id, idParam(c))).run();
    return c.json({ ok: true });
  });
  app.delete("/trips/:id", (c) => {
    const id = idParam(c);
    db.transaction((tx) => { tx.delete(S.tripExtras).where(eq(S.tripExtras.tripId, id)).run(); tx.delete(S.trips).where(eq(S.trips.id, id)).run(); });
    return c.json({ ok: true });
  });
  /** Spending outside the bank files (cash, paid by someone else) added to one holiday. */
  app.post("/trips/:id/extras", async (c) => {
    const trip = tripOr404(idParam(c)), b = await body(c);
    const description = str(b.description).trim().slice(0, 120);
    if (!description) throw bad("Say what it was");
    if (!isDate(b.date)) throw bad("Date is required");
    const amount = reqCents(b.amountCents, "amountCents");
    if (amount <= 0 || amount > 100_000_000) throw bad("Amount must be more than 0");
    const cat = b.categoryId === null || b.categoryId === undefined || b.categoryId === "" ? null : Number(b.categoryId);
    if (cat !== null && !allCategories().some((x) => x.id === cat)) throw bad("Unknown category");
    const id = db.insert(S.tripExtras).values({ tripId: trip.id, date: b.date, description, amountCents: amount, categoryId: cat }).returning({ id: S.tripExtras.id }).get().id;
    return c.json({ id });
  });
  app.delete("/trips/:id/extras/:extraId", (c) => {
    const trip = tripOr404(idParam(c)), extraId = Number(c.req.param("extraId"));
    if (!Number.isInteger(extraId)) throw bad("Bad id");
    const r = db.delete(S.tripExtras).where(and(eq(S.tripExtras.id, extraId), eq(S.tripExtras.tripId, trip.id))).run();
    if (!r.changes) throw new HttpError(404, "No such expense");
    return c.json({ ok: true });
  });
  const tripOr404 = (id: number) => { const t = allTrips().find((x) => x.id === id); if (!t) throw new HttpError(404, "No such holiday"); return t; };
  /** The payments that count towards a holiday, and the ones removed from it by hand. */
  app.get("/trips/:id/transactions", (c) => {
    const trip = tripOr404(idParam(c)), v = views();
    return c.json({ counted: tripSpending(trip, v), removed: tripRemoved(trip, v), extras: allExtras().filter((e) => e.tripId === trip.id).sort((a, b) => (a.date < b.date ? 1 : -1)) });
  });
  /** Leave one payment out of a holiday (e.g. a bill paid while away), or put it back. */
  app.post("/trips/:id/transactions/:txId/:action", (c) => {
    const trip = tripOr404(idParam(c));
    const txId = Number(c.req.param("txId")), action = c.req.param("action");
    if (!Number.isInteger(txId) || !["remove", "restore"].includes(action)) throw bad("Bad request");
    const t = db.select().from(S.transactions).where(eq(S.transactions.id, txId)).get();
    if (!t) throw new HttpError(404, "No such transaction");
    const inDates = t.date >= trip.startDate && t.date <= trip.endDate;
    if (action === "remove") db.update(S.transactions).set({ tripExcluded: true, ...(t.tripId === trip.id ? { tripId: null } : {}) }).where(eq(S.transactions.id, txId)).run();
    else db.update(S.transactions).set({ tripExcluded: false, ...(inDates ? {} : { tripId: trip.id }) }).where(eq(S.transactions.id, txId)).run();
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- mortgage
  /** Mortgage payments found in the bank files: transactions in the Mortgage category. */
  const mortgagePayments = () => {
    const mortgageCat = allCategories().find((x) => x.name === "Mortgage");
    return mortgageCat ? allTx().filter((t) => t.categoryId === mortgageCat.id && t.amountCents < 0 && !t.transferId) : [];
  };
  const mortgageNow = () => {
    const bankPaid: Record<string, number> = {};
    for (const t of mortgagePayments()) bankPaid[t.date.slice(0, 7)] = (bankPaid[t.date.slice(0, 7)] || 0) - t.amountCents;
    const pv = getSettings().property_value_cents;
    return mortgageOverview(db.select().from(S.mortgageParts).all(), db.select().from(S.mortgageEvents).all(), today(), pv ? Number(pv) : null, bankPaid, extraLimitBp());
  };
  app.get("/mortgage", (c) => {
    // ?part=<id>: the same overview for one loan part only (its own schedule, charts and months; no bank check)
    if (c.req.query("part") !== undefined) {
      const id = Number(c.req.query("part"));
      if (!Number.isInteger(id) || id < 1) throw bad("Bad loan part");
      const part = db.select().from(S.mortgageParts).where(eq(S.mortgageParts.id, id)).get();
      if (!part) return c.json({ detail: "Not found" }, 404);
      const pv = getSettings().property_value_cents;
      return c.json({ ...mortgageOverview([part], db.select().from(S.mortgageEvents).where(eq(S.mortgageEvents.partId, id)).all(), today(), pv ? Number(pv) : null, {}, 0), bank: null });
    }
    const o = mortgageNow();
    // what the bank files show, also before any loan part is entered: who's paid, how much a month, since when
    const pays = mortgagePayments().sort((a, b) => (a.date < b.date ? -1 : 1));
    const lenders = new Map<string, number>();
    for (const t of pays) { const k = merchantKey(t.counterparty, t.description) || t.counterparty; lenders.set(k, (lenders.get(k) || 0) + 1); }
    const recent = pays.slice(-6).map((t) => -t.amountCents).sort((a, b) => a - b);
    const bank = pays.length ? { count: pays.length, first: pays[0].date, last: pays[pays.length - 1].date, lender: [...lenders.entries()].sort((a, b) => b[1] - a[1])[0][0],
      typicalCents: recent[Math.floor(recent.length / 2)], totalCents: pays.reduce((a, t) => a - t.amountCents, 0) } : null;
    return c.json({ ...o, bank });
  });
  // ---------------------------------------------------------------- bank files → tax return
  // Figures for the Taxes section worked out from the uploaded files (aids; annual statements stay the source).
  const TAX_YEARS = [2021, 2022, 2023, 2024, 2025, 2026];
  const taxYear = (v: unknown) => { const y = Number(v); if (!TAX_YEARS.includes(y)) throw bad("Tax years 2021–2026 only"); return y; };
  type TaxState = { version?: number; years?: Record<string, Record<string, unknown>>; income?: Record<string, { me?: Record<string, unknown>; partner?: Record<string, unknown> }> };
  const readTaxState = (): TaxState => {
    const raw = db.get<{ value: string } | undefined>(sql`SELECT value FROM tax_kv WHERE key = 'state'`)?.value;
    try { return raw ? JSON.parse(raw) as TaxState : {}; } catch { return {}; }
  };
  app.get("/insights/tax", (c) => {
    const txs = allTx();
    const years = TAX_YEARS.filter((y) => txs.some((t) => t.date.startsWith(`${y}-`) || t.date.startsWith(`${y - 1}-12`)));
    const year = c.req.query("year") ? taxYear(c.req.query("year")) : years[years.length - 2] ?? years[years.length - 1] ?? TAX_YEARS[TAX_YEARS.length - 2];
    const accounts = db.select().from(S.accounts).all() as Account[];
    const balances = balancesOn(`${year}-01-01`, txs, accounts).filter((b) => b.kind === "bank" || b.kind === "savings" || b.cents !== null);
    const counted = balances.filter((b) => b.cents !== null && (b.kind === "bank" || b.kind === "savings") && !accounts.find((a) => a.account === b.account)?.hidden);
    const mortgage = db.select().from(S.mortgageParts).all().length ? mortgageInterestForYear(year, mortgageNow().months) : null;
    const state = readTaxState();
    return c.json({
      year, years,
      box3: { date: `${year}-01-01`, accounts: balances, totalCents: counted.reduce((a, b) => a + (b.cents as number), 0), inReturn: state.years?.[year]?.bank ?? "" },
      mortgage: mortgage && { ...mortgage, inReturn: state.income?.[year]?.me?.interest ?? "" },
      income: incomeByPayer(year, txs, allCategories()),
      taxOffice: taxOfficeFlows(year, txs),
    });
  });
  /** Puts a figure from the bank files into the tax return (the module's saved state), on request. */
  app.post("/insights/tax/apply", async (c) => {
    const b = await body(c);
    const year = taxYear(b.year);
    if (!["box3_bank", "mortgage_interest"].includes(b.field)) throw bad("Unknown field");
    if (!Number.isInteger(b.cents) || b.cents < 0 || b.cents > 10_000_000_000) throw bad("Amount must be whole cents");
    const state = readTaxState();
    if (state.version !== undefined && state.version !== 2) throw new HttpError(409, "The tax section has a newer format; fill this in there.");
    const value = centsToDecimal(b.cents);
    const next: TaxState = { version: 2, years: {}, income: {}, ...state };
    if (b.field === "box3_bank") next.years = { ...next.years, [year]: { ...(next.years?.[year] || {}), bank: value } };
    else next.income = { ...next.income, [year]: { ...(next.income?.[year] || {}), me: { ...(next.income?.[year]?.me || {}), interest: value } } };
    db.run(sql`INSERT INTO tax_kv (key, value) VALUES ('state', ${JSON.stringify(next)}) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
    auth.event(c, "tax_figure_filled_from_bank", { year, field: b.field });
    return c.json({ ok: true, value });
  });

  const partValues = (b: Record<string, any>): Omit<MortgagePart, "id"> => {
    if (!["annuity", "linear", "interest_only"].includes(b.type)) throw bad("Unknown type");
    if (!["term", "payment"].includes(b.extraMode ?? "term")) throw bad("Unknown extra repayment mode");
    if (!isDate(b.startDate)) throw bad("First payment date is required");
    const term = Number(b.termMonths);
    if (!Number.isInteger(term) || term < 1 || term > 600) throw bad("Term must be 1–600 months");
    const rate = Number(b.rateBp), relief = Number(b.taxReliefBp ?? 0);
    if (!Number.isInteger(rate) || rate < 0 || rate > 5000) throw bad("Rate must be whole basis points (1.59% = 159)");
    if (!Number.isInteger(relief) || relief < 0 || relief > 10000) throw bad("Tax relief must be whole basis points (40% = 4000)");
    return { name: str(b.name, "Loan part").trim() || "Loan part", principalCents: reqCents(b.principalCents, "principalCents"), rateBp: rate, type: b.type,
      startDate: b.startDate, termMonths: term, fixedUntil: isDate(b.fixedUntil) ? b.fixedUntil : null, extraMode: b.extraMode ?? "term", taxReliefBp: relief,
      firstInterestCents: optCents(b.firstInterestCents, "firstInterestCents") };
  };
  app.post("/mortgage/parts", async (c) => c.json({ id: db.insert(S.mortgageParts).values(partValues(await body(c))).returning({ id: S.mortgageParts.id }).get().id }));
  app.put("/mortgage/parts/:id", async (c) => {
    db.update(S.mortgageParts).set(partValues(await body(c))).where(eq(S.mortgageParts.id, idParam(c))).run();
    return c.json({ ok: true });
  });
  app.delete("/mortgage/parts/:id", (c) => {
    db.delete(S.mortgageParts).where(eq(S.mortgageParts.id, idParam(c))).run();
    return c.json({ ok: true });
  });
  app.post("/mortgage/events", async (c) => {
    const b = await body(c);
    if (!["extra", "rate", "note"].includes(b.type)) throw bad("Unknown event type");
    if (!isDate(b.date)) throw bad("Date is required");
    const partId = Number(b.partId);
    if (!Number.isInteger(partId) || !db.select({ id: S.mortgageParts.id }).from(S.mortgageParts).where(eq(S.mortgageParts.id, partId)).get()) throw bad("Unknown loan part");
    if (b.fixedUntil != null && b.fixedUntil !== "" && !(b.type === "rate" && isDate(b.fixedUntil) && b.fixedUntil > b.date)) throw bad("Fixed until must be a date after the new rate starts");
    const ev: Omit<MortgageEvent, "id"> = { partId, date: b.date, type: b.type, note: str(b.note),
      valueCents: b.type === "extra" ? reqCents(b.valueCents, "valueCents") : 0, rateBp: b.type === "rate" ? Number(b.rateBp) : 0,
      fixedUntil: b.type === "rate" && isDate(b.fixedUntil) ? b.fixedUntil : null };
    if (b.type === "rate" && (!Number.isInteger(ev.rateBp) || ev.rateBp < 0 || ev.rateBp > 5000)) throw bad("Rate must be whole basis points (1.59% = 159)");
    if (b.type === "extra" && ev.valueCents <= 0) throw bad("An extra repayment must be more than € 0");
    if (b.type === "note" && !ev.note) throw bad("Write a note");
    return c.json({ id: db.insert(S.mortgageEvents).values(ev).returning({ id: S.mortgageEvents.id }).get().id });
  });
  app.delete("/mortgage/events/:id", (c) => {
    db.delete(S.mortgageEvents).where(eq(S.mortgageEvents.id, idParam(c))).run();
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- subscriptions
  const cipher = makeCipher(secretKey);
  const subscriptionData = () => subscriptionsOf(db, today(), storedRates(mainDb));
  /** Payments that are due within their reminder window, and subscriptions you wanted to cancel by now (a banner on every screen). */
  app.get("/subscriptions/reminders", (c) => { const { reminders, toCancel } = subscriptionData().totals; return c.json({ reminders, toCancel }); });
  app.get("/subscriptions", (c) => c.json(subscriptionScreen(db, today(), storedRates(mainDb), !!fetchRates)));

  // ---- phone notifications (ntfy): each person's own
  app.get("/subscriptions/phone", (c) => c.json({ available: !!ntfy, ...phoneSettings(db) }));
  /** Needs your password again: this decides where notifications go. */
  app.put("/subscriptions/phone", auth.requireRecentAuth, async (c) => {
    if (!ntfy) throw new HttpError(404, "Notifications aren't available here.");
    const b = await body(c);
    const topic = str(b.topic).trim();
    if (topic && !/^[A-Za-z0-9_-]{1,64}$/.test(topic)) throw bad("Topics use letters, digits, - and _ only (up to 64).");
    if (b.token !== undefined && b.token !== null && !(typeof b.token === "string" && /^tk_[A-Za-z0-9]{10,100}$/.test(b.token))) throw bad("ntfy access tokens start with tk_.");
    const server = await ntfy.check(str(b.server).trim() || "https://ntfy.sh");
    await savePhoneSettings(db, cipher, { server, topic, lang: b.lang === "pt" ? "pt" : "en", token: b.token });
    auth.event(c, "settings_changed", { fields: ["phone_notifications"] });
    return c.json({ available: true, ...phoneSettings(db) });
  });
  app.post("/subscriptions/phone/test", async (c) => {
    if (!ntfy) throw new HttpError(404, "Notifications aren't available here.");
    const pt = phoneSettings(db).lang === "pt";
    await sendNote(db, cipher, ntfy, { title: "MyFinances", message: pt ? "As notificações funcionam. Vai recebê-las aqui antes de um pagamento." : "Notifications work. You'll get them here before a payment.", tags: ["bell"] });
    return c.json({ ok: true });
  });

  // ---- calendar address: read without a session (a calendar can't sign in), so its 256-bit token is the key
  const FEED = "/api/calendar.ics";
  app.get("/subscriptions/calendar", async (c) => {
    const row = mainDb.select().from(S.calendarFeeds).where(eq(S.calendarFeeds.userId, (c.get("me" as never) as Me).id)).get();
    let path: string | null = null;
    if (row) try { path = `${FEED}?k=${await cipher.decrypt(row.tokenEnc)}`; } catch { /* made with another key: a new one can be made */ }
    return c.json({ available: calendarFeed, on: !!row, createdAt: row?.createdAt ?? null, lastUsedAt: row?.lastUsedAt ?? null, path, publicAddress: publicAddress().url });
  });
  /** A new address; the old one stops working. Needs your password again: whoever has it sees your subscriptions. */
  app.post("/subscriptions/calendar", auth.requireRecentAuth, async (c) => {
    if (!calendarFeed) throw new HttpError(404, "The calendar address isn't available here.");
    const token = randomToken(), userId = (c.get("me" as never) as Me).id;
    const set = { tokenHash: await sha256Hex(token), tokenEnc: await cipher.encrypt(token), createdAt: now(), lastUsedAt: null };
    mainDb.insert(S.calendarFeeds).values({ userId, ...set }).onConflictDoUpdate({ target: S.calendarFeeds.userId, set }).run();
    const lang = (await body(c)).lang === "pt" ? "pt" : "en";
    db.insert(S.settings).values({ key: "phone_lang", value: lang }).onConflictDoUpdate({ target: S.settings.key, set: { value: lang } }).run();
    auth.event(c, "calendar_address_made");
    return c.json({ ok: true });
  });
  app.delete("/subscriptions/calendar", (c) => {
    const gone = mainDb.delete(S.calendarFeeds).where(eq(S.calendarFeeds.userId, (c.get("me" as never) as Me).id)).run() as { changes?: number };
    if (gone.changes) auth.event(c, "calendar_address_removed");
    return c.json({ ok: true });
  });
  app.get("/calendar.ics", async (c) => {
    const k = c.req.query("k") ?? "";
    if (!calendarFeed || !/^[A-Za-z0-9_-]{43}$/.test(k)) throw new HttpError(404, "Not found");
    const feed = mainDb.select().from(S.calendarFeeds).where(eq(S.calendarFeeds.tokenHash, await sha256Hex(k))).get();
    const user = feed && mainDb.select().from(S.authUser).where(and(eq(S.authUser.id, feed.userId), eq(S.authUser.status, "active"))).get();
    if (!feed || !user || (user.dataKey && !people)) throw new HttpError(404, "Not found");
    const at = now();
    if (!feed.lastUsedAt || at - feed.lastUsedAt > 10 * 60_000) mainDb.update(S.calendarFeeds).set({ lastUsedAt: at }).where(eq(S.calendarFeeds.userId, feed.userId)).run();
    const ics = subscriptionsCalendar(user.dataKey ? people!.open(user.dataKey) : mainDb, today(), at, storedRates(mainDb));
    return c.body(ics, 200, { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="myfinances.ics"', "Cache-Control": "private, no-store" });
  });

  // ---- your own subscription <-> the payments found in the bank data
  const ownSubscription = (id: number) => {
    const row = db.select().from(S.subscriptions).where(eq(S.subscriptions.id, id)).get();
    if (!row) throw new HttpError(404, "Subscription not found");
    if (row.origin !== "manual") throw bad("Only subscriptions you added yourself can be linked to bank payments");
    return row;
  };
  /** Link: your subscription takes over the bank payments (their amounts and dates); your settings stay. */
  app.post("/subscriptions/:id/link", async (c) => {
    const row = ownSubscription(idParam(c));
    const key = str((await body(c)).key);
    const detected = subscriptionData().items.find((i) => i.source === "bank" && i.key === key);
    if (!key || !detected) throw bad("Those bank payments weren't found");
    if (detected.origin === "manual") throw bad(`Those payments are already linked to ${detected.name}`);
    db.transaction((tx) => {
      // settings you made on the detected payments before move over where yours are empty
      const other = tx.select().from(S.subscriptions).where(eq(S.subscriptions.key, key)).get();
      if (other) {
        for (const p of tx.select().from(S.subscriptionPayers).where(eq(S.subscriptionPayers.subscriptionId, other.id)).all())
          tx.insert(S.subscriptionPayers).values({ subscriptionId: row.id, year: p.year, payer: p.payer }).onConflictDoNothing().run();
        tx.update(S.subscriptions).set({ remindDays: row.remindDays ?? other.remindDays, notes: row.notes || other.notes, shared: row.shared || other.shared }).where(eq(S.subscriptions.id, row.id)).run();
        tx.delete(S.subscriptions).where(eq(S.subscriptions.id, other.id)).run();
      }
      tx.update(S.subscriptions).set({ key, amountCents: null, currency: "EUR" }).where(eq(S.subscriptions.id, row.id)).run();
      tx.delete(S.subscriptionLinkDismissals).where(eq(S.subscriptionLinkDismissals.subscriptionId, row.id)).run();
    });
    auth.event(c, "subscription_linked", { id: row.id });
    return c.json({ ok: true });
  });
  /** Unlink: your subscription stands alone again (with the last amount paid); the payments show separately. */
  app.post("/subscriptions/:id/unlink", (c) => {
    const row = ownSubscription(idParam(c));
    if (!row.key) throw bad("This subscription isn't linked to bank payments");
    const detected = subscriptionData().items.find((i) => i.id === row.id);
    db.transaction((tx) => {
      tx.update(S.subscriptions).set({ key: null, amountCents: row.amountCents ?? detected?.amountCents ?? null }).where(eq(S.subscriptions.id, row.id)).run();
      tx.insert(S.subscriptionLinkDismissals).values({ subscriptionId: row.id, bankKey: row.key! }).onConflictDoNothing().run();
    });
    auth.event(c, "subscription_unlinked", { id: row.id });
    return c.json({ ok: true });
  });
  /** "No, that's not it": don't suggest these payments for this subscription again. */
  app.post("/subscriptions/:id/dismiss-link", async (c) => {
    const row = ownSubscription(idParam(c));
    const key = str((await body(c)).key).slice(0, 300);
    if (!key) throw bad("Which bank payments?");
    db.insert(S.subscriptionLinkDismissals).values({ subscriptionId: row.id, bankKey: key }).onConflictDoNothing().run();
    return c.json({ ok: true });
  });
  app.put("/subscriptions", async (c) => {
    const b = await body(c);
    if (!ALL_PERIODS.includes(b.period)) throw bad("Unknown period");
    const name = str(b.name).trim();
    if (!name) throw bad("Give it a name");
    const intervalCount = b.intervalCount === undefined ? 1 : Number(b.intervalCount);
    if (!Number.isInteger(intervalCount) || intervalCount < 1 || intervalCount > (b.period === "daily" ? 365 : 36)) throw bad(b.period === "daily" ? "Every: a whole number from 1 to 365" : "Every: a whole number from 1 to 36");
    const startDate = str(b.startDate);
    if (startDate && (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || Number.isNaN(Date.parse(startDate)))) throw bad("First payment: a date (YYYY-MM-DD)");
    const remindDays = b.remindDays === null || b.remindDays === undefined || b.remindDays === "" ? null : Number(b.remindDays);
    if (remindDays !== null && (!Number.isInteger(remindDays) || remindDays < 0 || remindDays > 30)) throw bad("Reminder: 0 to 30 days before");
    const catalogId = str(b.catalogId);
    if (catalogId && !CATALOG_BY_ID.has(catalogId)) throw bad("Unknown service");
    let row = b.id ? db.select().from(S.subscriptions).where(eq(S.subscriptions.id, Number(b.id))).get()
      : b.key ? db.select().from(S.subscriptions).where(eq(S.subscriptions.key, String(b.key))).get() : undefined;
    if (b.id && !row) throw new HttpError(404, "Subscription not found");
    // fields added in 1.4 keep their value when they aren't sent
    const text = (key: "category" | "paymentMethod" | "url" | "cancelBy", max: number) => {
      if (b[key] === undefined) return row?.[key] ?? "";
      const v = typeof b[key] === "string" ? b[key].trim() : null;
      if (v === null || v.length > max) throw bad(`Category and payment method: ${max} characters at most`);
      return v;
    };
    const cancelBy = text("cancelBy", 60);
    if (cancelBy && (!isDate(cancelBy) || Number.isNaN(Date.parse(cancelBy)))) throw bad("Reminder to cancel: a date (YYYY-MM-DD)");
    let url = b.url === undefined ? row?.url ?? "" : str(b.url).trim();
    if (url) {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
      let u: URL | null = null;
      try { u = new URL(url); } catch { /* refused below */ }
      if (!u || !["https:", "http:"].includes(u.protocol) || u.username || u.password || !u.hostname.includes(".") || url.length > 300) throw bad("Website: an address like https://www.netflix.com/account");
      url = u.href;
    }
    const amountCents = optCents(b.amountCents, "amountCents");
    if (amountCents !== null && (amountCents < 0 || amountCents > 100_000_000_000)) throw bad("Price: 0 or more");
    // a price that follows the bank payments is in euros
    const currency = amountCents === null ? "EUR" : b.currency === undefined ? row?.currency ?? "EUR" : str(b.currency);
    if (currency !== "EUR") {
      if (!fetchRates || !CURRENCIES.includes(currency)) throw bad("Unknown currency");
      const rates = await refreshRates(mainDb, fetchRates, now());
      if (!rates || !Object.hasOwn(rates.rates, currency)) throw new HttpError(503, "The exchange rates can't be read right now. Try again later, or enter the price in euros.");
    }
    const ended = !!b.ended;
    let replacedBy = b.replacedBy === undefined ? row?.replacedBy ?? null : b.replacedBy === null || b.replacedBy === "" ? null : Number(b.replacedBy);
    if (!ended) replacedBy = null;
    else if (b.replacedBy !== undefined && replacedBy !== null && (replacedBy === row?.id || !db.select({ id: S.subscriptions.id }).from(S.subscriptions).where(eq(S.subscriptions.id, replacedBy)).get())) throw bad("Replaced by: pick another subscription of yours");
    const vals = { name, amountCents, period: b.period, payDay: str(b.payDay), notes: str(b.notes),
      shared: !!b.shared, hidden: !!b.hidden, ended, intervalCount, startDate, remindDays, catalogId, currency, url, cancelBy, replacedBy,
      category: text("category", 60), paymentMethod: text("paymentMethod", 60), autoRenew: b.autoRenew === undefined ? row?.autoRenew ?? true : b.autoRenew !== false,
      endedOn: ended ? row?.endedOn || today() : "" };
    if (row) db.update(S.subscriptions).set(vals).where(eq(S.subscriptions.id, row.id)).run();
    else row = db.insert(S.subscriptions).values({ key: b.key ? String(b.key) : null, origin: b.key ? "bank" : "manual", ...vals }).returning().get();
    return c.json({ id: row!.id });
  });
  app.delete("/subscriptions/:id", (c) => {
    const id = idParam(c);
    db.transaction((tx) => {
      tx.update(S.subscriptions).set({ replacedBy: null }).where(eq(S.subscriptions.replacedBy, id)).run();
      tx.delete(S.subscriptions).where(eq(S.subscriptions.id, id)).run();
    });
    return c.json({ ok: true });
  });
  app.put("/subscriptions/:id/payers", async (c) => {
    const id = idParam(c), b = await body(c);
    const year = Number(b.year), payer = str(b.payer).trim();
    if (!Number.isInteger(year) || year < 1990 || year > 2200) throw bad("Year is required (1990–2200)");
    if (payer.length > 60) throw bad("Name: 60 characters at most");
    if (!db.select({ id: S.subscriptions.id }).from(S.subscriptions).where(eq(S.subscriptions.id, id)).get()) throw new HttpError(404, "Subscription not found");
    const where = and(eq(S.subscriptionPayers.subscriptionId, id), eq(S.subscriptionPayers.year, year));
    if (!payer) db.delete(S.subscriptionPayers).where(where).run();
    else db.insert(S.subscriptionPayers).values({ subscriptionId: id, year, payer })
      .onConflictDoUpdate({ target: [S.subscriptionPayers.subscriptionId, S.subscriptionPayers.year], set: { payer } }).run();
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- accounts & net worth
  const allHoldings = (): Holding[] => db.select().from(S.holdings).all();
  const accountsList = (): AccountInfo[] => {
    const held = new Set(allHoldings().map((h) => h.account));
    return accountsInfo(allTx(), db.select().from(S.accounts).all() as Account[], db.select().from(S.imports).all() as ImportRecord[])
      .map((a) => (held.has(a.account) ? { ...a, balanceSource: "your holdings" as const } : a));
  };
  app.get("/accounts", (c) => c.json(accountsList()));
  // values over time: every balance or home value you enter is kept with its date
  const keepValue = (subject: "account" | "home", account: string, date: string, valueCents: number) =>
    db.insert(S.valuations).values({ subject, account, date, valueCents }).onConflictDoUpdate({ target: [S.valuations.subject, S.valuations.account, S.valuations.date], set: { valueCents } }).run();
  const dropValue = (subject: "account" | "home", account: string, date: string) =>
    db.delete(S.valuations).where(and(eq(S.valuations.subject, subject), eq(S.valuations.account, account), eq(S.valuations.date, date))).run();
  app.put("/accounts", async (c) => {
    const b = await body(c);
    let account = str(b.account).trim();
    if (!account) throw bad("Give the account a name");
    if (account.length > 64) throw bad("Account: 64 characters at most");
    if (looksLikeIban(account)) account = normIban(account);
    if (!["bank", "savings", "investment", "other"].includes(b.kind ?? "bank")) throw bad("Unknown account type");
    if ("name" in b && str(b.name).trim().length > 60) throw bad("Account name: 60 characters at most");
    const manual = optCents(b.manualBalanceCents, "manualBalanceCents");
    const vals = { name: str(b.name).trim(), kind: b.kind ?? "bank", manualBalanceCents: manual, manualDate: manual !== null ? today() : null, hidden: !!b.hidden };
    // on an existing account only the fields sent are changed (naming an account after an upload keeps its other settings)
    const set: Partial<typeof vals> = {};
    if ("name" in b) set.name = vals.name;
    if ("kind" in b) set.kind = vals.kind;
    if ("manualBalanceCents" in b) { set.manualBalanceCents = vals.manualBalanceCents; set.manualDate = vals.manualDate; }
    if ("hidden" in b) set.hidden = vals.hidden;
    const old = db.select().from(S.accounts).where(eq(S.accounts.account, account)).get(), isNew = !old;
    if (old && allHoldings().some((h) => h.account === account)) {
      if ("kind" in b && vals.kind !== "investment") throw bad("This account has holdings, so it stays an investment account");
      if ("manualBalanceCents" in b && manual !== old.manualBalanceCents) throw bad("This balance is the sum of the account's holdings. Change those on the Overview.");
      delete b.manualBalanceCents; delete set.manualBalanceCents; delete set.manualDate; // unchanged: keeps its date
    }
    db.insert(S.accounts).values({ account, ...vals }).onConflictDoUpdate({ target: S.accounts.account, set: Object.keys(set).length ? set : { name: vals.name } }).run();
    if ("manualBalanceCents" in b) { if (manual !== null) keepValue("account", account, today(), manual); else dropValue("account", account, today()); }
    // a new IBAN of yours: payments to and from it become transfers, not spending or income
    const changed = isNew && looksLikeIban(account) ? recategorize() : 0;
    if (isNew && looksLikeIban(account)) auth.event(c, "own_account_added", { changed });
    return c.json({ ok: true, changed });
  });
  app.delete("/accounts/:account", (c) => {
    if (allHoldings().some((h) => h.account === c.req.param("account"))) throw bad("This account has holdings. Delete those first, on the Overview.");
    db.delete(S.accounts).where(eq(S.accounts.account, c.req.param("account"))).run();
    db.delete(S.valuations).where(and(eq(S.valuations.subject, "account"), eq(S.valuations.account, c.req.param("account")))).run();
    return c.json({ ok: true, changed: looksLikeIban(c.req.param("account")) ? recategorize() : 0 });
  });
  // ---------------------------------------------------------------- investment holdings
  const holdingOr404 = (id: number) => { const h = db.select().from(S.holdings).where(eq(S.holdings.id, id)).get(); if (!h) throw new HttpError(404, "No such holding"); return h; };
  /** The account's balance becomes the sum of its holdings, and is kept with today's date for net worth over time. */
  const syncAccount = (account: string) => {
    const valueCents = allHoldings().filter((h) => h.account === account).reduce((a, h) => a + holdingValue(h.quantityE8, h.priceE4), 0);
    db.update(S.accounts).set({ manualBalanceCents: valueCents, manualDate: today() }).where(eq(S.accounts.account, account)).run();
    keepValue("account", account, today(), valueCents);
  };
  const checkPrice = (v: unknown): number => { if (!isCents(v) || v < 0 || v > PRICE_MAX) throw bad("Enter a price like 104,25"); return v; };
  const checkValue = (quantityE8: number, priceE4: number) => { if (holdingValue(quantityE8, priceE4) > VALUE_MAX) throw bad("That amount isn't possible"); };
  const holdingValues = (b: Record<string, any>, old: Holding | null) => {
    const name = str(b.name).trim(), ticker = str(b.ticker).trim().toUpperCase(), account = str(b.account).trim();
    if (!name || name.length > 80) throw bad("Give the holding a name of at most 80 characters");
    if (ticker && !/^[A-Z0-9.:^=-]{1,20}$/.test(ticker)) throw bad("That symbol isn't valid");
    if (!HOLDING_KINDS.includes(b.kind)) throw bad("Unknown type of holding");
    const acc = db.select().from(S.accounts).where(eq(S.accounts.account, account)).get();
    if (!acc) throw bad("Unknown account");
    if (acc.kind !== "investment") throw bad("Pick an investment account");
    if (!isCents(b.quantityE8) || b.quantityE8 <= 0 || b.quantityE8 > QUANTITY_MAX) throw bad("Enter how many you own, like 12,5");
    const cash = b.kind === "cash", priceE4 = cash ? 10_000 : checkPrice(b.priceE4), costCents = cash ? null : optCents(b.costCents, "Cost");
    if (costCents !== null && (costCents < 0 || costCents > VALUE_MAX)) throw bad("That amount isn't possible");
    checkValue(b.quantityE8, priceE4);
    return { name, ticker, account, kind: b.kind as Holding["kind"], quantityE8: b.quantityE8 as number, priceE4, costCents, priceDate: old && old.priceE4 === priceE4 ? old.priceDate : today() };
  };
  app.get("/holdings", (c) => c.json(holdingsOverview(allHoldings(), new Map(db.select().from(S.accounts).all().map((a) => [a.account, a.name])))));
  app.post("/holdings", async (c) => {
    const v = holdingValues(await body(c), null);
    if (allHoldings().length >= 500) throw bad("500 holdings at most");
    return c.json({ id: db.transaction(() => { const { id } = db.insert(S.holdings).values(v).returning({ id: S.holdings.id }).get(); syncAccount(v.account); return id; }) });
  });
  /** New prices for several at once: { prices: { "<holding id>": 1/10,000 euro } }. All of them are saved, or none. */
  app.put("/holdings/prices", async (c) => {
    const p = (await body(c)).prices;
    if (!p || typeof p !== "object" || Array.isArray(p)) throw bad("No prices given");
    const byId = new Map(allHoldings().map((h) => [String(h.id), h]));
    const list = Object.entries(p).map(([id, v]) => {
      const h = byId.get(id), priceE4 = checkPrice(v);
      if (!h) throw new HttpError(404, "No such holding");
      if (h.kind === "cash") throw bad("Cash has no price");
      checkValue(h.quantityE8, priceE4);
      return { h, priceE4 };
    });
    db.transaction(() => {
      for (const { h, priceE4 } of list) db.update(S.holdings).set({ priceE4, priceDate: today() }).where(eq(S.holdings.id, h.id)).run();
      for (const account of new Set(list.map((x) => x.h.account))) syncAccount(account);
    });
    return c.json({ ok: true });
  });
  app.put("/holdings/:id", async (c) => {
    const old = holdingOr404(idParam(c)), v = holdingValues(await body(c), old);
    db.transaction(() => { db.update(S.holdings).set(v).where(eq(S.holdings.id, old.id)).run(); for (const a of new Set([old.account, v.account])) syncAccount(a); });
    return c.json({ ok: true });
  });
  /** Deleting an account's last holding leaves its balance as it was: it may have been added by mistake. */
  app.delete("/holdings/:id", (c) => {
    const { id, account } = holdingOr404(idParam(c));
    const last = db.transaction(() => { db.delete(S.holdings).where(eq(S.holdings.id, id)).run(); const none = !allHoldings().some((h) => h.account === account); if (!none) syncAccount(account); return none; });
    return c.json({ ok: true, last });
  });

  app.get("/networth", (c) => {
    const parts = db.select().from(S.mortgageParts).all();
    const pv = Number(getSettings().property_value_cents || 0);
    const o = parts.length ? mortgageOverview(parts, db.select().from(S.mortgageEvents).all(), today(), pv || null) : null;
    // each loan part on its own line in the side panel (debts)
    const loans = (o?.parts ?? []).map((p) => ({ id: p.id, name: p.name, balanceCents: p.balanceCents }));
    return c.json({ ...netWorth(accountsList(), pv, o ? (o.totals.balanceCents as number) : 0), loans });
  });

  /** Net worth at the end of every month, and the values you entered before today. */
  app.get("/networth/history", (c) => {
    const parts = db.select().from(S.mortgageParts).all(), events = db.select().from(S.mortgageEvents).all(), propertyValueCents = Number(getSettings().property_value_cents || 0);
    const valuations = db.select().from(S.valuations).all();
    const mortgageBalanceCents = parts.length ? (mortgageOverview(parts, events, today(), propertyValueCents || null).totals.balanceCents as number) : 0;
    const imports = db.select().from(S.imports).all() as ImportRecord[];
    return c.json({ ...netWorthHistory({ txs: allTx(), imports, accounts: accountsList(), valuations, parts, events, propertyValueCents, mortgageBalanceCents, todayIso: today() }),
      valuations: valuations.filter((v) => v.date < today()).sort((a, b) => (a.date < b.date ? 1 : -1)) });
  });
  /** A balance or home value on an earlier day. Today's are entered in Settings. */
  app.post("/valuations", async (c) => {
    const b = await body(c);
    if (b.subject !== "account" && b.subject !== "home") throw bad("Which account?");
    const account = b.subject === "home" ? "" : str(b.account).trim();
    if (b.subject === "account" && !accountsList().some((a) => a.account === account)) throw bad("Unknown account");
    if (b.subject === "home" && !Number(getSettings().property_value_cents || 0)) throw bad("Enter what your home is worth now first, in Settings");
    if (!realDate(b.date)) throw bad("That date isn't valid");
    if (b.date >= today() || b.date < "1990-01-01") throw bad("Pick a day before today, from 1990 on");
    const valueCents = reqCents(b.valueCents, "Value");
    if (Math.abs(valueCents) > 10_000_000_000 || (b.subject === "home" && valueCents <= 0)) throw bad("That amount isn't possible");
    if (db.select({ n: sql<number>`count(*)` }).from(S.valuations).get()!.n >= 5000) throw bad("5000 values at most");
    keepValue(b.subject, account, b.date, valueCents);
    return c.json({ ok: true });
  });
  app.delete("/valuations/:id", (c) => {
    if (!db.delete(S.valuations).where(eq(S.valuations.id, idParam(c))).run().changes) throw new HttpError(404, "No such value");
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- savings goals
  const goalOr404 = (id: number) => { const g = db.select().from(S.goals).where(eq(S.goals.id, id)).get(); if (!g) throw new HttpError(404, "No such goal"); return g; };
  const goalValues = (b: Record<string, any>, id: number | null) => {
    const name = str(b.name).trim();
    if (!name) throw bad("Give the goal a name");
    if (name.length > 60) throw bad("Goal name: 60 characters at most");
    const targetCents = reqCents(b.targetCents, "Target");
    if (targetCents <= 0 || targetCents > 10_000_000_000) throw bad("Target must be more than 0");
    const targetDate = b.targetDate ?? "";
    if (targetDate !== "" && !realDate(targetDate)) throw bad("That date isn't valid");
    const account = str(b.account).trim();
    if (account && !accountsList().some((a) => a.account === account)) throw bad("Unknown account");
    const other = account ? db.select().from(S.goals).where(eq(S.goals.account, account)).all().find((g) => g.id !== id) : undefined;
    if (other) throw bad("Another goal already counts that account");
    const savedCents = account ? 0 : optCents(b.savedCents, "Saved so far") ?? 0;
    if (savedCents < 0 || savedCents > 10_000_000_000) throw bad("Saved so far must be 0 or more");
    return { name, targetCents, targetDate, account, savedCents };
  };
  app.get("/goals", (c) => c.json({ goals: goalViews(db.select().from(S.goals).all(), accountsList(), allTx(), today()) }));
  app.post("/goals", async (c) => {
    const v = goalValues(await body(c), null);
    if (db.select().from(S.goals).all().length >= 100) throw bad("100 goals at most");
    return c.json({ id: db.insert(S.goals).values(v).returning({ id: S.goals.id }).get().id });
  });
  app.put("/goals/:id", async (c) => {
    const { id } = goalOr404(idParam(c));
    db.update(S.goals).set(goalValues(await body(c), id)).where(eq(S.goals.id, id)).run();
    return c.json({ ok: true });
  });
  app.delete("/goals/:id", (c) => {
    db.delete(S.goals).where(eq(S.goals.id, goalOr404(idParam(c)).id)).run();
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- settings
  // ---------------------------------------------------------------- example data ("Show me an example")
  // Only on an empty app; the data is marked so one click can remove all of it again.
  app.post("/example/start", (c) => {
    if (allTx().length) throw new HttpError(409, "Example data can only be loaded into an empty app.");
    db.insert(S.settings).values({ key: "example_data", value: "1" }).onConflictDoUpdate({ target: S.settings.key, set: { value: "1" } }).run();
    return c.json({ ok: true });
  });
  app.delete("/example", auth.requireRecentAuth, (c) => {
    if (getSettings().example_data !== "1") throw new HttpError(409, "There is no example data to remove.");
    db.transaction((tx) => {
      for (const t of DATA_TABLES) tx.delete(t).run();
      tx.delete(S.settings).where(eq(S.settings.key, "example_data")).run();
      tx.update(S.settings).set({ value: "" }).where(eq(S.settings.key, "property_value_cents")).run();
      for (const k of ["own_names", "transfer_dismissed"]) tx.update(S.settings).set({ value: "" }).where(eq(S.settings.key, k)).run();
    });
    seed(db); // default categories and rules back
    auth.event(c, "example_data_removed");
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- one month at a glance
  app.get("/month", (c) => {
    const v = views();
    const q = c.req.query("month");
    const lastFull = (() => { const d = new Date(`${today()}T12:00:00Z`); d.setUTCDate(0); return d.toISOString().slice(0, 7); })();
    const months = [...new Set(v.map((t) => t.date.slice(0, 7)))].sort();
    const month = q && /^\d{4}-(0[1-9]|1[0-2])$/.test(q) ? q : months.includes(lastFull) ? lastFull : months.at(-1) ?? lastFull;
    const dismissed = new Set(jsonList(getSettings().transfer_dismissed));
    const through = month === today().slice(0, 7) ? v.reduce((m, t) => (t.date > m ? t.date : m), "") || null : null;
    return c.json({ ...monthReport(v, allCategories(), month), budgets: monthBudgets(v, allCategories(), month), through, transferSuggestions: transferSuggestions(v, dismissed), ownNames: ownNames() });
  });
  /** "Not between my accounts": don't suggest this counterparty as a transfer again. */
  app.post("/transfers/dismiss", async (c) => {
    const key = str((await body(c)).key).trim().slice(0, 80);
    if (!key) throw bad("Which one?");
    const v = JSON.stringify([...new Set([...jsonList(getSettings().transfer_dismissed), key])].slice(-200));
    db.insert(S.settings).values({ key: "transfer_dismissed", value: v }).onConflictDoUpdate({ target: S.settings.key, set: { value: v } }).run();
    return c.json({ ok: true });
  });

  // The address the app is published at (e.g. a Cloudflare tunnel), and whether local opens go there.
  // One for the whole app: kept in the main database, changed by admins.
  const publicAddress = () => { const s = Object.fromEntries(mainDb.select().from(S.settings).all().map((r) => [r.key, r.value])); return { url: s.public_address ?? "", redirect: s.public_address_redirect === "1" }; };
  // Settings → APIs: asks MyKeys first, so a key added there a moment ago is here
  app.get("/settings/apis", auth.requireAdmin, async (c) => {
    const k = sharedKeys();
    await k?.sync();
    return c.json({ shared: Boolean(k?.key()), myKeys: k?.state() ?? { managed: false, port: 0 } });
  });
  app.get("/settings/public-address", (c) => c.json(publicAddress()));
  app.put("/settings/public-address", auth.requireAdmin, auth.requireRecentAuth, async (c) => {
    const b = await body(c);
    if (typeof b.url !== "string" || typeof b.redirect !== "boolean" || Object.keys(b).some((k) => k !== "url" && k !== "redirect")) throw bad("Send url (text) and redirect (true or false).");
    const url = cleanPublicAddress(b.url);
    if (url === null) throw bad("Enter an https address like https://app.example.com (no path).");
    const set = (key: string, value: string) => mainDb.insert(S.settings).values({ key, value }).onConflictDoUpdate({ target: S.settings.key, set: { value } }).run();
    set("public_address", url);
    set("public_address_redirect", url && b.redirect ? "1" : "0");
    auth.event(c, "settings_changed", { settingKeys: ["public_address", "public_address_redirect"], redirect: !!url && b.redirect });
    return c.json(publicAddress());
  });
  const ownSettings = () => Object.fromEntries(Object.entries(getSettings()).filter(([k]) => !appSetting(k) && !PRIVATE_SETTINGS.has(k)));
  app.get("/settings", (c) => c.json({ ...ownSettings(), mortgage_extra_limit_bp: String(extraLimitBp()), transaction_count: allTx().length }));
  app.put("/settings", async (c) => {
    const b = await body(c);
    if ("home_country" in b && !(typeof b.home_country === "string" && countryList().some((x) => x.code === b.home_country))) throw bad("Unknown country");
    if ("household_name" in b && !(typeof b.household_name === "string" && b.household_name.length <= 60)) throw bad("Household name: 60 characters at most");
    for (const k of ["home_country", "household_name"]) if (k in b) db.insert(S.settings).values({ key: k, value: String(b[k]) }).onConflictDoUpdate({ target: S.settings.key, set: { value: String(b[k]) } }).run();
    if ("property_value_cents" in b) {
      const v = optCents(b.property_value_cents, "property_value_cents"), before = Number(getSettings().property_value_cents || 0);
      if (v !== (before || null)) {
        // the value it had until now, when it was never kept with a date
        if (before && !db.select().from(S.valuations).where(eq(S.valuations.subject, "home")).get()) keepValue("home", "", new Date(Date.parse(`${today()}T00:00:00Z`) - 86400000).toISOString().slice(0, 10), before);
        if (v) keepValue("home", "", today(), v); else dropValue("home", "", today());
      }
      db.insert(S.settings).values({ key: "property_value_cents", value: v === null ? "" : String(v) }).onConflictDoUpdate({ target: S.settings.key, set: { value: v === null ? "" : String(v) } }).run();
    }
    if ("subscriptions_budget_cents" in b) {
      const v = optCents(b.subscriptions_budget_cents, "subscriptions_budget_cents");
      if (v !== null && (v < 0 || v > 100_000_000)) throw bad("Budget: 0 or more");
      const value = v ? String(v) : "";
      db.insert(S.settings).values({ key: "subscriptions_budget_cents", value }).onConflictDoUpdate({ target: S.settings.key, set: { value } }).run();
    }
    if ("own_names" in b) {
      const names = Array.isArray(b.own_names) ? b.own_names.map((n: unknown) => str(n).trim()).filter(Boolean) : null;
      if (!names || names.length > 200 || names.some((n: string) => n.length > 120 || /[<>]/.test(n))) throw bad("Your names and accounts: up to 200, each up to 120 characters");
      const v = JSON.stringify([...new Set(names)]);
      db.insert(S.settings).values({ key: "own_names", value: v }).onConflictDoUpdate({ target: S.settings.key, set: { value: v } }).run();
      recategorize();
    }
    if ("mortgage_extra_limit_bp" in b) {
      const v = Number(b.mortgage_extra_limit_bp);
      if (!Number.isInteger(v) || v < 0 || v > 10000) throw bad("Extra repayment limit must be 0–100% (whole basis points, 10% = 1000)");
      db.insert(S.settings).values({ key: "mortgage_extra_limit_bp", value: String(v) }).onConflictDoUpdate({ target: S.settings.key, set: { value: String(v) } }).run();
    }
    if ("home_country" in b) redetectCountries();
    auth.event(c, "settings_changed", { fields: Object.keys(b).filter((k) => ["home_country", "household_name", "property_value_cents", "mortgage_extra_limit_bp", "own_names", "subscriptions_budget_cents"].includes(k)) });
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- export (CSV per table, JSON of everything)
  // CSV export: quote when needed, and prefix cells that spreadsheets would run as a formula (= + - @, tab, CR) with '
  const csvCell = (v: unknown) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n;\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const toCsv = (header: string[], rows: unknown[][]) => [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
  const decimal = (n: number, digits: number) => { const s = String(n).padStart(digits + 1, "0"); return `${s.slice(0, -digits)}.${s.slice(-digits)}`; };
  const tableExports: Record<string, () => string> = {
    transactions: () => {
      const v = views().reverse(), names = new Map(allTags().map((t) => [t.id, t.name])), tagged = tagsByTransaction(tagLinks());
      return toCsv(["id", "date", "account", "amount", "amount_cents", "currency", "counterparty", "counter_iban", "description", "category", "country", "trip_id", "transfer_id", "balance_cents", "note", "tags"],
        v.map((t) => [t.id, t.date, t.account, centsToDecimal(t.amountCents), t.amountCents, t.currency, t.counterparty, t.counterIban, t.description, t.category ?? "", t.effCountry, t.tripId ?? "", t.transferId ?? "", t.balanceCents ?? "", t.note, (tagged.get(t.id) ?? []).map((id) => names.get(id)).join("; ")]));
    },
    categories: () => toCsv(["id", "name", "color", "kind", "fixed", "icon", "parent_id", "budget_cents"], allCategories().map((x) => [x.id, x.name, x.color, x.kind, x.fixed, x.icon, x.parentId ?? "", x.budgetCents ?? ""])),
    rules: () => toCsv(["id", "pattern", "category_id", "direction", "priority", "builtin", "no_card"], allRules().map((r) => [r.id, r.pattern, r.categoryId, r.direction, r.priority, r.builtin, r.noCard])),
    accounts: () => toCsv(["account", "name", "kind", "balance", "balance_cents", "balance_date", "balance_source", "hidden"],
      accountsList().map((a) => [a.account, a.name, a.kind, a.balanceCents === null ? "" : centsToDecimal(a.balanceCents), a.balanceCents ?? "", a.balanceDate ?? "", a.balanceSource ?? "", a.hidden])),
    valuations: () => toCsv(["id", "subject", "account", "date", "value_cents"], db.select().from(S.valuations).all().map((v) => [v.id, v.subject, v.account, v.date, v.valueCents])),
    goals: () => toCsv(["id", "name", "target_cents", "target_date", "account", "saved_cents"], db.select().from(S.goals).all().map((g) => [g.id, g.name, g.targetCents, g.targetDate, g.account, g.savedCents])),
    tags: () => toCsv(["id", "name", "color", "transactions", "spent_cents"], tagTotals(allTags(), tagLinks(), views()).map((t) => [t.id, t.name, t.color, t.count, t.spentCents])),
    holdings: () => toCsv(["id", "account", "name", "ticker", "kind", "quantity", "price", "price_date", "value_cents", "cost_cents"],
      allHoldings().map((h) => [h.id, h.account, h.name, h.ticker, h.kind, decimal(h.quantityE8, 8), decimal(h.priceE4, 4), h.priceDate, holdingValue(h.quantityE8, h.priceE4), h.costCents ?? ""])),
    trips: () => toCsv(["id", "name", "country", "start_date", "end_date", "notes"], allTrips().map((t) => [t.id, t.name, t.country ?? "", t.startDate, t.endDate, t.notes])),
    mortgage_parts: () => toCsv(["id", "name", "principal_cents", "rate_bp", "type", "start_date", "term_months", "fixed_until", "extra_mode", "tax_relief_bp", "first_interest_cents"],
      db.select().from(S.mortgageParts).all().map((p) => [p.id, p.name, p.principalCents, p.rateBp, p.type, p.startDate, p.termMonths, p.fixedUntil ?? "", p.extraMode, p.taxReliefBp, p.firstInterestCents ?? ""])),
    mortgage_events: () => toCsv(["id", "part_id", "date", "type", "value_cents", "rate_bp", "fixed_until", "note"], db.select().from(S.mortgageEvents).all().map((e) => [e.id, e.partId, e.date, e.type, e.valueCents, e.rateBp, e.fixedUntil ?? "", e.note])),
    subscriptions: () => toCsv(["id", "key", "name", "amount_cents", "period", "pay_day", "notes", "shared", "hidden", "ended", "currency", "category", "payment_method", "url", "auto_renew", "cancel_by", "ended_on", "replaced_by"],
      db.select().from(S.subscriptions).all().map((s) => [s.id, s.key ?? "", s.name, s.amountCents ?? "", s.period, s.payDay, s.notes, s.shared, s.hidden, s.ended, s.currency, s.category, s.paymentMethod, s.url, s.autoRenew, s.cancelBy, s.endedOn, s.replacedBy ?? ""])),
  };
  app.get("/export/:table{[a-z_]+\\.csv}", (c) => {
    const table = c.req.param("table").replace(/\.csv$/, "");
    const make = Object.hasOwn(tableExports, table) ? tableExports[table] : undefined;
    if (!make) throw new HttpError(404, "Unknown table");
    auth.event(c, "data_exported", { table });
    return c.body(make(), 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${table}.csv"` });
  });
  app.get("/export/all.json", (c) => {
    auth.event(c, "data_exported", { table: "all" });
    const dump = {
      format: "my-finances-export", version: 1, exportedAt: new Date().toISOString(), moneyUnit: "cents", rateUnit: "basis points",
      settings: ownSettings(), accounts: db.select().from(S.accounts).all(), categories: allCategories(), rules: allRules(),
      imports: db.select().from(S.imports).all(), transactions: allTx(), holdings: allHoldings(), tags: allTags(), transactionTags: tagLinks(), trips: allTrips(), tripExtras: allExtras(), merchantDomains: db.select().from(S.merchantDomains).all(), goals: db.select().from(S.goals).all(), valuations: db.select().from(S.valuations).all(),
      mortgageParts: db.select().from(S.mortgageParts).all(), mortgageEvents: db.select().from(S.mortgageEvents).all(),
      subscriptions: db.select().from(S.subscriptions).all(), subscriptionPayers: db.select().from(S.subscriptionPayers).all(), subscriptionLinkDismissals: db.select().from(S.subscriptionLinkDismissals).all(),
    };
    return c.body(JSON.stringify(dump, null, 2), 200, { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="myfinances-${today()}.json"` });
  });

  return app;
}
