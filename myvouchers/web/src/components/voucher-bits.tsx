/** Voucher pieces used on several screens: the organisation's badge, the expiry pill, the list card and the side panel. */
import { useEffect, useState } from "react";
import { expiryOf, listVouchers, logoHost, money, TONE, valueOf, type Voucher } from "@/lib/vouchers";
import { dateText, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";

const BADGE = { sm: "size-7 text-[11px]", md: "size-10 text-sm", lg: "size-12 text-base" } as const;
const LOGO = { sm: "size-5", md: "size-7", lg: "size-9" } as const;

/** The organisation's own logo (from its website, downloaded by the Umbrel) on a white square; until there is one,
 *  or when it has none, its initials on a colour of its own (the same colour for the same name, on every screen). */
export function OrgBadge({ name, website, size = "md" }: { name: string; website?: string | null; size?: "sm" | "md" | "lg" }) {
  const host = logoHost(website);
  const [failed, setFailed] = useState<string | null>(null);
  if (host && failed !== host)
    return <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white shadow-border-xs", BADGE[size])}>
      <img className={cn("object-contain", LOGO[size])} loading="lazy" alt="" src={`/api/logos/${encodeURIComponent(host)}`} onError={() => setFailed(host)} /></span>;
  const words = name.trim().split(/\s+/);
  const initials = (words.length > 1 ? words[0]![0]! + words[1]![0]! : name.trim().slice(0, 2)).toUpperCase() || "?";
  let h = 0;
  for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360;
  return <span aria-hidden translate="no" style={{ backgroundColor: `hsl(${h} 55% 92%)`, color: `hsl(${h} 60% 30%)` }}
    className={cn("inline-flex shrink-0 items-center justify-center rounded-lg font-semibold", BADGE[size])}>{initials}</span>;
}

export function ExpiryPill({ v, className }: { v: Parameters<typeof expiryOf>[0]; className?: string }) {
  const e = expiryOf(v);
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONE[e.tone], className)}>{e.label}</span>;
}

export function VoucherCard({ v }: { v: Voucher }) {
  const { go } = useNav();
  const value = valueOf(v);
  const partly = v.amount !== null && v.balance !== null && v.balance !== v.amount;
  return <button type="button" onClick={() => go(`voucher/${v.id}`)} className="voucher-card flex w-full flex-col gap-3 rounded-xl bg-card p-4 text-left shadow-border-xs transition-shadow hover:shadow-md">
    <div className="flex items-start gap-3">
      <OrgBadge name={v.organisation} website={v.website} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium" translate="no">{v.organisation}</div>
        <div className="truncate text-sm text-muted-foreground">{v.title || (v.hasCode ? `${t("Code")} ${v.codeHint ? `…${v.codeHint}` : "••••"}` : " ")}</div>
      </div>
      <ExpiryPill v={v} />
    </div>
    <div className="flex items-end justify-between gap-3">
      <div className="privacy-sensitive text-2xl font-medium tabular-nums">{value !== null ? money(value, v.currency) : <span className="text-base text-muted-foreground">{t("No amount")}</span>}</div>
      <div className="text-right text-xs text-muted-foreground">
        {partly && <div className="tabular-nums">{t("of {x}", { x: money(v.amount, v.currency) })}</div>}
        {v.expiresOn && <div className="whitespace-nowrap">{t("Until {date}", { date: dateText(v.expiresOn) })}</div>}
      </div>
    </div>
  </button>;
}

/** Side panel: what your vouchers are worth (per currency) and the ones that expire first. */
export function SummaryPanel({ onNavigate }: { onNavigate: () => void }) {
  const { go, view, id } = useNav();
  const [list, setList] = useState<Voucher[] | null>(null);
  useEffect(() => {
    const load = () => listVouchers("active").then(setList, () => setList([]));
    void load();
    window.addEventListener("vouchers-changed", load);
    return () => window.removeEventListener("vouchers-changed", load);
  }, []);
  const totals = new Map<string, number>();
  for (const v of list ?? []) { const x = valueOf(v); if (x !== null) totals.set(v.currency, (totals.get(v.currency) ?? 0) + x); }
  const soon = (list ?? []).filter((v) => v.daysLeft !== null && v.daysLeft <= 60);
  return <div className="flex flex-col gap-4">
    <div className="px-1"><div className="text-sm text-muted-foreground">{t("Total value")}</div>
      {totals.size ? [...totals].map(([c, x]) => <div key={c} className="privacy-sensitive text-2xl font-medium tabular-nums">{money(x, c)}</div>)
        : <div className="text-2xl font-medium">{list ? money(0, "EUR") : "…"}</div>}</div>
    <div className="flex flex-col gap-1">
      <div className="eyebrow px-1 text-muted-foreground">{t("Expiring soon")}</div>
      {soon.length ? soon.map((v) => <button key={v.id} type="button" onClick={() => { go(`voucher/${v.id}`); onNavigate(); }}
        className={cn("flex items-center gap-2.5 rounded-lg px-1 py-2 text-left hover:bg-accent", view === "voucher" && id === v.id && "bg-accent")}>
        <OrgBadge name={v.organisation} website={v.website} size="sm" />
        <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium" translate="no">{v.organisation}</div>
          <div className="privacy-sensitive truncate text-xs text-muted-foreground tabular-nums">{money(valueOf(v), v.currency) || v.title || " "}</div></div>
        <ExpiryPill v={v} />
      </button>) : <p className="px-1 text-sm text-muted-foreground">{list ? t("Nothing expires in the next 60 days.") : "…"}</p>}
    </div>
  </div>;
}
