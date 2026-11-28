// Whole income tax return (box 1, box 2, credits, deductions), per person and year.
// Every figure comes from the Belastingdienst page in `SRC`; checked on 27 November 2026.
// Covers people below the AOW pension age who lived in the Netherlands all year.
import { BD, calc as box3Calc, num, type YearRecord } from "./tax";

const FISIN = (y: number, ch: string) => `${BD}fisin/fisin${y}/${ch}`;

type Bracket = [upTo: number, rate: number]; // upTo = Infinity for the last
type AK = { a: number; b: number; c: number; d: number; r1: number; r2: number; base2: number; r3: number; base3: number; max: number; r4: number };
export type IncomeRates = {
  box1: Bracket[];
  limit: number;            // rate the benefit of deductions is limited to in the top bracket
  box2: Bracket[];
  ahk: { max: number; from: number; rate: number; onAll: boolean }; // onAll: phase-out on income from all boxes (2025+)
  ak: AK;                   // labour tax credit: brackets a<b<c<d
  iack: { min: number; rate: number; max: number };
  za: number; starter: number; mkb: number;
  ewf: { bands: [upTo: number, pct: number][]; villaFrom: number; villaBase: number };
  hillen: number;
  zorg: { low: number; lowAmt: number; high: number; highAmt: number; up: number };
};

export const INCOME: Record<number, IncomeRates> = {
  2021: { box1: [[68507, 0.371], [Infinity, 0.495]], limit: 0.43, box2: [[Infinity, 0.269]],
    ahk: { max: 2837, from: 21043, rate: 0.05977, onAll: false },
    ak: { a: 10108, b: 21835, c: 35652, d: 105736, r1: 0.04581, r2: 0.28771, base2: 463, r3: 0.02663, base3: 3837, max: 4205, r4: 0.06 },
    iack: { min: 5153, rate: 0.1145, max: 2815 }, za: 6670, starter: 2123, mkb: 0.14,
    ewf: { bands: [[12500, 0], [25000, 0.002], [50000, 0.003], [75000, 0.004], [1110000, 0.005]], villaFrom: 1110000, villaBase: 5550 },
    hillen: 0.9, zorg: { low: 7989, lowAmt: 139, high: 42434, highAmt: 700, up: 35941 } },
  2022: { box1: [[69398, 0.3707], [Infinity, 0.495]], limit: 0.40, box2: [[Infinity, 0.269]],
    ahk: { max: 2888, from: 21317, rate: 0.06007, onAll: false },
    ak: { a: 10350, b: 22356, c: 36649, d: 109346, r1: 0.04541, r2: 0.28461, base2: 470, r3: 0.0261, base3: 3887, max: 4260, r4: 0.0586 },
    iack: { min: 5219, rate: 0.1145, max: 2534 }, za: 6310, starter: 2123, mkb: 0.14,
    ewf: { bands: [[12500, 0], [25000, 0.0015], [50000, 0.0025], [75000, 0.0035], [1130000, 0.0045]], villaFrom: 1130000, villaBase: 5085 },
    hillen: 0.86667, zorg: { low: 8093, lowAmt: 141, high: 42986, highAmt: 709, up: 36409 } },
  2023: { box1: [[73031, 0.3693], [Infinity, 0.495]], limit: 0.3693, box2: [[Infinity, 0.269]],
    ahk: { max: 3070, from: 22660, rate: 0.06095, onAll: false },
    ak: { a: 10740, b: 23201, c: 37691, d: 115295, r1: 0.08231, r2: 0.29861, base2: 884, r3: 0.03085, base3: 4605, max: 5052, r4: 0.0651 },
    iack: { min: 5547, rate: 0.1145, max: 2694 }, za: 5030, starter: 2123, mkb: 0.14,
    ewf: { bands: [[12500, 0], [25000, 0.001], [50000, 0.002], [75000, 0.0025], [1200000, 0.0035]], villaFrom: 1200000, villaBase: 4200 },
    hillen: 0.83333, zorg: { low: 8603, lowAmt: 149, high: 45695, highAmt: 753, up: 38703 } },
  2024: { box1: [[75518, 0.3697], [Infinity, 0.495]], limit: 0.3697, box2: [[67000, 0.245], [Infinity, 0.33]],
    ahk: { max: 3362, from: 24812, rate: 0.0663, onAll: false },
    ak: { a: 11490, b: 24820, c: 39957, d: 124934, r1: 0.08425, r2: 0.31433, base2: 968, r3: 0.02471, base3: 5158, max: 5532, r4: 0.0651 },
    iack: { min: 6073, rate: 0.1145, max: 2950 }, za: 3750, starter: 2123, mkb: 0.1331,
    ewf: { bands: [[12500, 0], [25000, 0.001], [50000, 0.002], [75000, 0.0025], [1310000, 0.0035]], villaFrom: 1310000, villaBase: 4585 },
    hillen: 0.8, zorg: { low: 9420, lowAmt: 163, high: 50034, highAmt: 825, up: 40021 } },
  2025: { box1: [[38441, 0.3582], [76817, 0.3748], [Infinity, 0.495]], limit: 0.3748, box2: [[67804, 0.245], [Infinity, 0.31]],
    ahk: { max: 3068, from: 28406, rate: 0.06337, onAll: true },
    ak: { a: 12169, b: 26288, c: 43071, d: 129078, r1: 0.08053, r2: 0.3003, base2: 980, r3: 0.02258, base3: 5220, max: 5599, r4: 0.0651 },
    iack: { min: 6145, rate: 0.1145, max: 2986 }, za: 2470, starter: 2123, mkb: 0.127,
    ewf: { bands: [[12500, 0], [25000, 0.001], [50000, 0.002], [75000, 0.0025], [1330000, 0.0035]], villaFrom: 1330000, villaBase: 4655 },
    hillen: 0.76666, zorg: { low: 9534, lowAmt: 164, high: 50635, highAmt: 835, up: 40502 } },
  2026: { box1: [[38883, 0.3575], [78426, 0.3756], [Infinity, 0.495]], limit: 0.3756, box2: [[68843, 0.245], [Infinity, 0.31]],
    ahk: { max: 3115, from: 29736, rate: 0.06398, onAll: true },
    ak: { a: 11965, b: 25845, c: 45592, d: 132920, r1: 0.08324, r2: 0.31009, base2: 996, r3: 0.0195, base3: 5300, max: 5685, r4: 0.0651 },
    iack: { min: 6239, rate: 0.1145, max: 3032 }, za: 1200, starter: 2123, mkb: 0.127,
    ewf: { bands: [[12500, 0], [25000, 0.001], [50000, 0.002], [75000, 0.0025], [1350000, 0.0035]], villaFrom: 1350000, villaBase: 4725 },
    hillen: 0.71867, zorg: { low: 9680, lowAmt: 166, high: 51411, highAmt: 848, up: 41123 } },
};

// Where each figure comes from, per year.
export function incomeSources(y: number): [string, string][] {
  const zorgPage = `${BD}bldcontentnl/belastingdienst/prive/relatie_familie_en_gezondheid/gezondheid/aftrek_zorgkosten/hoe_berekent_u_uw_aftrek/drempelbedrag_berekenen/drempelbedrag-${y}`;
  const s: [string, string][] = [
    ["Box 1 brackets and box 2", FISIN(y, "belastingberekening")],
    ["General and labour tax credit, child credit", FISIN(y, "heffingskortingen")],
    ["Eigenwoningforfait and Hillen deduction", FISIN(y, "eigen_woning_en_restschuld_vroegere")],
    ["Self-employed deduction and starters", FISIN(y, "ondernemersaftrek_en_investeringsaftrek")],
    ["Medical costs threshold", zorgPage],
    ["Medical costs increase", FISIN(y, "aftrek_specifieke_zorgkosten")],
    ["Gifts threshold and maximum", FISIN(2026, "aftrek_giften")],
  ];
  if (y >= 2024) s.push(["Box 2 rates", `${BD}bldcontentnl/belastingdienst/prive/vermogen_en_aanmerkelijk_belang/aanmerkelijk_belang/inkomsten_uit_aanmerkelijk_belang/inkomsten_uit_aanmerkelijk_belang`]);
  if (y === 2024) s.push(["SME profit exemption 2024 (13.31%)", `${BD}bldcontentnl/belastingdienst/zakelijk/winst/inkomstenbelasting/verandering_inkomstenbelasting_vorige_jaren/veranderingen-inkomstenbelasting-2024/mkb-winstvrijstelling-2024`]);
  if (y >= 2025) s.push(["SME exemption and deduction limit", `${BD}bldcontentnl/belastingdienst/zakelijk/winst/inkomstenbelasting/inkomstenbelasting_voor_ondernemers/mkb_winstvrijstelling`]);
  if (y >= 2025) s.push(["Deduction limit in the top bracket", `${BD}nl/aftrek-en-kortingen/content/afbouw-tarief-aftrekposten-bij-hoog-inkomen`]);
  return s;
}

export type Person = {
  wage: string; benefits: string; other: string; wageTax: string; child: boolean;
  profit: string; hours: boolean; starter: boolean;
  woz: string; share: string; interest: string;
  gifts: string; medical: string; alimony: string; annuity: string;
  box2: string; divTax: string; prepaid: string;
  assessed: string;
};
export const blankPerson = (): Person => ({ wage: "", benefits: "", other: "", wageTax: "", child: false, profit: "", hours: true, starter: false, woz: "", share: "100", interest: "", gifts: "", medical: "", alimony: "", annuity: "", box2: "", divTax: "", prepaid: "", assessed: "" });
export type IncomeYear = { me: Person; partner: Person };
export const blankIncomeYear = (): IncomeYear => ({ me: blankPerson(), partner: blankPerson() });

const n0 = (v: string) => num(v) ?? 0;
const fl = Math.floor;
function bracketTax(income: number, br: Bracket[]) {
  let t = 0, prev = 0;
  for (const [up, r] of br) { const part = Math.max(0, Math.min(income, up) - prev); t += part * r; prev = up; if (income <= up) break; }
  return t;
}
export function ewf(r: IncomeRates, woz: number) {
  if (woz <= 0) return 0;
  if (woz > r.ewf.villaFrom) return r.ewf.villaBase + 0.0235 * (woz - r.ewf.villaFrom);
  for (const [up, p] of r.ewf.bands) if (woz <= up) return woz * p;
  return 0;
}
export function arbeidskorting(k: AK, ai: number) {
  if (ai <= 0) return 0;
  if (ai <= k.a) return ai * k.r1;
  if (ai <= k.b) return k.base2 + k.r2 * (ai - k.a);
  if (ai <= k.c) return k.base3 + k.r3 * (ai - k.b);
  if (ai <= k.d) return Math.max(0, k.max - k.r4 * (ai - k.c));
  return 0;
}
export function ahk(r: IncomeRates, income: number) {
  return Math.max(0, r.ahk.max - Math.max(0, income - r.ahk.from) * r.ahk.rate);
}
function zorgThreshold(r: IncomeRates, di: number, partner: boolean) {
  const low = partner ? r.zorg.low * 2 : r.zorg.low, lowAmt = partner ? r.zorg.lowAmt * 2 : r.zorg.lowAmt;
  if (di <= low) return lowAmt;
  if (di <= r.zorg.high) return di * 0.0165;
  return r.zorg.highAmt + 0.0575 * (di - r.zorg.high);
}

// Parts of one person's return that do not depend on the partner.
function base(y: number, p: Person) {
  const r = INCOME[y];
  const profit = n0(p.profit);
  // Zelfstandigenaftrek is capped at the profit unless the starters deduction applies.
  const ondAftrek = !p.hours ? 0 : p.starter ? r.za + r.starter : Math.min(r.za, Math.max(0, profit));
  const afterOnd = profit - ondAftrek;
  const mkb = afterOnd * r.mkb; // also reduces a loss
  const taxableProfit = afterOnd - mkb;
  const share = Math.min(100, Math.max(0, num(p.share) ?? 100)) / 100;
  const ewfAmt = fl(ewf(r, n0(p.woz)) * share);
  const interest = n0(p.interest);
  const hillen = ewfAmt > interest ? fl((ewfAmt - interest) * r.hillen) : 0;
  const homeSaldo = n0(p.woz) > 0 ? ewfAmt - interest - hillen : -interest;
  const wageEtc = n0(p.wage) + n0(p.benefits) + n0(p.other);
  const box1Before = wageEtc + taxableProfit + homeSaldo - n0(p.annuity); // before personal deductions
  const arbeidsinkomen = n0(p.wage) + n0(p.other) + Math.max(0, taxableProfit);
  return { r, profit, ondAftrek, mkb, taxableProfit, ewfAmt, interest, hillen, homeSaldo, wageEtc, box1Before, arbeidsinkomen, box2: n0(p.box2) };
}

export type PersonCalc = ReturnType<typeof personCalc>;
function personCalc(y: number, p: Person, b: ReturnType<typeof base>, ctx: { di: number; partner: boolean; box3Tax: number; box3Income: number; iack: boolean }) {
  const r = b.r;
  // Personal deductions: gifts (1% of threshold income, min €60, max 10%), medical costs above a threshold, alimony.
  const gThr = Math.max(60, ctx.di * 0.01);
  const gifts = Math.min(Math.max(0, n0(p.gifts) - gThr), ctx.di * 0.1);
  const med = n0(p.medical);
  const medThr = med > 0 ? zorgThreshold(r, ctx.di, ctx.partner) : 0;
  const medUp = med > 0 && ctx.di <= r.zorg.up ? Math.max(0, med - medThr) * 0.4 : 0;
  const medical = Math.max(0, med - medThr) + (med > medThr ? medUp : 0);
  const alimony = n0(p.alimony);
  const personal = fl(gifts + medical + alimony);
  const box1 = fl(Math.max(0, b.box1Before - personal));
  const tax1 = fl(bracketTax(box1, r.box1));
  // Tariefsaanpassing: deductions in the top bracket only give the limited rate.
  const top = r.box1[r.box1.length - 2][0], topRate = r.box1[r.box1.length - 1][1];
  const limited = Math.max(0, -b.homeSaldo) + personal + b.ondAftrek + Math.max(0, b.mkb);
  const incomeBeforeLimited = box1 + limited;
  const tariefsaanpassing = fl(Math.min(limited, Math.max(0, incomeBeforeLimited - top)) * (topRate - r.limit));
  const tax2 = fl(bracketTax(Math.max(0, b.box2), r.box2));
  const grossTax = tax1 + tariefsaanpassing + tax2 + ctx.box3Tax;
  // Credits
  const ahkBase = r.ahk.onAll ? box1 + Math.max(0, b.box2) + ctx.box3Income : box1;
  const ahkAmt = fl(ahk(r, ahkBase));
  const akAmt = fl(arbeidskorting(r.ak, b.arbeidsinkomen));
  const iackAmt = ctx.iack && b.arbeidsinkomen > r.iack.min ? fl(Math.min(r.iack.max, (b.arbeidsinkomen - r.iack.min) * r.iack.rate)) : 0;
  const creditsRaw = ahkAmt + akAmt + iackAmt;
  const credits = Math.min(creditsRaw, grossTax);
  const due = grossTax - credits;               // income tax and national insurance after credits
  const withheld = n0(p.wageTax) + n0(p.divTax);
  const prepaid = n0(p.prepaid);
  const settle = due - withheld - prepaid;      // > 0 pay, < 0 receive
  const assessed = num(p.assessed);
  return { ...b, gThr, gifts: fl(gifts), medThr: fl(medThr), medical: fl(medical), alimony, personal, box1, tax1, tariefsaanpassing, tax2, box3Tax: ctx.box3Tax, grossTax, ahkAmt, akAmt, iackAmt, creditsRaw, credits, due, withheld, prepaid, settle, assessed };
}

const filledPerson = (p: Person) => ["wage", "benefits", "other", "profit", "woz", "interest", "box2", "wageTax"].some((k) => num(p[k as keyof Person] as string) !== null);
export const TOL = 10;

// Household calculation for one year. Box 3 uses the lowest correct box 3 tax from the box 3 screen,
// split equally between partners (you may split it differently in your own return).
export function incomeCalc(y: number, inc: IncomeYear, b3: YearRecord) {
  const partner = b3.partner;
  const c3 = box3Calc(y, b3);
  const box3TaxTotal = c3.known ? (c3.correct ?? 0) : 0;
  const box3IncomeTotal = c3.known ? fl(c3.ben) : 0;
  const k = partner ? 2 : 1;
  const bMe = base(y, inc.me), bPa = partner ? base(y, inc.partner) : null;
  const diMe = bMe.box1Before + Math.max(0, bMe.box2) + box3IncomeTotal / k;
  const diPa = bPa ? bPa.box1Before + Math.max(0, bPa.box2) + box3IncomeTotal / k : 0;
  const di = Math.max(0, diMe + diPa);
  // Child credit goes to the partner with the lower labour income.
  const iackMe = inc.me.child && (!bPa || bMe.arbeidsinkomen <= bPa.arbeidsinkomen);
  const iackPa = Boolean(bPa) && inc.partner.child && !iackMe;
  const me = personCalc(y, inc.me, bMe, { di, partner, box3Tax: fl(box3TaxTotal / k), box3Income: box3IncomeTotal / k, iack: iackMe });
  const pa = bPa ? personCalc(y, inc.partner, bPa, { di, partner, box3Tax: fl(box3TaxTotal / k), box3Income: box3IncomeTotal / k, iack: iackPa }) : null;
  const people = pa ? [me, pa] : [me];
  const known = filledPerson(inc.me) || (partner && filledPerson(inc.partner));
  const due = people.reduce((s, p) => s + p.due, 0);
  const settle = people.reduce((s, p) => s + p.settle, 0);
  const assessedList = people.map((p) => p.assessed);
  const assessed = assessedList.every((a) => a !== null) ? assessedList.reduce((s, a) => s + (a as number), 0) : null;
  const diff = known && assessed !== null ? assessed - due : 0;
  const out: "none" | "nocompare" | "over" | "under" | "ok" = !known ? "none" : assessed === null ? "nocompare" : diff > TOL ? "over" : diff < -TOL ? "under" : "ok";
  return { partner, me, pa, people, known, due, settle, assessed, diff, out, refund: out === "over" ? diff : 0, owed: out === "under" ? -diff : 0, box3TaxTotal };
}
export type IncomeCalc = ReturnType<typeof incomeCalc>;

// Example household used by "Show me an example" (made-up figures).
const ex = (o: Partial<Person>): Person => ({ ...blankPerson(), ...o });
export const EXAMPLE_INCOME: Record<string, IncomeYear> = {
  2021: { me: ex({ wage: "52000", wageTax: "13500", woz: "310000", interest: "6200", gifts: "300", assessed: "13313" }), partner: blankPerson() },
  2022: { me: ex({ wage: "54000", wageTax: "14000", woz: "340000", interest: "6000", gifts: "300", assessed: "14610" }), partner: blankPerson() },
  2023: { me: ex({ wage: "57000", wageTax: "14900", woz: "360000", interest: "5800", gifts: "400", assessed: "14862" }), partner: blankPerson() },
  2024: { me: ex({ wage: "60000", wageTax: "15900", woz: "375000", interest: "5600", gifts: "400", assessed: "15600" }), partner: blankPerson() },
  2025: { me: ex({ wage: "62000", wageTax: "17600", woz: "390000", interest: "5400", gifts: "500", profit: "8000", hours: false }), partner: blankPerson() },
  2026: { me: ex({ wage: "64000", wageTax: "17100", woz: "405000", interest: "5200" }), partner: blankPerson() },
};
