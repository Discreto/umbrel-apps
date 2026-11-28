/** The made-up mortgage used by "Show me an example". Integer cents and basis points. */
export const EXAMPLE_PART = {
  name: "Annuity mortgage", type: "annuity" as const, principalCents: 32000000, rateBp: 365, startDate: "2022-03-01",
  termMonths: 360, extraMode: "term" as const, taxReliefBp: 3697, firstInterestCents: null, fixedUntil: "2032-03-01",
};
export const EXAMPLE_EVENTS: { date: string; type: "extra" | "rate" | "note"; valueCents: number; rateBp: number; note: string }[] = [
  { date: "2023-12-01", type: "extra", valueCents: 1000000, rateBp: 0, note: "Year-end bonus" },
  { date: "2025-06-02", type: "extra", valueCents: 1500000, rateBp: 0, note: "" },
  { date: "2026-03-02", type: "note", valueCents: 0, rateBp: 0, note: "Rate fixed until 2032" },
];
