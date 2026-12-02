/** Accounts sidebar: net worth on top, then your accounts grouped as assets and debts. */
import type { AccountInfo } from "@finances/shared";
import { ChevronRight, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useData } from "@/lib/data";
import { money } from "@/lib/format";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";
import { APP } from "@/app.config";
import { initials } from "./finance";

interface NetWorth { netWorthCents: number; cashCents: number; propertyValueCents: number; mortgageBalanceCents: number; accounts: AccountInfo[]; missing: string[]; loans?: { id: number; name: string; balanceCents: number }[] }
interface Row { key: string; name: string; sub: string; cents: number | null; color: string; onClick?: () => void; /** a row the app names itself (translated), not an account you named */ app?: boolean }
const GROUPS: [AccountInfo["kind"], string, string][] = [["bank", "Cash", "#1570ef"], ["savings", "Savings", "#12b76a"], ["investment", "Investments", "#875bf7"], ["other", "Other", "#737373"]];

export function AccountsSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { settings } = useData();
  const { go, nonce } = useNav();
  const [nw, setNw] = useState<NetWorth | null>(null);
  const [tab, setTab] = useState<"all" | "asset" | "debt">("all");
  const [changed, setChanged] = useState(0);
  useEffect(() => { const on = () => setChanged((n) => n + 1); window.addEventListener("accounts-changed", on); return () => window.removeEventListener("accounts-changed", on); }, []);
  useEffect(() => { api<NetWorth>("/networth").then(setNw).catch(() => setNw(null)); }, [settings.transaction_count, settings.property_value_cents, nonce, changed]);
  if (!nw) return null;
  const nav = (v: Parameters<typeof go>[0]) => () => { go(v); onNavigate?.(); };
  const assetGroups = GROUPS.map(([kind, label, color]) => {
    const rows: Row[] = nw.accounts.filter((a) => a.kind === kind).map((a) => ({ key: a.account, name: a.name || a.account, sub: a.name && a.name !== a.account ? a.account : (a.hasTransactions ? `${a.count} transactions` : "added by you"), cents: a.balanceCents, color, onClick: nav("settings") }));
    return { label, rows };
  }).filter((g) => g.rows.length);
  if (nw.propertyValueCents) assetGroups.push({ label: "Property", rows: [{ key: "home", name: "Your home", sub: "value you entered", app: true, cents: nw.propertyValueCents, color: "#f79009", onClick: nav("settings") }] });
  // each loan (part) on its own line; tapping one opens the Mortgage page on that loan
  const openLoan = (id: number | null) => () => { try { localStorage.setItem(`${APP.id}.mortgage.part`, id ? String(id) : ""); } catch { /* per-viewer convenience */ } window.dispatchEvent(new CustomEvent("mortgage-part", { detail: id })); nav("mortgage")(); };
  const loanRows: Row[] = (nw.loans?.length ?? 0) > 1
    ? nw.loans!.map((l) => ({ key: `loan-${l.id}`, name: l.name, sub: "still to repay", app: true, cents: l.balanceCents, color: "#f23e94", onClick: openLoan(l.id) }))
    : nw.mortgageBalanceCents ? [{ key: "mortgage", name: nw.loans?.[0]?.name || "Mortgage", sub: "still to repay", app: true, cents: nw.mortgageBalanceCents, color: "#f23e94", onClick: openLoan(null) }] : [];
  const debtGroups = loanRows.length ? [{ label: "Loans", rows: loanRows }] : [];
  const assetsTotal = nw.cashCents + nw.propertyValueCents;
  const groups = tab === "all" ? [...assetGroups, ...debtGroups] : tab === "asset" ? assetGroups : debtGroups;
  return <div className="accounts-sidebar flex flex-col gap-4">
    <div className="px-1">
      <div className="text-sm text-muted-foreground">Net worth</div>
      <div className="privacy-sensitive text-2xl font-medium tabular-nums">{money(nw.netWorthCents, true)}</div>
    </div>
    <div className="segmented w-full [&>button]:flex-1" role="tablist">
      {([["all", "All"], ["asset", "Assets"], ["debt", "Debts"]] as const).map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}
    </div>
    <button onClick={nav("settings")} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-secondary/60 hover:text-foreground"><Plus className="size-4" />Add account</button>
    <div className="flex flex-col gap-3">
      {groups.map((g) => {
        const total = g.rows.reduce((a, r) => a + (r.cents ?? 0), 0);
        return <details key={g.label} open className="group/acc">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-secondary/60 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 transition-transform group-open/acc:rotate-90" />{g.label}
            <span className="privacy-sensitive ml-auto tabular-nums">{money(total, true)}</span>
          </summary>
          <div className="mt-1 flex flex-col">
            {g.rows.map((r) => <button key={r.key} onClick={r.onClick} className="flex items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-secondary/60">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-medium uppercase" style={{ color: r.color, background: `color-mix(in oklab, ${r.color} 12%, transparent)` }}>{initials(r.name)}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium" translate={r.app ? undefined : "no"}>{r.name}</span><span className="block truncate text-xs text-muted-foreground">{r.sub}</span></span>
              <span className={cn("privacy-sensitive text-sm font-medium tabular-nums", r.cents === null && "text-muted-foreground")}>{r.cents === null ? "–" : money(r.cents, true)}</span>
            </button>)}
          </div>
        </details>;
      })}
      {!groups.length && <p className="px-2 text-sm text-muted-foreground">{tab === "debt" ? "No debts. Add your mortgage on the Mortgage page." : "Upload a bank file or add an account to see it here."}</p>}
    </div>
    {tab === "all" && assetsTotal > 0 && <div className="mt-1 rounded-xl bg-card p-3 text-xs text-muted-foreground shadow-border-xs">
      <div className="flex justify-between"><span>Assets</span><span className="privacy-sensitive tabular-nums">{money(assetsTotal, true)}</span></div>
      <div className="flex justify-between"><span>Debts</span><span className="privacy-sensitive tabular-nums">{money(nw.mortgageBalanceCents, true)}</span></div>
    </div>}
  </div>;
}
