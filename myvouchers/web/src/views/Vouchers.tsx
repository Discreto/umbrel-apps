/** Your vouchers (soonest expiry first) or the used and expired ones, with a search and Add a voucher. */
import { Archive, ArrowDownAZ, CalendarClock, ChevronDown, ChevronsDownUp, ChevronsUpDown, History, LayoutGrid, Plus, Rows3, Search, Ticket } from "lucide-react";
import { useEffect, useState } from "react";
import { useAddRequest } from "@/components/kit/app-shell";
import { Cover, Hero, HeroCell } from "@/components/kit/cover";
import { OrgBadge, VoucherCard } from "@/components/voucher-bits";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { VoucherForm } from "@/components/voucher-form";
import { EmptyState, Loading, PageHeader, Stat } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorText } from "@/lib/api";
import { dateText, plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { listVouchers, money, valueOf, type Voucher } from "@/lib/vouchers";

const GROUP_KEY = "myvouchers-group";
const FOLDED_KEY = "myvouchers-folded";
const readFolded = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]") as string[]); } catch { return new Set(); } };
const ORDER_KEY = "myvouchers-group-order";
const readGroup = () => { try { return localStorage.getItem(GROUP_KEY) === "organisation"; } catch { return false; } };
type GroupOrder = "name" | "expiry";
const readOrder = (): GroupOrder => { try { return localStorage.getItem(ORDER_KEY) === "expiry" ? "expiry" : "name"; } catch { return "name"; } };

/** Vouchers per organisation, with what is left on them per currency. "name" puts the organisations in alphabetical
 *  order; "expiry" keeps the list's own order, so the organisation with the voucher that expires first comes first
 *  (vouchers without a date last), and in the archive the most recently used or expired. Inside a group the vouchers
 *  keep the list's order too. */
function groups(list: Voucher[], order: GroupOrder) {
  const by = new Map<string, { name: string; website: string; items: Voucher[]; totals: Map<string, number> }>();
  for (const v of list) {
    const key = v.organisation.trim().toLowerCase();
    const g = by.get(key) ?? { name: v.organisation, website: v.website, items: [] as Voucher[], totals: new Map<string, number>() };
    g.website ||= v.website;
    g.items.push(v);
    const x = valueOf(v);
    if (x !== null) g.totals.set(v.currency, (g.totals.get(v.currency) ?? 0) + x);
    by.set(key, g);
  }
  const all = [...by.values()]; // a Map keeps the order in which each organisation first appears
  return order === "expiry" ? all : all.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** The voucher to use first: the one that expires soonest. */
function UseFirst({ v }: { v: Voucher }) {
  const { go } = useNav();
  const d = v.daysLeft ?? 0, value = valueOf(v);
  return <Hero cover={<Cover seed={v.organisation.toLowerCase()} icon={Ticket} />} label={t("Use this one first")}
    kicker={<><OrgBadge name={v.organisation} website={v.website} size="sm" /><span className="truncate" translate="no">{v.title || (v.codeHint ? `…${v.codeHint}` : t("Voucher"))}</span></>}
    title={v.organisation} translateTitle={false} onOpen={() => go(`voucher/${v.id}`)}>
    <HeroCell label={t("Left on it")} value={value !== null ? money(value, v.currency) : "–"} />
    <HeroCell label={t("Expires in")} value={d === 0 ? t("Today") : d} unit={d === 0 ? undefined : d === 1 ? t("day") : t("days")} />
    <HeroCell label={t("Valid until")} value={dateText(v.expiresOn)} className="hidden sm:flex" />
  </Hero>;
}

function Figures({ list }: { list: Voucher[] }) {
  const totals = new Map<string, number>();
  for (const v of list) { const x = valueOf(v); if (x !== null) totals.set(v.currency, (totals.get(v.currency) ?? 0) + x); }
  const [main, ...rest] = [...totals].sort((a, b) => b[1] - a[1]);
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
    <Stat dark className="col-span-2 sm:col-span-1" label={t("Total value")} value={money(main?.[1] ?? 0, main?.[0] ?? "EUR")} hint={rest.length ? rest.map(([c, x]) => money(x, c)).join(" · ") : undefined} />
    <Stat label={t("Vouchers")} value={list.length} hint={plural(new Set(list.map((v) => v.organisation.trim().toLowerCase())).size, "at {n} organisation", "at {n} organisations")} />
    <Stat label={t("Expiring soon")} value={list.filter((v) => v.daysLeft !== null && v.daysLeft <= 60).length} hint={t("in the next 60 days")} />
  </div>;
}

export default function Vouchers({ archive = false }: { archive?: boolean }) {
  const { go } = useNav();
  const [list, setList] = useState<Voucher[] | null>(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [grouped, setGrouped] = useState(readGroup);
  const [order, setOrder] = useState(readOrder);
  // organisations folded shut (by lower-case name), remembered in this browser
  const [folded, setFolded] = useState(readFolded);
  const saveFolded = (next: Set<string>) => { setFolded(next); try { localStorage.setItem(FOLDED_KEY, JSON.stringify([...next].slice(0, 500))); } catch { /* private mode */ } };
  const fold = (key: string) => { const next = new Set(folded); if (next.has(key)) next.delete(key); else next.add(key); saveFolded(next); };
  const setGroup = (on: boolean) => { setGrouped(on); try { localStorage.setItem(GROUP_KEY, on ? "organisation" : "list"); } catch { /* private mode */ } };
  const saveOrder = (o: GroupOrder) => { setOrder(o); try { localStorage.setItem(ORDER_KEY, o); } catch { /* private mode */ } };
  useEffect(() => {
    const load = () => listVouchers(archive ? "archive" : "active").then(setList, (e) => { notify(errorText(e), true); setList([]); });
    void load();
    window.addEventListener("vouchers-changed", load);
    return () => window.removeEventListener("vouchers-changed", load);
  }, [archive]);
  useAddRequest(() => setAdding(true));
  const first = archive ? undefined : list?.find((v) => v.daysLeft !== null && !v.expired);
  const needle = q.trim().toLowerCase();
  const shown = (list ?? []).filter((v) => !needle || `${v.organisation} ${v.title} ${v.note}`.toLowerCase().includes(needle));

  return <>
    {!archive && !!list?.length && <div className="mb-6 flex flex-col gap-6">{first && <UseFirst v={first} />}<Figures list={list} /></div>}
    <PageHeader under={!!first} title={archive ? t("Used & expired") : t("Vouchers")} description={list ? plural(list.length, "{n} voucher", "{n} vouchers") : undefined}
      action={!archive && <Button onClick={() => setAdding(true)}><Plus />{t("Add a voucher")}</Button>} />
    {list && list.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-3">
      {list.length > 6 && <div className="relative w-full max-w-sm min-w-48 flex-1"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find a voucher…")} aria-label={t("Find a voucher…")} /></div>}
      <ToggleGroup type="single" variant="outline" size="sm" value={grouped ? "organisation" : "list"} onValueChange={(x) => x && setGroup(x === "organisation")} aria-label={t("Show vouchers")}>
        <ToggleGroupItem value="list" className="px-3 whitespace-nowrap"><LayoutGrid />{t("All")}</ToggleGroupItem>
        <ToggleGroupItem value="organisation" className="px-3 whitespace-nowrap"><Rows3 />{t("By organisation")}</ToggleGroupItem>
      </ToggleGroup>
      {grouped && <ToggleGroup type="single" variant="outline" size="sm" value={order} onValueChange={(x) => x && saveOrder(x as GroupOrder)} aria-label={t("Order organisations")}>
        <ToggleGroupItem value="name" className="px-3 whitespace-nowrap"><ArrowDownAZ />{t("A–Z")}</ToggleGroupItem>
        <ToggleGroupItem value="expiry" className="px-3 whitespace-nowrap">{archive ? <History /> : <CalendarClock />}{t(archive ? "Most recent" : "Expiry date")}</ToggleGroupItem>
      </ToggleGroup>}
    </div>}
    {!list ? <Loading /> : !list.length ? (archive
      ? <EmptyState icon={Archive} title={t("Nothing here yet")}>{t("Vouchers you mark as used, and the ones that expire, move here.")}</EmptyState>
      : <EmptyState icon={Ticket} title={t("No vouchers yet")} action={<Button onClick={() => setAdding(true)}><Plus />{t("Add a voucher")}</Button>}>
        {t("Keep your gift cards and vouchers in one place, with their codes, and get a reminder before they expire.")}</EmptyState>)
      : !shown.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t("No voucher matches.")}</p>
      : grouped ? (() => {
        const all = groups(shown, order);
        const allFolded = all.every((g) => folded.has(g.name.toLowerCase()));
        return <div className="flex flex-col gap-4">
          {all.length > 1 && <div className="-mt-2 flex justify-end">
            <Button variant="ghost" size="sm" onClick={() => saveFolded(allFolded ? new Set() : new Set([...folded, ...all.map((g) => g.name.toLowerCase())]))}>
              {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}{t(allFolded ? "Expand all" : "Collapse all")}</Button></div>}
          {all.map((g) => {
            const key = g.name.toLowerCase(), open = !folded.has(key) || !!needle;
            return <section key={key} className="flex flex-col gap-3">
              <button type="button" onClick={() => fold(key)} aria-expanded={open}
                className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-accent/60">
                <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
                <OrgBadge name={g.name} website={g.website} />
                <div className="min-w-0 flex-1"><h2 className="truncate font-medium" translate="no">{g.name}</h2>
                  <div className="text-sm text-muted-foreground">{plural(g.items.length, "{n} voucher", "{n} vouchers")}</div></div>
                {g.totals.size > 0 && <div className="text-right"><div className="text-xs text-muted-foreground">{archive ? t("Left") : t("Available")}</div>
                  {[...g.totals].map(([c, x]) => <div key={c} className="privacy-sensitive text-lg font-medium whitespace-nowrap tabular-nums">{money(x, c)}</div>)}</div>}
              </button>
              {open && <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{g.items.map((v) => <VoucherCard key={v.id} v={v} />)}</div>}
            </section>;
          })}
        </div>;
      })()
      : <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{shown.map((v) => <VoucherCard key={v.id} v={v} />)}</div>}
    {adding && <VoucherForm onClose={() => setAdding(false)} onSaved={(v) => { setAdding(false); go(`voucher/${v.id}`); }} />}
  </>;
}
