/** Savings goals on the Overview: how far each one is, and what it takes per month to be there in time. */
import type { AccountInfo, GoalView } from "@finances/shared";
import { CircleCheck, Plus, Target } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Field, FormGrid, Section } from "@/components/finance";
import { ConfirmButton, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { centsToInput, dateLabel, euroInput, money, monthLong } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

function GoalRow({ g, onOpen }: { g: GoalView; onOpen: () => void }) {
  const share = Math.min(100, (Math.max(0, g.currentCents ?? 0) / g.targetCents) * 100);
  const behind = g.perMonthCents !== null && g.paceCents !== null && g.paceCents < g.perMonthCents;
  const status = g.done ? t("Reached") : g.currentCents === null ? t("This account has no balance yet. Add one in Settings.")
    : g.late ? t("The date has passed, {x} to go", { x: money(g.leftCents, true) })
    : g.perMonthCents !== null ? t("{x} a month to be there by {y}", { x: money(g.perMonthCents, true), y: dateLabel(g.targetDate) })
    : t("{x} to go", { x: money(g.leftCents, true) });
  const pace = g.done || g.paceCents === null ? "" : g.paceCents > 0 && g.expectedMonth
    ? t("Lately {x} a month: there around {y}", { x: money(g.paceCents, true), y: monthLong(g.expectedMonth) }) : g.paceCents <= 0 ? t("This account hasn't grown lately") : "";
  return <button type="button" onClick={onOpen} className="flex flex-col gap-1.5 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-accent/60">
    <span className="flex items-center justify-between gap-3 text-sm font-medium"><span className="flex min-w-0 items-center gap-1.5">{g.done && <CircleCheck className="size-4 shrink-0 text-positive" />}<span className="truncate" translate="no">{g.name}</span></span>
      <span className="privacy-sensitive shrink-0 tabular-nums">{money(g.currentCents ?? 0, true)} <span className="font-normal text-muted-foreground">{t("of {x}", { x: money(g.targetCents, true) })}</span></span></span>
    <span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-positive" style={{ width: `${share}%` }} /></span>
    <span className={cn("privacy-sensitive text-xs text-muted-foreground", (g.late || behind) && "text-amber-600 dark:text-amber-500")}>{status}</span>
    {pace && <span className="privacy-sensitive text-xs text-muted-foreground">{pace}</span>}
  </button>;
}

export function GoalsSection() {
  const [goals, setGoals] = useState<GoalView[] | null>(null);
  const [edit, setEdit] = useState<GoalView | "new" | null>(null);
  const load = useCallback(() => { api<{ goals: GoalView[] }>("/goals").then((r) => setGoals(r.goals), () => {}); }, []);
  useEffect(() => { load(); window.addEventListener("accounts-changed", load); return () => window.removeEventListener("accounts-changed", load); }, [load]);
  if (!goals) return null;
  return <Section title={<><Target className="size-4" />{t("Savings goals")}</>} description={goals.length ? undefined : t("Save for a holiday, a new kitchen or a buffer, and see what it takes per month.")}
    action={<Button size="sm" variant="outline" onClick={() => setEdit("new")}><Plus />{t("Add")}</Button>}>
    {goals.length > 0 && <div className="-mx-2 grid gap-x-4 md:grid-cols-2">{goals.map((g) => <GoalRow key={g.id} g={g} onOpen={() => setEdit(g)} />)}</div>}
    {edit && <GoalForm goal={edit === "new" ? null : edit} taken={goals.filter((g) => edit === "new" || g.id !== edit.id).map((g) => g.account)} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
  </Section>;
}

function GoalForm({ goal, taken, onClose, onSaved }: { goal: GoalView | null; /** accounts other goals already count */ taken: string[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [f, setF] = useState({ name: goal?.name ?? "", target: centsToInput(goal?.targetCents), date: goal?.targetDate ?? "", account: goal?.account ?? "", saved: goal && !goal.account ? centsToInput(goal.savedCents) : "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<AccountInfo[]>("/accounts").then(setAccounts, () => {}); }, []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }));
  const options = accounts.filter((a) => a.account === f.account || (!a.hidden && !taken.includes(a.account)));
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); toast(done); onSaved(); } catch (e) { toast(t((e as Error).message), true); setBusy(false); }
  };
  const save = () => {
    const targetCents = euroInput(f.target), savedCents = euroInput(f.saved);
    if (targetCents === null) return toast(t("How much do you want to save?"), true);
    if (f.saved.trim() && savedCents === null) return toast(t("Saved so far: enter an amount like 250 or 250,00"), true);
    void run(() => api(goal ? `/goals/${goal.id}` : "/goals", { method: goal ? "PUT" : "POST", json: { name: f.name, targetCents, targetDate: f.date, account: f.account, savedCents: savedCents ?? 0 } }), t("Goal saved"));
  };
  return <FormPanel title={goal ? t("Edit goal") : t("New savings goal")} onClose={onClose}
    footer={<>{goal && <span className="mr-auto"><ConfirmButton size="default" confirmText="Sure?" onConfirm={() => void run(() => api(`/goals/${goal.id}`, { method: "DELETE" }), t("Goal deleted"))}>{t("Delete")}</ConfirmButton></span>}
      <Button variant="ghost" onClick={onClose}>{t("Cancel")}</Button><Button disabled={busy || !f.name.trim()} onClick={save}>{t("Save")}</Button></>}>
    <FormGrid>
      <Field label={t("Name")}><Input type="text" maxLength={60} value={f.name} onChange={set("name")} placeholder={t("e.g. New kitchen")} /></Field>
      <Field label={t("Target (€)")}><Input type="text" inputMode="decimal" value={f.target} onChange={set("target")} placeholder="5000" /></Field>
      <Field label={t("Date (optional)")}><Input type="date" value={f.date} onChange={set("date")} /></Field>
      <Field label={t("What counts")} hint={f.account ? t("The whole balance of this account counts.") : undefined}><NativeSelect value={f.account} onChange={set("account")}>
        <NativeSelectOption value="">{t("An amount I enter")}</NativeSelectOption>
        {options.map((a) => <NativeSelectOption key={a.account} value={a.account} translate="no">{a.name || a.account}</NativeSelectOption>)}</NativeSelect></Field>
      {!f.account && <Field label={t("Saved so far (€)")}><Input type="text" inputMode="decimal" value={f.saved} onChange={set("saved")} placeholder="0" /></Field>}
    </FormGrid>
  </FormPanel>;
}
