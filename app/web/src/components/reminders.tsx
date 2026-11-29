/** Payment reminders: a banner on every screen for subscriptions due within their reminder window.
 *  Dismissed for today on this device. */
import { BellRing, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Notice } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { money } from "@/lib/format";
import { useNav } from "@/lib/router";

interface Reminder { id: number | null; name: string; nextDate: string; daysUntil: number; amountCents: number }
const KEY = "finances-reminders-dismissed";
const when = (d: number) => (d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`);

export function PaymentReminders() {
  const { settings } = useData();
  const { go, view } = useNav();
  const [list, setList] = useState<Reminder[]>([]);
  const today = new Date().toISOString().slice(0, 10);
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(KEY) === today; } catch { return false; } });
  useEffect(() => { api<{ reminders: Reminder[] }>("/subscriptions/reminders").then((r) => setList(r.reminders), () => setList([])); }, [settings.transaction_count, view]);
  if (dismissed || !list.length) return null;
  const text = list.slice(0, 3).map((r) => `${r.name} ${when(r.daysUntil)} (${money(r.amountCents)})`).join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
  return <Notice tone="warn" className="mb-6" title={<span className="flex items-center gap-2"><BellRing className="size-4" />Payment coming up</span>}
    action={<div className="flex gap-1">
      {view !== "subscriptions" && <Button size="sm" variant="outline" onClick={() => go("subscriptions")}>View</Button>}
      <Button size="icon" variant="ghost" className="size-8" aria-label="Dismiss for today" onClick={() => { try { localStorage.setItem(KEY, today); } catch { /* private mode */ } setDismissed(true); }}><X /></Button>
    </div>}>
    <span className="privacy-sensitive">{text}</span>
  </Notice>;
}
