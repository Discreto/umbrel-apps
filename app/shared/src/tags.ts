/** Tags: your own labels on transactions, next to the category ("Holiday 2027", "Baby"). A transaction can have several. */
import type { Cents } from "./money";
import type { TransactionView } from "./types";

export interface Tag { id: number; name: string; color: string }
export interface TagLink { transactionId: number; tagId: number }
export interface TagTotal extends Tag {
  count: number;
  /** what went out less what came back; transfers between your own accounts don't count */ spentCents: Cents;
  first: string | null; last: string | null;
}

export const TAG_COLORS = ["#1570ef", "#12b76a", "#f79009", "#875bf7", "#f23e94", "#06aed4", "#e5484d", "#0ca678"];

/** The tags of each transaction, by its id. */
export function tagsByTransaction(links: TagLink[]): Map<number, number[]> {
  const m = new Map<number, number[]>();
  for (const l of links) { const a = m.get(l.transactionId); if (a) a.push(l.tagId); else m.set(l.transactionId, [l.tagId]); }
  return m;
}

/** What each tag adds up to, the most expensive first. A payment with two tags counts in both, so don't add them up. */
export function tagTotals(tags: Tag[], links: TagLink[], views: TransactionView[]): TagTotal[] {
  const byId = new Map(tags.map((t): [number, TagTotal] => [t.id, { ...t, count: 0, spentCents: 0, first: null, last: null }]));
  const of = tagsByTransaction(links);
  for (const t of views) for (const id of of.get(t.id) ?? []) {
    const r = byId.get(id);
    if (!r) continue;
    r.count++;
    if (!t.transferId && t.categoryKind !== "transfer") r.spentCents -= t.amountCents;
    if (!r.first || t.date < r.first) r.first = t.date;
    if (!r.last || t.date > r.last) r.last = t.date;
  }
  return [...byId.values()].sort((a, b) => b.spentCents - a.spentCents || a.name.localeCompare(b.name));
}
