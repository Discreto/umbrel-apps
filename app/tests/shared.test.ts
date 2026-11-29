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
  const ev = (date: string, type: MortgageEvent["type"], valueCents = 0, rateBp = 0, note = ""): MortgageEvent => ({ id: 0, partId: 1, date, type, valueCents, rateBp, note });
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
