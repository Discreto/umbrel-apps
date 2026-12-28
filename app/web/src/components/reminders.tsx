/** Payment reminders: a banner on every screen for subscriptions due within their reminder window, or that you wanted to cancel by now.
 *  Dismissed for today on this device. */
import { BellRing, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Notice } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { money } from "@/lib/format";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";

interface Reminder { id: number | null; name: string; nextDate: string; daysUntil: number; amountCents: number }
interface ToCancel { id: number | null; name: string; cancelBy: string }
const KEY = "finances-reminders-dismissed";
const when = (d: number) => (d === 0 ? t("today") : d === 1 ? t("tomorrow") : t("in {n} days", { n: d }));

export function PaymentReminders() {
  const { settings } = useData();
  const { go, view } = useNav();
  const [list, setList] = useState<Reminder[]>([]);
  const [cancel, setCancel] = useState<ToCancel[]>([]);
  const today = new Date().toISOString().slice(0, 10);
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(KEY) === today; } catch { return false; } });
  useEffect(() => { api<{ reminders: Reminder[]; toCancel: ToCancel[] }>("/subscriptions/reminders").then((r) => { setList(r.reminders); setCancel(r.toCancel); }, () => { setList([]); setCancel([]); }); }, [settings.transaction_count, view]);
  if (dismissed || (!list.length && !cancel.length)) return null;
  const text = list.slice(0, 3).map((r) => `${r.name} ${when(r.daysUntil)} (${money(r.amountCents)})`).join(", ") + (list.length > 3 ? ` ${plural(list.length - 3, "and {n} more", "and {n} more")}` : "");
  return <Notice tone="warn" className="mb-6" title={<span className="flex items-center gap-2"><BellRing className="size-4" />{list.length ? t("Payment coming up") : t("Time to cancel?")}</span>}
    action={<div className="flex gap-1">
      {view !== "subscriptions" && <Button size="sm" variant="outline" onClick={() => go("subscriptions")}>View</Button>}
      <Button size="icon" variant="ghost" className="size-8" aria-label="Dismiss for today" onClick={() => { try { localStorage.setItem(KEY, today); } catch { /* private mode */ } setDismissed(true); }}><X /></Button>
    </div>}>
    {list.length > 0 && <div className="privacy-sensitive">{text}</div>}
    {cancel.length > 0 && <div>{t("You wanted to cancel: {x}", { x: cancel.map((c) => c.name).join(", ") })}</div>}
  </Notice>;
}
