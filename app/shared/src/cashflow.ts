/** Cash flow: where the income of a period came from and where it went. Cents throughout. */
import { buildSummary, isIncome } from "./analytics";
import type { Cents } from "./money";
import type { Category, TransactionView } from "./types";

export interface FlowNode { /** "other": the rest together; "savings": the difference */ kind: "payer" | "category" | "other" | "savings"; id: number | null; name: string; color: string; amountCents: Cents }
/** Both sides add up to totalCents: with money left over it goes to the right, with more spent than came in it's added on the left. */
export interface CashFlow { incomeCents: Cents; spendCents: Cents; totalCents: Cents; from: FlowNode[]; to: FlowNode[] }

const GREEN = "#12b76a", GREY = "#98a2b3", AMBER = "#f79009";

/** The biggest ones, and the rest as one when there are at least two more. */
function top(nodes: FlowNode[], max: number): FlowNode[] {
  const sorted = [...nodes].sort((a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name));
  if (sorted.length <= max + 1) return sorted;
  return [...sorted.slice(0, max), { kind: "other", id: null, name: "", color: GREY, amountCents: sorted.slice(max).reduce((a, n) => a + n.amountCents, 0) }];
}

export function cashFlow(views: TransactionView[], categories: Category[], start: string, end: string): CashFlow {
  const s = buildSummary(views, categories, start, end), payers = new Map<string, FlowNode>();
  for (const t of views) {
    if (t.date < start || t.date > end || !isIncome(t)) continue;
    const name = t.merchant || t.counterparty || t.description, key = name.toLowerCase();
    const p = payers.get(key) ?? { kind: "payer", id: null, name, color: GREEN, amountCents: 0 };
    p.amountCents += t.amountCents; payers.set(key, p);
  }
  const from = top([...payers.values()], 4), to = top(s.byCategory.map((c): FlowNode => ({ kind: "category", id: c.id, name: c.name, color: c.color, amountCents: c.amountCents })), 8);
  const saving = (amountCents: Cents, color: string): FlowNode => ({ kind: "savings", id: null, name: "", color, amountCents });
  if (s.netCents > 0) to.unshift(saving(s.netCents, GREEN));
  if (s.netCents < 0) from.push(saving(-s.netCents, AMBER));
  return { incomeCents: s.incomeCents, spendCents: s.spendCents, totalCents: Math.max(s.incomeCents, s.spendCents), from, to };
}
