/** Tax years sidebar, in the place of My Finances' accounts sidebar: what you paid too much in the
 *  years you can still correct on top, then every year with its outcome. Pick a year to open it. */
import { YEARS, daysLeft, eur, incomeCalc, calc, openYear, thisYear } from "@tax/shared";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { useData } from "@/lib/data";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";
import { OutcomePill, outcomeTone } from "./tax";

type Tab = "all" | "open" | "closed";
export function YearsSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const d = useData();
  const { go, view } = useNav();
  const [tab, setTab] = useState<Tab>("all");
  const rows = YEARS.slice().reverse().map((y) => {
    const ic = incomeCalc(y, d.recIncome(y), d.rec(y)), b3 = calc(y, d.rec(y));
    const lead = ic.known ? ic : b3;
    const amount = lead.out === "over" ? lead.refund : lead.out === "under" ? -lead.owed : ic.known ? ic.due : null;
    return { y, ic, lead, amount, open: openYear(y), future: y >= thisYear() };
  });
  const over = rows.filter((r) => r.open).reduce((s, r) => s + r.lead.refund, 0);
  const under = rows.filter((r) => r.open).reduce((s, r) => s + r.lead.owed, 0);
  const groups = [
    { label: "Next return", rows: rows.filter((r) => r.future) },
    { label: "Can still be corrected", rows: rows.filter((r) => r.open) },
    { label: "Closed", rows: rows.filter((r) => !r.open && !r.future) },
  ].filter((g) => g.rows.length && (tab === "all" || (tab === "open" ? g.label !== "Closed" : g.label === "Closed")));
  const pick = (y: number) => { d.setCur(y); go("return"); onNavigate?.(); };
  const soonest = rows.filter((r) => r.open).sort((a, b) => a.y - b.y)[0];

  return <div className="years-sidebar flex flex-col gap-4">
    <div className="px-1">
      <div className="text-sm text-muted-foreground">Paid too much, years still open</div>
      <div className={cn("privacy-sensitive text-2xl font-medium tabular-nums", over > 0 && "text-positive")}>{eur(over)}</div>
      {under > 0 && <div className="privacy-sensitive text-sm text-negative">Paid too little: {eur(under)}</div>}
    </div>
    <div className="segmented w-full [&>button]:flex-1" role="tablist">
      {([["all", "All"], ["open", "Open"], ["closed", "Closed"]] as const).map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}
    </div>
    <div className="flex flex-col gap-3">
      {groups.map((g) => <details key={g.label} open className="group/acc">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-secondary/60 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 transition-transform group-open/acc:rotate-90" />{g.label}<span className="ml-auto text-xs font-normal">{g.rows.length}</span>
        </summary>
        <div className="mt-1 flex flex-col">
          {g.rows.map((r) => {
            const color = outcomeTone(r.lead.out), sel = r.y === d.cur && (view === "return");
            const sub = r.future ? `File by 1 May ${r.y + 1}` : r.open ? `Until end ${r.y + 5}` : "Closed";
            return <button key={r.y} onClick={() => pick(r.y)} aria-current={sel ? "true" : undefined}
              className={cn("flex items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-secondary/60", sel && "bg-card shadow-border-xs hover:bg-card")}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-medium" style={{ color, background: `color-mix(in oklab, ${color} 12%, transparent)` }}>{String(r.y).slice(2)}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">Tax year {r.y}</span>
                <span className={cn("block truncate text-xs text-muted-foreground", r.open && daysLeft(r.y) < 120 && "font-medium text-negative")}>{sub}</span></span>
              <span className="flex flex-col items-end gap-0.5">
                <span className={cn("privacy-sensitive text-sm font-medium tabular-nums", r.amount === null && "text-muted-foreground", r.lead.out === "over" && "text-positive", r.lead.out === "under" && "text-negative")}>{r.amount === null ? "–" : eur(r.amount)}</span>
                {r.lead.out !== "none" && <OutcomePill c={r.lead} short />}
              </span>
            </button>;
          })}
        </div>
      </details>)}
    </div>
    {soonest && <div className="mt-1 rounded-xl bg-card p-3 text-xs text-muted-foreground shadow-border-xs">
      <div className="flex justify-between"><span>Next deadline</span><span className="font-medium text-foreground">31 Dec {soonest.y + 5}</span></div>
      <div className="flex justify-between"><span>For tax year</span><span>{soonest.y} · {daysLeft(soonest.y)} days left</span></div>
    </div>}
    {!d.settings.canExtract && <p className="px-2 text-xs text-muted-foreground">Preview: your figures stay in this browser.</p>}
  </div>;
}
