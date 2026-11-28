// Box 3 figures per year, each taken from the Belastingdienst page in `src`.
// Checked on 27 November 2026.
export const BD = "https://www.belastingdienst.nl/wps/wcm/connect/";
export const PCT_URL = BD + "nl/box-3/content/met-welke-percentages-is-het-fictief-rendement-berekend";

export type YearRates = {
  hvv: number; t: number; b: number; o: number; d: number; dr: number;
  old?: { lo: number; hi: number; s1: number; s2: number };
  prov?: boolean; src: string; src2?: string;
};

export const RATES: Record<number, YearRates> = {
  2021: { hvv: 50000, t: 0.31, b: 0.0001, o: 0.0569, d: 0.0246, dr: 3200, old: { lo: 0.0003, hi: 0.0569, s1: 50000, s2: 950000 }, src: BD + "fisin/fisin2021/belastingberekening", src2: PCT_URL },
  2022: { hvv: 50650, t: 0.31, b: 0, o: 0.0553, d: 0.0228, dr: 3200, old: { lo: 0, hi: 0.0553, s1: 50650, s2: 962350 }, src: BD + "fisin/fisin2022/belastingberekening", src2: PCT_URL },
  2023: { hvv: 57000, t: 0.32, b: 0.0092, o: 0.0617, d: 0.0246, dr: 3400, src: BD + "nl/box-3/content/berekening-box-3-inkomen-2023" },
  2024: { hvv: 57000, t: 0.36, b: 0.0144, o: 0.0604, d: 0.0261, dr: 3700, src: BD + "nl/box-3/content/berekening-box-3-inkomen-2024" },
  2025: { hvv: 57684, t: 0.36, b: 0.0137, o: 0.0588, d: 0.027, dr: 3800, src: BD + "nl/box-3/content/berekening-box-3-inkomen-2025" },
  2026: { hvv: 59357, t: 0.36, b: 0.0128, o: 0.06, d: 0.027, dr: 3800, prov: true, src: BD + "nl/box-3/content/berekening-box-3-inkomen-2026" },
};
export const YEARS = Object.keys(RATES).map(Number);
export const TOLERANCE = 10;

export const COMPS = ["int", "div", "chg", "rent", "cost", "dint"] as const;
export type Comp = (typeof COMPS)[number];
export const COMP_LABELS: Record<Comp, string> = {
  int: "Interest received", div: "Dividends", chg: "Value change of investments",
  rent: "Rent and other income", cost: "Costs", dint: "Interest paid on box 3 debts",
};

export type YearRecord = {
  bank: string; other: string; debt: string; act: string; paid: string; partner: boolean;
  c: Partial<Record<Comp, string>>; docs: number[]; status: string; notes: string;
};
export const blankRecord = (): YearRecord => ({ bank: "", other: "", debt: "", act: "", paid: "", partner: false, c: {}, docs: [], status: "Not started", notes: "" });

export const EXAMPLE: Record<number, [number, number, number, number | ""]> = {
  2021: [38000, 52000, 0, 11000], 2022: [40000, 60000, 0, -6000], 2023: [41000, 58000, 0, 9000],
  2024: [43000, 66000, 0, 3500], 2025: [42000, 65000, 0, 900], 2026: [44000, 70000, 0, ""],
};

export const DOCS = [
  "Bank and savings balances on 1 January",
  "Investment statement: value on 1 January and 31 December, deposits, withdrawals, dividends",
  "Statements for other box 3 assets and debts (second home, loans, crypto)",
  "The assessment (aanslag) for this year",
  "Annual salary statement (jaaropgaaf), for box 1",
  "Partner's details, if you have a tax partner",
];
export const STATUSES = ["Not started", "Filed", "Assessment received, needs checking", "Correction sent", "Done"];

export const num = (v: unknown): number | null => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
export const eur = (n: number) => (n < 0 ? "− " : "") + "€ " + Math.abs(Math.round(n)).toLocaleString("nl-NL");
export const pct = (n: number) => (n * 100).toFixed(2).replace(".", ",") + "%";
export const filled = (r: YearRecord) => num(r.bank) !== null || num(r.other) !== null;

export const compSum = (r: YearRecord): number | null => {
  const v = COMPS.map((k) => num(r.c[k]));
  if (v.every((x) => x === null)) return null;
  const [i, d, ch, re, co, di] = v.map((x) => x || 0);
  return i + d + ch + re - co - di;
};

function oldMethod(p: YearRates, base: number, k: number) {
  const o = p.old!;
  const per = Math.max(0, base - p.hvv * k) / k;
  const a1 = Math.min(per, o.s1), a2 = Math.max(0, Math.min(per, o.s2) - o.s1), a3 = Math.max(0, per - o.s2);
  const r1 = 0.67 * o.lo + 0.33 * o.hi, r2 = 0.21 * o.lo + 0.79 * o.hi, r3 = o.hi;
  return (a1 * r1 + a2 * r2 + a3 * r3) * k;
}

export type Outcome = "none" | "over" | "under" | "ok";
export type Calc = ReturnType<typeof calc>;

// Follows the Belastingdienst steps; amounts are rounded down to whole euros as they do.
export function calc(y: number, r: YearRecord) {
  const p = RATES[y], k = r.partner ? 2 : 1;
  const bank = num(r.bank) || 0, other = num(r.other) || 0;
  const debtNet = Math.max(0, (num(r.debt) || 0) - p.dr * k);
  const ret = bank * p.b + other * p.o - debtNet * p.d;
  const base = bank + other - debtNet;
  const hvv = p.hvv * k, taxBase = Math.max(0, base - hvv);
  const share = base > 0 ? Math.round((taxBase / base) * 10000) / 10000 : 0;
  const benNew = Math.floor(Math.max(0, ret * share));
  const benOld = p.old ? Math.floor(oldMethod(p, base, k)) : null;
  const ben = benOld !== null ? Math.min(benNew, benOld) : benNew;
  const taxF = Math.floor(ben * p.t);
  const paid = num(r.paid), charged = paid !== null ? paid : taxF;
  const a = num(r.act), hasA = a !== null;
  const taxA = hasA ? Math.floor(Math.max(0, a!) * p.t) : null;
  const known = filled(r) || paid !== null;
  const fict = filled(r) ? taxF : (paid ?? 0);
  const correct = known ? (hasA ? Math.min(fict, taxA!) : fict) : null;
  const diff = known ? charged - correct! : 0;
  const out: Outcome = !known ? "none" : diff > TOLERANCE ? "over" : diff < -TOLERANCE ? "under" : "ok";
  return { p, k, bank, other, debtNet, ret, base, hvv, taxBase, share, benNew, benOld, ben, taxF, paid, charged, hasA, a, taxA, known, correct, diff, out, refund: out === "over" ? diff : 0, owed: out === "under" ? -diff : 0 };
}

const now = () => new Date();
export const thisYear = () => now().getFullYear();
export const daysLeft = (y: number) => Math.ceil((new Date(y + 5, 11, 31, 23, 59).getTime() - now().getTime()) / 864e5);
export const openYear = (y: number) => y < thisYear() && daysLeft(y) > 0;

export function yearState(y: number): { txt: string; tone: "muted" | "warning" | "default" } {
  if (y >= thisYear()) return { txt: `File by 1 May ${y + 1}`, tone: "muted" };
  const d = daysLeft(y);
  if (d <= 0) return { txt: "Correction window closed", tone: "muted" };
  if (d < 120) return { txt: `Correct by 31 Dec ${y + 5} · ${d} days left`, tone: "warning" };
  return { txt: `Correct by 31 Dec ${y + 5}`, tone: "default" };
}

export const SOURCES: [string, string][] = [
  ["Percentages per year, 2017–2025", PCT_URL],
  ...YEARS.map((y) => [`Box 3 calculation ${y}${RATES[y].prov ? " (provisional)" : ""}`, RATES[y].src] as [string, string]),
  ["Opgaaf werkelijk rendement: who, which years, no allowance", BD + "nl/box-3/content/veelgestelde-vragen-opgaaf-werkelijk-rendement"],
  ["Changing a return up to 5 years back", BD + "nl/belastingaangifte/content/ik-heb-een-foutje-ontdekt"],
  ["Ambtshalve vermindering", BD + "nl/bezwaar-en-beroep/content/te-laat-voor-bezwaar-wat-nu"],
];
