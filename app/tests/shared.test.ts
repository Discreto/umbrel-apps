import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  annuityPayment,
  balancesOn,
  NeedsMapping, centsToDecimal, detectCountry, formatEuro, mortgageOverview, parseBankFile, parseCents, schedule, transactionHash,
  type MortgageEvent, type MortgagePart,
} from "@finances/shared";

const sample = (name: string) => new Uint8Array(readFileSync(join(__dirname, "samples", name)));

describe("money in integer cents", () => {
  it.each([
    ["1.234,56", 123456], ["1,234.56", 123456], ["-12,50", -1250], ["+12.50", 1250], ["€ 12,50", 1250], ["(12.50)", -1250],
    ["12.50-", -1250], ["3.850,00", 385000], ["0,1", 10], ["0.07", 7], ["1.000.000", 100000000], ["12.345", 1235], ["-0,01", -1], ["", null], ["abc", null],
  ])("parses %s", (text, cents) => expect(parseCents(text)).toBe(cents));
  it("never produces float artefacts", () => {
    for (let c = -100000; c <= 100000; c += 7) {
      const txt = centsToDecimal(c);
      expect(parseCents(txt)).toBe(c);
      expect(Number.isInteger(parseCents(txt))).toBe(true);
    }
  });
  it("formats Dutch style", () => {
    expect(formatEuro(123456)).toBe("€ 1.234,56");
    expect(formatEuro(-1250)).toBe("-€ 12,50");
    expect(formatEuro(123456, { round: true })).toBe("€ 1.235");
  });
});

describe("bank files", () => {
  it("ING CSV", () => {
    const r = parseBankFile("ing.csv", sample("ing.csv"));
    expect(r.bank).toBe("ING");
    expect(r.transactions).toHaveLength(10);
    const ah = r.transactions.find((t) => t.counterparty === "Albert Heijn 1234")!;
    expect(ah).toMatchObject({ date: "2025-07-03", amountCents: -4567, account: "NL11INGB0001234567", balanceCents: 210433 });
    const gbp = r.transactions.find((t) => t.counterparty === "Some Shop London")!;
    expect(gbp).toMatchObject({ foreignCurrency: "GBP", foreignAmountCents: 1700 });
    expect(r.transactions.every((t) => Number.isInteger(t.amountCents))).toBe(true);
  });
  it("Rabobank CSV", () => {
    const r = parseBankFile("rabo.csv", sample("rabo.csv"));
    expect(r.bank).toBe("Rabobank");
    expect(r.transactions[0]).toMatchObject({ date: "2025-08-02", amountCents: -2345, counterparty: "Jumbo Utrecht", balanceCents: 123456 });
  });
  it("ABN AMRO TXT, with the end balance column", () => {
    const r = parseBankFile("abn.TXT", sample("abn.TXT"));
    expect(r.bank).toBe("ABN AMRO");
    expect(r.transactions.map((t) => t.amountCents)).toEqual([-5000, -2000, 100000]);
    expect(r.transactions[0].balanceCents).toBe(95000);
    expect(r.transactions[2]).toMatchObject({ counterparty: "J Jansen", counterIban: "NL22ABNA0123456789" });
  });
  it("Revolut CSV skips declined payments and adds fees", () => {
    const r = parseBankFile("revolut.csv", sample("revolut.csv"));
    expect(r.bank).toBe("Revolut");
    expect(r.transactions.map((t) => t.amountCents)).toEqual([-540, -1820, 10000]);
  });
  it("generic CSV with preamble and debit/credit columns", () => {
    const r = parseBankFile("millennium.csv", sample("millennium.csv"));
    expect(r.transactions.map((t) => [t.date, t.amountCents])).toEqual([["2025-11-05", -5420], ["2025-11-06", 25000]]);
  });
  it("asks for a column mapping when it can't tell", () => {
    expect(() => parseBankFile("weird.csv", sample("weird.csv"))).toThrow(NeedsMapping);
    const r = parseBankFile("weird.csv", sample("weird.csv"), { header_row: 0, date: "Quando", amount: "Quanto", description: "O que" });
    expect(r.transactions).toEqual([expect.objectContaining({ date: "2025-11-01", amountCents: -1000, description: "Coisa" })]);
  });

  it("CAMT.053 from ING (.001.02): booked entries only, counterparty by direction, closing balance", () => {
    const r = parseBankFile("ing.xml", sample("ing-camt053.xml"));
    expect(r.bank).toBe("ING");
    expect(r.transactions).toHaveLength(4);
    const salary = r.transactions.find((t) => t.amountCents > 0)!;
    expect(salary).toMatchObject({ date: "2025-10-24", amountCents: 385000, counterparty: "Werkgever BV", counterIban: "NL22ABNA0123456789", account: "NL11INGB0001234567" });
    expect(salary.description).toContain("Salaris oktober 2025");
    const mortgage = r.transactions.find((t) => t.counterparty === "ING Hypotheken")!;
    expect(mortgage).toMatchObject({ amountCents: -143225, counterIban: "NL33INGB0009999999" });
    expect(r.transactions.find((t) => t.counterparty === "Some Shop London")).toMatchObject({ foreignCurrency: "GBP", foreignAmountCents: 1700 });
    expect(r.transactions.find((t) => t.balanceCents !== null)).toMatchObject({ date: "2025-10-24", balanceCents: 453208 });
  });
  it("CAMT.053 from Rabobank: a batch entry becomes one transaction per detail", () => {
    const r = parseBankFile("rabo.xml", sample("rabo-camt053.xml"));
    expect(r.bank).toBe("Rabobank");
    expect(r.transactions.map((t) => [t.counterparty, t.amountCents])).toEqual([
      ["Jumbo Utrecht", -2345], ["Taverna Mykonos>MYKONOS GRC", -5500], ["Vattenfall Klantenservice N.V.", -8999], ["Waternet", -3001],
    ]);
  });
  it("CAMT.053 .001.08 (ABN AMRO): status code, party names, date-times", () => {
    const r = parseBankFile("abn.xml", sample("abn-camt053-v8.xml"));
    expect(r.bank).toBe("ABN AMRO");
    expect(r.transactions.map((t) => [t.date, t.amountCents, t.counterparty])).toEqual([
      ["2025-09-01", -5000, "Kruidvat 7781"], ["2025-09-02", -2000, "Bar Pinotxo"], ["2025-09-03", 100000, "J Jansen"],
    ]);
    expect(detectCountry([r.transactions[1].counterparty, r.transactions[1].description])).toBe("ES");
  });
});

describe("dedupe hash", () => {
  const t = { date: "2025-10-01", amountCents: -350, counterparty: "Cafe", description: "Coffee", account: "NL11 INGB 0001 2345 67" };
  it("depends on date, amount, description and account", () => {
    const h = transactionHash(t);
    expect(transactionHash({ ...t })).toBe(h);
    expect(transactionHash({ ...t, account: "NL11INGB0001234567" })).toBe(h); // spaces in IBAN don't matter
    expect(transactionHash({ ...t, amountCents: -351 })).not.toBe(h);
    expect(transactionHash({ ...t, date: "2025-10-02" })).not.toBe(h);
    expect(transactionHash({ ...t, description: "Tea" })).not.toBe(h);
    expect(transactionHash(t, 2)).not.toBe(h);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("mortgage, checked against figures worked out by hand", () => {
  // Made-up loan: € 120.000 linear over 10 years at 3,00%: € 1.000 repaid every month,
  // interest = (120 − k) × € 2,50 in month k, so € 18.150 in total and € 7.260 tax relief at 40%.
  const part: MortgagePart = { id: 1, name: "Linear", principalCents: 12000000, rateBp: 300, type: "linear", startDate: "2024-01-01", termMonths: 120,
    fixedUntil: null, extraMode: "term", taxReliefBp: 4000, firstInterestCents: null };
  const ev = (date: string, type: MortgageEvent["type"], valueCents = 0, rateBp = 0, note = "", fixedUntil: string | null = null): MortgageEvent => ({ id: 0, partId: 1, date, type, valueCents, rateBp, fixedUntil, note });
  it("linear: exact repayments, interest and tax relief to the cent", () => {
    const rows = schedule(part, [ev("2024-06-03", "note", 0, 0, "Checked")]);
    expect(rows).toHaveLength(120);
    expect(rows[0]).toMatchObject({ month: "2024-01", interestCents: 30000, principalCents: 100000, reliefCents: 12000 });
    expect(rows[1]).toMatchObject({ interestCents: 29750, principalCents: 100000 });
    expect(rows.reduce((a, r) => a + r.interestCents, 0)).toBe(1815000);
    expect(rows.reduce((a, r) => a + r.reliefCents, 0)).toBe(726000);
    expect(rows.at(-1)).toMatchObject({ month: "2033-12", balanceCents: 0 });
    expect(rows.find((r) => r.month === "2024-12")!.repaidCents).toBe(1200000);
    expect(rows.find((r) => r.month === "2024-06")!.note).toBe("Checked");
    expect(rows.every((r) => Number.isInteger(r.interestCents) && Number.isInteger(r.balanceCents))).toBe(true);
  });
  it("a first payment rate from the bank statement sets the first month's interest and rate in the month table", () => {
    // 4,10 % on € 120.000 for the first month = € 410,00 interest; later months use the loan's 3,00 %
    const rows = schedule({ ...part, firstInterestCents: 41000 }, []);
    expect(rows[0]).toMatchObject({ month: "2024-01", interestCents: 41000, rateBp: 410, principalCents: 100000, paymentCents: 141000 });
    expect(rows[1]).toMatchObject({ interestCents: 29750, rateBp: 300 });
    const o = mortgageOverview([{ ...part, firstInterestCents: 41000 }], [], "2024-06-15", null);
    expect(o.months[0]).toMatchObject({ month: "2024-01", interestCents: 41000, rateBp: 410 });
  });
  it("an extra repayment shortens the term and saves interest", () => {
    const events = [ev("2025-01-01", "extra", 1000000)];
    const rows = schedule(part, events);
    expect(rows.at(-1)!.month < "2033-12").toBe(true);
    const o = mortgageOverview([part], events, "2026-11-15", 30000000, { "2026-10": 100000 });
    expect(o.totals.monthsSaved).toBeGreaterThanOrEqual(9);
    expect(o.totals.interestSavedCents as number).toBeGreaterThan(0);
    const oct = o.months.find((m) => m.month === "2026-10")!;
    expect(oct.differenceCents).toBe(100000 - oct.paymentCents);
  });
  it("annuity: the textbook payment (€ 200.000, 3%, 30 years = € 843,21)", () => {
    expect(annuityPayment(20000000, 300, 360)).toBe(84321);
  });
  it("a renegotiated rate only counts from its month on; the months before keep the old rate", () => {
    const before = schedule(part, []), after = schedule(part, [ev("2026-07-15", "rate", 0, 200)]);
    expect(after.slice(0, 30)).toEqual(before.slice(0, 30)); // Jan 2024 – Jun 2026 unchanged
    const jul = after.find((r) => r.month === "2026-07")!;
    expect(jul.rateBp).toBe(200);
    expect(jul.interestCents).toBe(Math.round(jul.debtStartCents * 200 / 120000));
    const o = mortgageOverview([part], [ev("2026-07-15", "rate", 0, 200, "", "2036-07-01")], "2026-11-15", null);
    expect(o.parts[0].currentFixedUntil).toBe("2036-07-01");
    expect(o.parts[0].events[0].savedCents).toBe(before.reduce((a, r) => a + r.interestCents, 0) - after.reduce((a, r) => a + r.interestCents, 0));
  });
  it("annuity renegotiation: the payment is worked out again over the months left, same end date", () => {
    const ann: MortgagePart = { ...part, type: "annuity", principalCents: 20000000, termMonths: 360 };
    const rows = schedule(ann, [ev("2026-01-01", "rate", 0, 200)]);
    expect(rows).toHaveLength(360);
    expect(rows[24].paymentCents).toBeLessThan(rows[23].paymentCents);
    expect(rows.at(-1)!.balanceCents).toBe(0);
  });
});

describe("mortgage what-if simulations", () => {
  const part: MortgagePart = { id: 1, name: "Linear", principalCents: 12000000, rateBp: 300, type: "linear", startDate: "2024-01-01", termMonths: 120,
    fixedUntil: null, extraMode: "term", taxReliefBp: 4000, firstInterestCents: null };
  const second: MortgagePart = { ...part, id: 2, name: "Higher rate", rateBp: 500, principalCents: 3000000 };
  const ev = (date: string, valueCents: number, partId = 1): MortgageEvent => ({ id: 0, partId, date, type: "extra", valueCents, rateBp: 0, fixedUntil: null, note: "" });
  const base = { oneOffs: [], yearly: null, keepPlanned: true, rate: null, extraMode: null, target: "auto" as const, respectLimit: true };
  it("no changes: the scenario is the plan", async () => {
    const { simulateMortgage } = await import("@finances/shared");
    const r = simulateMortgage([part], [ev("2027-03-01", 500000)], "2026-11-15", base, 1000);
    expect(r.scenario).toEqual(r.plan);
    expect(r.monthsSooner).toBe(0);
    expect(r.plan.endMonth).toBe(schedule(part, [ev("2027-03-01", 500000)]).at(-1)!.month);
  });
  it("a higher one-off repays sooner and saves interest; leaving the planned one out costs more", async () => {
    const { simulateMortgage } = await import("@finances/shared");
    const planned = [ev("2027-03-01", 500000)];
    const more = simulateMortgage([part], planned, "2026-11-15", { ...base, respectLimit: false, oneOffs: [{ date: "2027-06-01", amountCents: 1000000 }] }, 1000);
    expect(more.monthsSooner).toBeGreaterThan(0);
    expect(more.interestSavedCents).toBeGreaterThan(0);
    expect(more.scenario.extrasCents).toBe(1500000);
    const less = simulateMortgage([part], planned, "2026-11-15", { ...base, keepPlanned: false }, 1000);
    expect(less.monthsSooner).toBeLessThan(0);
    expect(less.interestSavedCents).toBeLessThan(0);
    expect(less.scenario.endMonth).toBe("2033-12");
  });
  it("the yearly limit (10% of everything borrowed) lowers what goes over it, counting what is already planned", async () => {
    const { simulateMortgage } = await import("@finances/shared");
    const r = simulateMortgage([part], [ev("2027-03-01", 1000000)], "2026-11-15", { ...base, oneOffs: [{ date: "2027-06-01", amountCents: 500000 }, { date: "2028-06-01", amountCents: 2000000 }] }, 1000);
    expect(r.extras[0]).toMatchObject({ requestedCents: 500000, appliedCents: 200000, reason: "limit" });
    expect(r.extras[1]).toMatchObject({ requestedCents: 2000000, appliedCents: 1200000, reason: "limit" });
    const free = simulateMortgage([part], [], "2026-11-15", { ...base, respectLimit: false, oneOffs: [{ date: "2027-06-01", amountCents: 2000000 }] }, 1000);
    expect(free.extras[0].appliedCents).toBe(2000000);
    expect(free.scenario.extraYears.find((y) => y.year === "2027")!.overCents).toBe(800000);
  });
  it("yearly extra repayments stop when the loan is repaid; more than is left is not paid", async () => {
    const { simulateMortgage } = await import("@finances/shared");
    const r = simulateMortgage([part], [], "2026-11-15", { ...base, respectLimit: false, yearly: { amountCents: 4000000, month: 1, fromYear: 2027, toYear: null } }, 0);
    const paid = r.extras.reduce((a, e) => a + e.appliedCents, 0);
    expect(paid).toBeLessThan(r.extras.reduce((a, e) => a + e.requestedCents, 0));
    expect(r.extras.at(-1)!.reason).toBe("repaid");
    expect(r.extras.every((e) => e.appliedCents > 0)).toBe(true); // none listed after the loan is repaid
    expect(r.scenario.endMonth! < "2030-01").toBe(true);
    expect(r.scenario.years.at(-1)!.balanceCents).toBe(0);
  });
  it("monthly extra repayments: from a month on, each one counted against the yearly limit", async () => {
    const { simulateMortgage } = await import("@finances/shared");
    const r = simulateMortgage([part], [], "2026-11-15", { ...base, monthly: { amountCents: 50000, from: "2027-01" } }, 1000);
    expect(r.extras[0]).toMatchObject({ date: "2027-01-01", appliedCents: 50000 });
    expect(r.extras.filter((e) => e.date.startsWith("2027")).length).toBe(12);
    expect(r.monthsSooner).toBeGreaterThan(0);
    const capped = simulateMortgage([part], [], "2026-11-15", { ...base, monthly: { amountCents: 200000, from: "2027-01" } }, 1000);
    expect(capped.scenario.extraYears.find((y) => y.year === "2027")!.extraCents).toBe(1200000); // 10% of € 120.000
  });
  it("auto: the extra goes to the highest rate first, the rest to the next loan part", async () => {
    const { simulateMortgage } = await import("@finances/shared");
    const r = simulateMortgage([part, second], [], "2026-11-15", { ...base, respectLimit: false, oneOffs: [{ date: "2027-01-01", amountCents: 3000000 }] }, 1000);
    expect(r.extras[0].parts[0].partId).toBe(2);
    expect(r.extras[0].parts[1].partId).toBe(1);
    expect(r.extras[0].appliedCents).toBe(3000000);
    const one = simulateMortgage([part, second], [], "2026-11-15", { ...base, target: 1, oneOffs: [{ date: "2027-01-01", amountCents: 100000 }] }, 1000);
    expect(one.extras[0].parts).toEqual([{ partId: 1, cents: 100000 }]);
  });
  it("what-if rate: a lower rate from a date saves interest; lower-the-payment keeps the end date", async () => {
    const { simulateMortgage } = await import("@finances/shared");
    const r = simulateMortgage([part], [], "2026-11-15", { ...base, rate: { date: "2027-01-01", rateBp: 200 } }, 1000);
    expect(r.interestSavedCents).toBeGreaterThan(0);
    expect(r.monthsSooner).toBe(0);
    const pay = simulateMortgage([part], [], "2026-11-15", { ...base, extraMode: "payment", oneOffs: [{ date: "2027-01-01", amountCents: 1000000 }] }, 1000);
    expect(pay.scenario.endMonth).toBe(pay.plan.endMonth);
    expect(pay.scenario.years.find((y) => y.year === "2028")!.paymentCents).toBeLessThan(pay.plan.years.find((y) => y.year === "2028")!.paymentCents);
  });
});

describe("insights from bank files", () => {
  const tx = (date: string, amountCents: number, balanceCents: number | null, account = "NL01", pos = 0) =>
    ({ id: 0, date, amountCents, balanceCents, account, pos, counterparty: "x", description: "", categoryId: null, transferId: null } as any);
  it("1 January balance: last balance before the date, or worked back from the first transaction after it", () => {
    expect(balancesOn("2025-01-01", [tx("2024-12-20", -500, 9500), tx("2025-01-03", -100, 9400)], [])[0]).toMatchObject({ cents: 9500, how: "before", check: false });
    expect(balancesOn("2025-01-01", [tx("2025-01-02", -100, 9400)], [])[0]).toMatchObject({ cents: 9500, how: "worked back", check: false });
    expect(balancesOn("2025-01-01", [tx("2025-03-01", -100, 9400)], [])[0]).toMatchObject({ how: "worked back", check: true });
    expect(balancesOn("2025-01-01", [tx("2024-09-01", -100, 9400), tx("2025-04-01", -100, 9300)], [])[0]).toMatchObject({ cents: 9400, check: true });
    expect(balancesOn("2025-01-01", [tx("2024-12-01", -100, null)], [])[0]).toMatchObject({ cents: null, how: "missing" });
  });
});

describe("your subscriptions vs bank payments", () => {
  it("matches by name, by the service's website, and rates the amount and period", async () => {
    const { linkScore } = await import("@finances/shared");
    const m = { name: "HBO Max", catalogId: "", amountCents: 999, period: "monthly" as const };
    expect(linkScore(m, { name: "HBO Max NL", key: "hbo max nl", logoDomain: null, amountCents: 1099, period: "monthly" })).toBe(4);
    expect(linkScore(m, { name: "HBOMAX*Subscription", key: "hbomax", logoDomain: null, amountCents: 1999, period: "yearly" })).toBe(2);
    expect(linkScore(m, { name: "Albert Heijn", key: "albert heijn", logoDomain: null, amountCents: 999, period: "monthly" })).toBe(0);
    expect(linkScore({ name: "Max", catalogId: "", amountCents: 999, period: "monthly" }, { name: "Netflix", key: "netflix", logoDomain: null, amountCents: 999, period: "monthly" })).toBe(0);
  });
});

describe("your own names and transfer suggestions", () => {
  it("matches names written differently, never short fragments", async () => {
    const { ownNameMatcher } = await import("@finances/shared");
    const me = ownNameMatcher(["A M Ferreira"]);
    for (const n of ["A.M. Ferreira", "AM FERREIRA", "Hr A M Ferreira", "a m ferreira cj"]) expect(me(n), n).toBe(true);
    for (const n of ["Ferreira Bakkerij", "J Ferreira", "Albert Heijn", ""]) expect(me(n), n).toBe(false);
    expect(ownNameMatcher(["Jo"])("Jo Bakker")).toBe(false); // under 6 letters: ignored
  });
  it("suggests counterparties money goes to and from, and people you send round amounts to", async () => {
    const { transferSuggestions } = await import("@finances/shared");
    const v = (id: number, amountCents: number, counterparty: string, counterIban = "", extra = {}) =>
      ({ id, date: "2026-10-01", amountCents, counterparty, counterIban, transferId: null, categoryKind: null, categoryFixed: false, ...extra } as any);
    const s = transferSuggestions([
      v(1, -50000, "Joint account", "NL22INGB0007654321"), v(2, 20000, "Joint account", "NL22INGB0007654321"),
      v(3, -10000, "Maria Silva"), v(4, -20000, "Maria Silva"), v(5, -15000, "Maria Silva"),
      v(6, -4210, "Albert Heijn 1234"), v(7, -4210, "Albert Heijn 1234"),
      v(8, -90000, "Hypotheek BV", "NL33INGB0009999999", { categoryFixed: true }), v(9, 10, "Hypotheek BV", "NL33INGB0009999999", { categoryFixed: true }),
    ]);
    expect(s.map((x) => x.name)).toEqual(["Joint account", "Maria Silva"]);
    expect(s[0]).toMatchObject({ reason: "both_ways", counterIban: "NL22INGB0007654321", outCents: 50000, inCents: 20000 });
    expect(s[1]).toMatchObject({ reason: "round_amounts", outCents: 45000 });
    expect(transferSuggestions([v(1, -50000, "Joint account", "NL22INGB0007654321"), v(2, 20000, "Joint account", "NL22INGB0007654321")], new Set(["NL22INGB0007654321"]))).toEqual([]);
  });
});

describe("amounts typed by a person", () => {
  it("dots in groups of three are thousands, as written in Dutch", async () => {
    const { parseTypedCents } = await import("@finances/shared");
    expect(parseTypedCents("10.000")).toBe(1000000);
    expect(parseTypedCents("300.000")).toBe(30000000);
    expect(parseTypedCents("1.250.000")).toBe(125000000);
    expect(parseTypedCents("1.234,56")).toBe(123456);
    expect(parseTypedCents("10,5")).toBe(1050);
    expect(parseTypedCents("12.5")).toBe(1250);
    expect(parseTypedCents("5000")).toBe(500000);
  });
});

describe("billing cycles", () => {
  it("counts the next payment from the first payment date, every N periods", async () => {
    const { nextFromStart, monthlyCents, nextDate } = await import("@finances/shared");
    expect(nextFromStart("2026-01-31", "monthly", 1, "2026-03-01")).toBe("2026-03-31");
    expect(nextFromStart("2026-01-31", "monthly", 1, "2026-02-15")).toBe("2026-02-28");
    expect(nextFromStart("2025-11-10", "monthly", 2, "2026-02-01")).toBe("2026-03-10");
    expect(nextFromStart("2026-01-05", "weekly", 2, "2026-01-20")).toBe("2026-02-02");
    expect(nextFromStart("2024-06-01", "yearly", 1, "2026-06-02")).toBe("2027-06-01");
    expect(nextFromStart("2026-12-24", "monthly", 1, "2026-11-29")).toBe("2026-12-24");
    expect(nextFromStart("", "monthly", 1, "2026-11-29")).toBe(null);
    expect(monthlyCents(6000, "monthly", 2)).toBe(3000);
    expect(monthlyCents(1200, "quarterly", 2)).toBe(200);
    expect(nextDate("2026-01-15", "monthly", 3)).toBe("2026-04-15");
  });
});
