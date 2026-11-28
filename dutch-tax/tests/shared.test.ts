/** Tax engine checks. Expected values are worked out by hand from the Belastingdienst tables
 *  (see shared/src/tax.ts and shared/src/income.ts for the source page of every figure). */
import { describe, expect, it } from "vitest";
import { blankIncomeYear, blankPerson, blankRecord, calc, incomeCalc, type Person } from "@tax/shared";

const person = (o: Partial<Person>) => ({ ...blankPerson(), ...o });
const single = (y: number, o: Partial<Person>, box3 = blankRecord()) => { const inc = blankIncomeYear(); inc.me = person(o); return incomeCalc(y, inc, box3); };

describe("box 3", () => {
  it("matches the Belastingdienst worked example for 2023 (€150,000 savings)", () => {
    const c = calc(2023, { ...blankRecord(), bank: "150000" });
    expect(c.benNew).toBe(855);
    expect(c.taxF).toBe(273);
  });
  it("uses the lower of the old and new method for 2022", () => {
    const c = calc(2022, { ...blankRecord(), bank: "40000", other: "60000" });
    expect(c.ben).toBe(Math.min(c.benNew, c.benOld!));
  });
  it("taxes the actual return without allowance and reports the refund", () => {
    const c = calc(2025, { ...blankRecord(), bank: "42000", other: "65000", act: "900" });
    expect(c.taxA).toBe(324);
    expect(c.out).toBe("over");
    expect(c.refund).toBe(c.taxF - 324);
  });
  it("flags paying too little when the assessment is below the tax on the figures", () => {
    const c = calc(2023, { ...blankRecord(), bank: "41000", other: "58000", paid: "200" });
    expect(c.out).toBe("under");
  });
});

describe("whole return", () => {
  it("employee 2024, €50,000: brackets and both credits", () => {
    const c = single(2024, { wage: "50000", wageTax: "11900" });
    expect(c.me.tax1).toBe(18485);
    expect(c.me.ahkAmt).toBe(1692);
    expect(c.me.akAmt).toBe(4878);
    expect(c.me.due).toBe(11915);
  });
  it("three brackets in 2026", () => {
    const c = single(2026, { wage: "60000" });
    expect(c.me.tax1).toBe(Math.floor(38883 * 0.3575 + (60000 - 38883) * 0.3756));
    expect(c.me.ahkAmt).toBe(Math.floor(3115 - (60000 - 29736) * 0.06398));
  });
  it("own home 2025 with the deduction limit in the top bracket", () => {
    const c = single(2025, { wage: "90000", woz: "400000", interest: "9000" });
    expect(c.me.ewfAmt).toBe(1400);
    expect(c.me.homeSaldo).toBe(-7600);
    expect(c.me.tariefsaanpassing).toBe(Math.floor(Math.min(7600, 90000 - 76817) * (0.495 - 0.3748)));
  });
  it("Hillen deduction 2024 when the mortgage is (almost) paid off", () => {
    const c = single(2024, { wage: "40000", woz: "300000", interest: "200" });
    expect(c.me.hillen).toBe(680);
    expect(c.me.homeSaldo).toBe(170);
  });
  it("self-employed 2025: deduction and SME profit exemption", () => {
    const c = single(2025, { profit: "60000" });
    expect(c.me.ondAftrek).toBe(2470);
    expect(Math.round(c.me.mkb)).toBe(Math.round((60000 - 2470) * 0.127));
  });
  it("box 2 in 2025 uses 31% above €67,804", () => {
    expect(single(2025, { box2: "100000" }).me.tax2).toBe(Math.floor(67804 * 0.245 + (100000 - 67804) * 0.31));
  });
  it("gifts above 1% of threshold income", () => {
    expect(single(2023, { wage: "50000", gifts: "1000" }).me.gifts).toBe(500);
  });
  it("child credit goes to the partner with the lower labour income", () => {
    const inc = blankIncomeYear();
    inc.me = person({ wage: "60000", child: true });
    inc.partner = person({ wage: "30000", child: true });
    const c = incomeCalc(2024, inc, { ...blankRecord(), partner: true });
    expect(c.me.iackAmt).toBe(0);
    expect(c.pa!.iackAmt).toBe(Math.floor(Math.min(2950, (30000 - 6073) * 0.1145)));
  });
  it("box 3 flows into the whole return and the outcome compares with the assessment", () => {
    const c = single(2025, { wage: "50000", assessed: "12300" }, { ...blankRecord(), bank: "150000" });
    expect(c.me.box3Tax).toBe(455);
    expect(c.out).toBe("over");
    expect(c.refund).toBe(12300 - c.due);
  });
});
