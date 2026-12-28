/** Budgets per category on the Month screen: what is left of each this month, and the form to set them. */
import type { CategoryBudget, MonthBudgets } from "@finances/shared";
import { PiggyBank, WandSparkles } from "lucide-react";
import { useState } from "react";
import { Badge, Section } from "@/components/finance";
import { FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { centsToInput, dateLabel, euroInput, money } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** Green while there is room, amber from 90%, red once it's over. The words beside it say the same. */
function Meter({ spent, budget }: { spent: number; budget: number }) {
  const share = budget > 0 ? spent / budget : spent > 0 ? 2 : 0;
  return <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
    <span className={cn("block h-full rounded-full", share > 1 ? "bg-negative" : share >= 0.9 ? "bg-amber-500" : "bg-positive")} style={{ width: `${Math.min(100, share * 100)}%` }} />
  </span>;
}
const leftLabel = (spent: number, budget: number) => (spent > budget ? t("{x} over", { x: money(spent - budget) }) : t("{x} left", { x: money(budget - spent) }));

export function BudgetSection({ data, through, onOpen, onSaved }: { data: MonthBudgets; /** this month: the last day in your bank files */ through: string | null; onOpen: (categoryId: number) => void; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const set = data.items.filter((i) => i.budgetCents !== null);
  return <Section title={<><PiggyBank className="size-4" />{t("Budgets")}</>}
    description={!set.length ? t("Choose what you want to spend per month on groceries, eating out and so on, and see here what is left.") : through ? t("Counted up to {x}, the last day in your bank files", { x: dateLabel(through) }) : undefined}
    action={<Button size="sm" variant="outline" onClick={() => setEdit(true)}>{set.length ? t("Edit budgets") : t("Set budgets")}</Button>}>
    {set.length > 0 && <div className="flex flex-col gap-4">
      <div className="privacy-sensitive flex flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"><span><b className="text-xl font-semibold tabular-nums">{money(data.spentCents)}</b> <span className="text-muted-foreground">{t("of {x}", { x: money(data.budgetCents) })}</span></span>
          <span className={cn("font-medium tabular-nums", data.spentCents > data.budgetCents && "text-negative")}>{leftLabel(data.spentCents, data.budgetCents)}</span></div>
        <Meter spent={data.spentCents} budget={data.budgetCents} />
        {data.otherCents > 0 && <div className="text-xs text-muted-foreground">{t("Another {x} went to categories without a budget.", { x: money(data.otherCents) })}</div>}
      </div>
      <div className="-mx-2 grid gap-x-4 md:grid-cols-2">{set.map((i) => <button key={i.id} type="button" onClick={() => onOpen(i.id)} className="budget-row flex items-center gap-3 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-accent/60">
        <Badge color={i.color} icon={i.icon} size={32} />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex items-baseline justify-between gap-3 text-sm font-medium"><span className="truncate">{t(i.name)}</span><span className={cn("privacy-sensitive shrink-0 tabular-nums", i.spentCents > i.budgetCents! && "text-negative")}>{leftLabel(i.spentCents, i.budgetCents!)}</span></span>
          <Meter spent={i.spentCents} budget={i.budgetCents!} />
          <span className="privacy-sensitive text-xs text-muted-foreground tabular-nums">{t("{x} of {y}", { x: money(i.spentCents), y: money(i.budgetCents!) })}</span>
        </span>
      </button>)}</div>
    </div>}
    {edit && <BudgetForm items={data.items} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); onSaved(); }} />}
  </Section>;
}

/** What you usually spend, rounded up to the next 5 euros. */
const suggestion = (i: CategoryBudget) => (i.usualCents ? Math.ceil(i.usualCents / 500) * 500 : null);

function BudgetForm({ items, onClose, onSaved }: { items: CategoryBudget[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  // a fixed order while you type: what you spend most on first
  const [rows] = useState(() => [...items].sort((a, b) => (b.usualCents ?? 0) - (a.usualCents ?? 0) || a.name.localeCompare(b.name)));
  const [text, setText] = useState<Record<number, string>>(() => Object.fromEntries(items.map((i) => [i.id, centsToInput(i.budgetCents)])));
  const [busy, setBusy] = useState(false);
  const canFill = rows.some((i) => !text[i.id].trim() && suggestion(i));
  const save = async () => {
    const budgets: Record<string, number | null> = {};
    for (const i of rows) {
      const cents = euroInput(text[i.id]);
      if (text[i.id].trim() && (cents === null || cents < 0)) return toast(t("{x}: enter an amount like 250 or 250,00", { x: t(i.name) }), true);
      budgets[i.id] = cents;
    }
    setBusy(true);
    try { await api("/budgets", { method: "PUT", json: { budgets } }); toast(t("Budgets saved")); onSaved(); } catch (e) { toast(t((e as Error).message), true); setBusy(false); }
  };
  return <FormPanel title={t("Budgets per month")} description={t("Leave a category empty for no budget. Sub-categories count in their main category.")} onClose={onClose}
    footer={<>{canFill && <Button variant="ghost" className="mr-auto" onClick={() => setText((v) => ({ ...v, ...Object.fromEntries(rows.filter((i) => !v[i.id].trim() && suggestion(i)).map((i) => [i.id, centsToInput(suggestion(i))])) }))}><WandSparkles />{t("Fill in the usual")}</Button>}
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy} onClick={() => void save()}>{t("Save")}</Button></>}>
    <div className="flex flex-col divide-y">{rows.map((i) => <label key={i.id} className="flex items-center gap-3 py-2">
      <Badge color={i.color} icon={i.icon} size={32} />
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{t(i.name)}</span>
        {!!i.usualCents && <span className="privacy-sensitive block text-xs text-muted-foreground tabular-nums">{t("usually {x}", { x: money(i.usualCents, true) })}</span>}</span>
      <Input type="text" inputMode="decimal" className="w-28 shrink-0 text-right tabular-nums" placeholder="€" value={text[i.id]} onChange={(e) => setText((v) => ({ ...v, [i.id]: e.target.value }))} />
    </label>)}</div>
  </FormPanel>;
}
