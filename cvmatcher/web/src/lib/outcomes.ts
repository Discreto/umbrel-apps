/** How a job ended, when you archive it (the server keeps the key; server/src/routes/screening.ts OUTCOMES). */
export const OUTCOMES = [
  { key: "offer", label: "Got the job" },
  { key: "rejected", label: "Not successful" },
  { key: "withdrew", label: "I withdrew" },
  { key: "not_applied", label: "Didn't apply" },
  { key: "closed", label: "Position closed" },
] as const;
export type Outcome = (typeof OUTCOMES)[number]["key"];
export const outcomeLabel = (k: string) => OUTCOMES.find((o) => o.key === k)?.label ?? "Archived";
