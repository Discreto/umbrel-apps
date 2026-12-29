import type { AccountInfo, Rule } from "@finances/shared";
import { Textarea } from "@/components/ui/textarea";
import { ChevronDown, Download, HardDrive, ListFilter, Plus, RefreshCw, SlidersHorizontal, Tags, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge as UiBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge, ConfirmButton, Field, FormGrid, Icon, Section } from "@/components/finance";
import { SettingsPage } from "@/components/kit/settings";
import { RemoveExampleButton, ShowExampleButton } from "@/components/example";
import { ActivitySettings, SecuritySettings } from "@/components/security-settings";
import { PocketIdSettings } from "@/components/sso";
import { PublicAddressSettings } from "@/components/public-address";
import { PeopleSettings } from "@/components/people";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import { CATEGORY_ICONS } from "@/lib/assets";
import { useData, type CategoryWithCount } from "@/lib/data";
import { bpInput, bpToInput, centsToInput, dateLabel, euroInput, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ApiSettings } from "@/components/apis";
import { CalendarAddress, PhoneNotifications } from "@/components/subscriptions/connect";

type RuleRow = Rule & { category?: string; color?: string; icon?: string };
const EXPORTS = ["transactions", "categories", "rules", "accounts", "valuations", "holdings", "goals", "tags", "trips", "mortgage_parts", "mortgage_events", "subscriptions"];
const tableBox = "overflow-x-auto rounded-lg border";
const head = "bg-container-inset";

export default function Settings() {
  const { settings, countries, sortedCategories, reload } = useData();
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [general, setGeneral] = useState({ home: settings.home_country, pv: centsToInput(settings.property_value_cents ? Number(settings.property_value_cents) : null), household: settings.household_name || "Us", extraLimit: bpToInput(Number(settings.mortgage_extra_limit_bp ?? 1000)),
    ownNames: (() => { try { return (JSON.parse(settings.own_names || "[]") as string[]).join("\n"); } catch { return ""; } })() });
  const [newRule, setNewRule] = useState({ pattern: "", categoryId: "" });
  const [picker, setPicker] = useState<number | null>(null);
  const loadRules = () => api<RuleRow[]>("/rules").then(setRules);
  const loadAccounts = () => api<AccountInfo[]>("/accounts").then(setAccounts);
  useEffect(() => { loadRules(); loadAccounts(); }, []);
  const cats = sortedCategories();
  const own = rules.filter((r) => !r.builtin), builtin = rules.filter((r) => r.builtin);

  const saveCategory = async (c: CategoryWithCount, change: Partial<CategoryWithCount>) => {
    try { await api(`/categories/${c.id}`, { method: "PUT", json: { ...c, ...change } }); await reload(); toast("Category saved"); }
    catch (e) { toast((e as Error).message, true); }
  };
  const saveAccount = async (a: AccountInfo, change: Partial<AccountInfo>) => {
    const v = { ...a, ...change };
    try { await api("/accounts", { method: "PUT", json: { account: v.account, name: v.name, kind: v.kind, manualBalanceCents: v.manualBalanceCents, hidden: v.hidden } }); toast("Account saved"); loadAccounts(); window.dispatchEvent(new Event("accounts-changed")); }
    catch (e) { toast((e as Error).message, true); }
  };
  const ruleChip = (r: RuleRow) => <UiBadge variant="outline"><span className="inline-flex" style={{ color: r.color }}><Icon name={r.icon || "tag"} size={12} /></span>{r.category}</UiBadge>;

  return (
      <SettingsPage
        app={<>
        <Section title={<><SlidersHorizontal className="size-4" />General</>} contentClassName="flex flex-col gap-4">
          <FormGrid>
            <Field label="Home country"><NativeSelect value={general.home} onChange={(e) => setGeneral({ ...general, home: e.target.value })}>
              {countries.map((c) => <NativeSelectOption key={c.code} value={c.code}>{c.name}</NativeSelectOption>)}</NativeSelect></Field>
            <Field label="Home value (€)" hint="For net worth and loan-to-value"><Input type="text" inputMode="decimal" value={general.pv} placeholder="e.g. 450.000" onChange={(e) => setGeneral({ ...general, pv: e.target.value })} /></Field>
            <Field label="Penalty-free extra repayments (%)" hint="Per year, as a % of what you borrowed. Usually 10% in the Netherlands; 0 for no limit">
              <Input type="text" inputMode="decimal" value={general.extraLimit} placeholder="10" onChange={(e) => setGeneral({ ...general, extraLimit: e.target.value })} /></Field>
            <Field label="Your names and accounts as banks write them" className="sm:col-span-2" hint="One per line, up to 200 (a name with a comma, like Ferreira, A M, is fine). Money to or from these names counts as a transfer between your own accounts, not spending or income.">
              <Textarea rows={Math.min(10, Math.max(3, general.ownNames.split("\n").length + 1))} value={general.ownNames} placeholder={"A M Ferreira\nAlexandre Ferreira\nJoint savings"} onChange={(e) => setGeneral({ ...general, ownNames: e.target.value })} /></Field>
            <Field label="Household name" hint="Shown on shared subscriptions"><Input type="text" value={general.household} onChange={(e) => setGeneral({ ...general, household: e.target.value })} /></Field>
          </FormGrid>
          <div><Button onClick={async () => {
            try { await api("/settings", { method: "PUT", json: { home_country: general.home, property_value_cents: euroInput(general.pv), household_name: general.household || "Us", mortgage_extra_limit_bp: bpInput(general.extraLimit) ?? 0,
              own_names: [...new Set(general.ownNames.split(general.ownNames.includes("\n") ? "\n" : ",").map((n) => n.trim()).filter(Boolean))] } }); await reload(); toast("Settings saved"); }
            catch (e) { toast((e as Error).message, true); }
          }}>Save</Button></div>
        </Section>

        <Section title={<><Wallet className="size-4" />Your accounts</>} action={<Button size="sm" variant="outline" onClick={async () => {
          let name = "Savings", n = 1;
          while (accounts.some((a) => a.account === name)) name = `Savings ${++n}`;
          await api("/accounts", { method: "PUT", json: { account: name, name, kind: "savings", manualBalanceCents: 0 } }); loadAccounts();
        }}><Plus />Add account</Button>}
          description="Balances come from the bank files when they include one (CAMT.053 always does). Type a balance for accounts you don't upload, such as savings or investments. Money moving between your accounts (same amount out of one and into another within 3 days) counts as a transfer, not as income or expenses.">
          <div className={tableBox}><Table className="accounts-table">
            <TableHeader className={head}><TableRow><TableHead>Account</TableHead><TableHead>Name</TableHead><TableHead>Type</TableHead><TableHead className="text-right">Balance</TableHead><TableHead>Your balance (€)</TableHead><TableHead>In net worth</TableHead><TableHead className="text-right">Transfers</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{accounts.length ? accounts.map((a) => <TableRow key={a.account}>
              <TableCell><div className="font-medium">{a.account || "—"}</div><div className="text-xs text-muted-foreground">{a.hasTransactions ? `${a.count} transactions · ${dateLabel(a.first)} – ${dateLabel(a.last)}` : "added by you"}</div></TableCell>
              <TableCell><Input type="text" className="h-8 min-w-36" defaultValue={a.name} placeholder="e.g. Joint account" onBlur={(e) => e.target.value !== a.name && saveAccount(a, { name: e.target.value })} /></TableCell>
              <TableCell><NativeSelect size="sm" className="min-w-36" value={a.kind} onChange={(e) => saveAccount(a, { kind: e.target.value as AccountInfo["kind"] })}>
                {[["bank", "Bank"], ["savings", "Savings"], ["investment", "Investments"], ["other", "Other"]].map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}</NativeSelect></TableCell>
              <TableCell className="privacy-sensitive text-right tabular-nums">{a.balanceCents !== null ? money(a.balanceCents) : <span className="text-muted-foreground">unknown</span>}<div className="text-xs text-muted-foreground">{a.balanceSource ? `${a.balanceSource}${a.balanceDate ? ", " + dateLabel(a.balanceDate) : ""}` : ""}</div></TableCell>
              <TableCell><Input type="text" inputMode="decimal" className="h-8 w-32" disabled={a.balanceSource === "your holdings"} key={a.balanceSource === "your holdings" ? a.manualBalanceCents : ""} defaultValue={centsToInput(a.manualBalanceCents)} placeholder={a.hasTransactions ? "from bank file" : "balance"}
                onBlur={(e) => { const v = euroInput(e.target.value); if (v !== a.manualBalanceCents) saveAccount(a, { manualBalanceCents: v }); }} /></TableCell>
              <TableCell><Checkbox checked={!a.hidden} aria-label="Count in net worth" onCheckedChange={(v) => saveAccount(a, { hidden: v !== true })} /></TableCell>
              <TableCell className="text-right tabular-nums">{a.transfers || ""}</TableCell>
              <TableCell className="text-right">{!a.hasTransactions && a.balanceSource !== "your holdings" && <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={async () => { await api(`/accounts/${encodeURIComponent(a.account)}`, { method: "DELETE" }); loadAccounts(); }}>Delete</Button>}</TableCell></TableRow>)
              : <TableRow><TableCell colSpan={8} className="h-16 text-center text-muted-foreground">Upload a bank file or add an account.</TableCell></TableRow>}</TableBody>
          </Table></div>
        </Section>

        <Section title={<><Tags className="size-4" />Categories</>} action={<Button size="sm" variant="outline" onClick={async () => {
          let name = "New category", n = 1;
          while (cats.some((c) => c.name === name)) name = `New category ${++n}`;
          await api("/categories", { method: "POST", json: { name, color: "#7c8ba1" } }); await reload();
        }}><Plus />New category</Button>}
          description="“Inside” makes a sub-category, like Energy inside Utilities. “Fixed” costs are left out of holiday totals. “Transfer” categories don't count as spending or income.">
          <div className={tableBox}><Table className="cats">
            <TableHeader className={head}><TableRow><TableHead className="w-14">Icon</TableHead><TableHead>Name</TableHead><TableHead>Inside</TableHead><TableHead>Type</TableHead><TableHead>Fixed</TableHead><TableHead className="text-right">Used</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{cats.map((c) => [
              <TableRow key={c.id}>
                <TableCell className={c.parentId ? "pl-6" : ""}><button className="icon-btn rounded-md p-0.5 ring-ring/50 hover:ring-2" title="Change icon" onClick={() => setPicker(picker === c.id ? null : c.id)}><Badge color={c.color} icon={c.icon} size={30} /></button></TableCell>
                <TableCell><div className="flex items-center gap-2">
                  <input type="color" aria-label="Colour" defaultValue={c.color} className="size-7 shrink-0 cursor-pointer rounded-md border-0 bg-transparent p-0" onBlur={(e) => e.target.value !== c.color && saveCategory(c, { color: e.target.value })} />
                  <Input type="text" className="h-8 min-w-36" defaultValue={c.name} onBlur={(e) => e.target.value !== c.name && saveCategory(c, { name: e.target.value })} /></div></TableCell>
                <TableCell><NativeSelect size="sm" className="min-w-40" value={c.parentId ?? ""} onChange={(e) => saveCategory(c, { parentId: e.target.value ? Number(e.target.value) : null })}>
                  <NativeSelectOption value="">—</NativeSelectOption>{cats.filter((p) => !p.parentId && p.id !== c.id).map((p) => <NativeSelectOption key={p.id} value={p.id}>{p.name}</NativeSelectOption>)}</NativeSelect></TableCell>
                <TableCell><NativeSelect size="sm" className="min-w-32" value={c.kind} onChange={(e) => saveCategory(c, { kind: e.target.value as CategoryWithCount["kind"] })}>{["expense", "income", "transfer"].map((k) => <NativeSelectOption key={k}>{k}</NativeSelectOption>)}</NativeSelect></TableCell>
                <TableCell><Checkbox checked={c.fixed} aria-label="Fixed cost" onCheckedChange={(v) => saveCategory(c, { fixed: v === true })} /></TableCell>
                <TableCell className="text-right tabular-nums">{c.count}</TableCell>
                <TableCell className="text-right"><ConfirmButton confirmText="Sure?" onConfirm={async () => { await api(`/categories/${c.id}`, { method: "DELETE" }); await reload(); }}>Delete</ConfirmButton></TableCell></TableRow>,
              picker === c.id && <TableRow key={`p${c.id}`} className="hover:bg-transparent"><TableCell colSpan={7}><div className="icon-grid grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1 whitespace-normal">{CATEGORY_ICONS.map((n) =>
                <Button key={n} variant={n === c.icon ? "secondary" : "ghost"} size="icon" title={n} className={cn(n === c.icon && "ring-2 ring-ring")} onClick={async () => { await saveCategory(c, { icon: n }); setPicker(null); }}><Icon name={n} size={20} /></Button>)}</div></TableCell></TableRow>,
            ])}</TableBody>
          </Table></div>
        </Section>

        <Section title={<><ListFilter className="size-4" />Your rules</>} contentClassName="flex flex-col gap-4"
          action={<Button size="sm" variant="outline" onClick={async () => { const r = await api<{ changed: number }>("/rules/apply", { method: "POST" }); toast(`${r.changed} transactions updated`); }}><RefreshCw />Re-apply all rules</Button>}
          description="Rules put transactions in a category when the name or description contains the text. They run on every import, your rules win over the built-in ones, and categories you picked by hand are never overwritten.">
          <FormGrid>
            <Field label="When the text contains"><Input type="text" value={newRule.pattern} placeholder="e.g. Albert Heijn" onChange={(e) => setNewRule({ ...newRule, pattern: e.target.value })} /></Field>
            <Field label="Category"><NativeSelect value={newRule.categoryId} onChange={(e) => setNewRule({ ...newRule, categoryId: e.target.value })}>
              <NativeSelectOption value="">Choose…</NativeSelectOption>{cats.map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.parentId ? "   › " : ""}{c.name}</NativeSelectOption>)}</NativeSelect></Field>
            <Button variant="secondary" onClick={async () => {
              if (!newRule.pattern.trim() || !newRule.categoryId) return toast("Type the text and pick a category", true);
              const r = await api<{ changed: number }>("/rules", { method: "POST", json: { pattern: newRule.pattern, categoryId: Number(newRule.categoryId) } });
              toast(`Rule added · ${r.changed} transactions updated`); setNewRule({ pattern: "", categoryId: "" }); loadRules();
            }}><Plus />Add rule</Button>
          </FormGrid>
          {own.length ? <div className={tableBox}><Table><TableBody>{own.map((r) => <TableRow key={r.id}>
            <TableCell className="font-medium">{r.pattern.replace(/\\(.)/g, "$1")}</TableCell><TableCell>{ruleChip(r)}</TableCell>
            <TableCell className="text-right"><Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={async () => { await api(`/rules/${r.id}`, { method: "DELETE" }); loadRules(); }}>Delete</Button></TableCell></TableRow>)}</TableBody></Table></div>
            : <p className="text-sm text-muted-foreground">No rules yet. Tip: when you pick a category for a transaction, you can turn it into a rule in one click.</p>}
          <Collapsible className="group/rules">
            <CollapsibleTrigger asChild><Button variant="ghost" size="sm" className="-ml-2">Built-in rules ({builtin.length})<ChevronDown className="transition-transform group-data-[state=open]/rules:rotate-180" /></Button></CollapsibleTrigger>
            <CollapsibleContent className="pt-2"><div className={tableBox}><Table className="text-xs"><TableBody>
              {builtin.map((r) => <TableRow key={r.id}><TableCell className="max-w-xl whitespace-normal break-words text-muted-foreground">{r.pattern}</TableCell><TableCell>{ruleChip(r)}</TableCell>
                <TableCell className="text-right"><Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={async () => { await api(`/rules/${r.id}`, { method: "DELETE" }); loadRules(); }}>Delete</Button></TableCell></TableRow>)}
            </TableBody></Table></div></CollapsibleContent>
          </Collapsible>
        </Section>
        </>}
        notifications={<><PhoneNotifications /><CalendarAddress /></>}
        apis={<ApiSettings />}
        people={<PeopleSettings description="Everyone has their own finances and sees only those. Admins approve account requests and manage people." />}
        pocketId={<PocketIdSettings />}
        publicAddress={isAdmin && <PublicAddressSettings />}
        security={<SecuritySettings />}
        activity={<ActivitySettings />}
        data={
        <Section title={<><HardDrive className="size-4" />Your data</>} contentClassName="flex flex-col gap-3"
          description={`${settings.transaction_count} transactions, stored in a SQLite database on your Umbrel (in the app's data folder, included in Umbrel backups). Amounts are exported in cents.`}>
          <div><Button asChild><a href="/api/export/all.json" data-export="all.json"><Download />Everything as JSON</a></Button></div>
          <div className="flex flex-wrap gap-2">{EXPORTS.map((t) => <Button key={t} size="sm" variant="outline" asChild><a href={`/api/export/${t}.csv`} data-export={`${t}.csv`}>{t.replace("_", " ")}.csv</a></Button>)}</div>
          {settings.example_data === "1"
            ? <div className="flex flex-wrap items-center gap-3 border-t pt-4"><span className="text-sm text-muted-foreground">The app holds made-up example data.</span><RemoveExampleButton size="default" /></div>
            : !settings.transaction_count && <div className="flex flex-wrap items-center gap-3 border-t pt-4"><span className="text-sm text-muted-foreground">Want to look around first?</span><ShowExampleButton /></div>}
        </Section>}
      />
  );
}
