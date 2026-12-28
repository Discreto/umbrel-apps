import { looksLikeIban, type TagTotal, type TransactionView } from "@finances/shared";
import { ArrowLeftRight, Download, Plane, Search, Tag as TagIcon, Tags } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Avatar, CategoryChip, Field, Flag, FormGrid, PageHeader, amountClass } from "@/components/finance";
import { TagChip, TagEditor, TagMenu, TagsForm, loadTags } from "@/components/tags";
import { api, qs } from "@/lib/api";
import { useData } from "@/lib/data";
import { dateLabel, money, moneySigned } from "@/lib/format";
import { dayShort, plural, t as tr } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Tx = TransactionView & { tagIds: number[] };
interface Page { items: Tx[]; total: number; sumCents: number }
const groupByDate = (items: Tx[]) => { const m = new Map<string, Tx[]>(); for (const t of items) m.set(t.date, [...(m.get(t.date) || []), t]); return [...m.entries()]; };

export default function Transactions() {
  const { params, go } = useNav();
  const { sortedCategories, countries, trips } = useData();
  const [f, setF] = useState({ q: params.q || "", category: params.category || "", country: params.country || "", month: params.month || "", trip: params.trip || "", tag: params.tag || "" });
  const [q, setQ] = useState(f.q);
  const [page, setPage] = useState<Page | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [tags, setTags] = useState<TagTotal[]>([]);
  const [manage, setManage] = useState(false);
  const toast = useToast();
  const refreshTags = () => loadTags().then((list) => { setTags(list); setF((x) => (x.tag && !list.some((i) => String(i.id) === x.tag) ? { ...x, tag: "" } : x)); }, () => {});
  useEffect(() => { void refreshTags(); }, []);
  const load = async (offset = 0) => {
    const d = await api<Page>(`/transactions?${qs({ ...f, limit: 100, offset })}`);
    setPage((p) => (offset && p ? { ...d, items: [...p.items, ...d.items] } : d));
  };
  useEffect(() => { const t = setTimeout(() => setF((x) => ({ ...x, q })), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { load(0); }, [f.q, f.category, f.country, f.month, f.trip, f.tag]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = Object.values(f).some(Boolean);
  /** Puts a tag on, or takes it off, everything the search finds. */
  const tagAll = async (tagId: number, add: boolean) => {
    const { changed } = await api<{ changed: number }>("/transactions/tag", { method: "POST", json: { tagId, add, filter: f } });
    toast(changed ? add ? plural(changed, "Tag added to {n} transaction", "Tag added to {n} transactions") : plural(changed, "Tag taken off {n} transaction", "Tag taken off {n} transactions") : tr("Nothing to change"));
    await Promise.all([load(0), refreshTags()]);
  };
  const trip = f.trip ? trips.find((t) => String(t.id) === f.trip) : null;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <>
      <PageHeader title="Transactions" description="Tap a transaction to change its category, country, holiday, tags or note."
        action={<><Button variant="outline" size="sm" onClick={() => setManage(true)}><Tags />{tr("Tags")}</Button><Button variant="outline" size="sm" asChild><a href="/api/export/transactions.csv" data-export="transactions.csv"><Download />Export CSV</a></Button></>} />
      <div className="flex flex-col gap-4">
        {trip && <Alert className="flex items-center gap-3"><AlertDescription className="flex flex-1 items-center gap-2 text-foreground"><Flag code={trip.country} /> Showing holiday <b>{trip.name}</b></AlertDescription>
          <Button size="sm" variant="outline" onClick={() => go("transactions")}>Show all</Button></Alert>}
        <div className={cn("flex flex-col gap-2 md:flex-row [&_[data-slot=native-select-wrapper]]:w-full", tags.length > 0 && "md:flex-wrap")}>
          <div className={cn("relative", tags.length > 0 ? "md:basis-full" : "md:flex-[2]")}><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" className="pl-9" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="md:flex-1"><NativeSelect value={f.category} onChange={set("category")} aria-label="Category">
            <NativeSelectOption value="">All categories</NativeSelectOption><NativeSelectOption value="none">Uncategorized</NativeSelectOption>
            {sortedCategories().map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.parentId ? "   › " : ""}{c.name}</NativeSelectOption>)}
          </NativeSelect></div>
          <div className="md:flex-1"><NativeSelect value={f.country} onChange={set("country")} aria-label="Country">
            <NativeSelectOption value="">All countries</NativeSelectOption>{countries.map((c) => <NativeSelectOption key={c.code} value={c.code}>{c.name}</NativeSelectOption>)}
          </NativeSelect></div>
          {tags.length > 0 && <div className="md:flex-1"><NativeSelect value={f.tag} onChange={set("tag")} aria-label={tr("Tag")}>
            <NativeSelectOption value="">{tr("All tags")}</NativeSelectOption>{[...tags].sort((a, b) => a.name.localeCompare(b.name)).map((x) => <NativeSelectOption key={x.id} value={x.id} translate="no">{x.name}</NativeSelectOption>)}
          </NativeSelect></div>}
          <Input type="month" value={f.month} onChange={set("month")} className="md:flex-1" aria-label="Month" />
        </div>
        {page && <div className="flex items-center justify-between gap-3 rounded-xl bg-container-inset py-2 pr-5 pl-5 min-h-12 whitespace-nowrap text-xs font-medium text-muted-foreground uppercase">
          <span>{page.total} transactions</span>{filtered && page.total > 0 && <TagMenu tags={tags} onPick={(id) => tagAll(id, true)} onRemove={(id) => tagAll(id, false)} onCreated={refreshTags}><Button size="sm" variant="outline" className="mr-auto normal-case"><TagIcon /><span className="max-sm:sr-only">{tr("Tag all")}</span></Button></TagMenu>}
          <span className="privacy-sensitive normal-case tabular-nums">Net {money(page.sumCents)}</span></div>}
        {page && !page.total && <div className="rounded-xl bg-card py-12 text-center text-sm text-muted-foreground shadow-border-xs">No transactions match.</div>}
        <div className="tx-list flex flex-col gap-4">
          {groupByDate(page?.items || []).map(([date, items]) => <section key={date} className="tx-day-group rounded-xl bg-container-inset p-1">
            <div className="tx-day flex items-center justify-between px-4 py-2 text-xs font-medium text-muted-foreground uppercase">
              <span>{dayShort(new Date(date + "T00:00:00").getDay())} {dateLabel(date)} · {items.length}</span>
              <span className="privacy-sensitive tabular-nums">{moneySigned(items.filter((t) => !t.transferId).reduce((a, t) => a + t.amountCents, 0))}</span>
            </div>
            <ul className="rounded-lg bg-card shadow-border-xs">{items.map((t) => <TxRow key={t.id} t={t} tags={tags} onTagsChanged={refreshTags} open={open === t.id} onToggle={() => setOpen(open === t.id ? null : t.id)} onChanged={() => load(0)} />)}</ul>
          </section>)}
        </div>
        {page && page.items.length < page.total && <div className="flex justify-center"><Button variant="outline" onClick={() => load(page.items.length)}>Load more</Button></div>}
      </div>
      {manage && <TagsForm tags={tags} onClose={() => setManage(false)} onChanged={() => Promise.all([refreshTags(), load(0)])} onOpen={(id) => { setManage(false); setQ(""); setF({ q: "", category: "", country: "", month: "", trip: "", tag: String(id) }); }} />}
    </>
  );
}

function TxRow({ t, tags, open, onToggle, onChanged, onTagsChanged }: { t: Tx; tags: TagTotal[]; onTagsChanged: () => Promise<unknown>; open: boolean; onToggle: () => void; onChanged: () => void }) {
  const { sortedCategories, countries, trips, catById, countryName, reload, settings } = useData();
  const toast = useToast();
  const [cat, setCat] = useState(t.categoryId);
  const [tagIds, setTagIds] = useState(t.tagIds);
  useEffect(() => setTagIds(t.tagIds), [t.tagIds]);
  const [rule, setRule] = useState<{ categoryId: number; pattern: string } | null>(null);
  const [website, setWebsite] = useState(t.logoDomain || "");
  const trip = t.effTripId ? trips.find((x) => x.id === t.effTripId) : null;
  const patch = async (body: object, msg: string) => {
    try { await api(`/transactions/${t.id}`, { method: "PATCH", json: body }); toast(msg); } catch (e) { toast((e as Error).message, true); }
  };
  const c = catById(cat);
  return (
    <li className={cn("tx border-b last:border-b-0", open && "open bg-container-inset/50")}>
      <div className="tx-main flex cursor-pointer items-center gap-3 p-3 hover:bg-container-inset/60 lg:p-4" onClick={onToggle}>
        <Avatar name={t.merchant || t.counterparty} categoryId={cat} domain={t.logoDomain} />
        <div className="min-w-0 flex-1">
          <div className="tx-name truncate text-sm font-medium">{t.merchant || t.counterparty || t.description || "—"}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <CategoryChip id={cat} transfer={!!t.transferId} />
            <Flag code={t.effCountry} size="small" />
            {trip && <Badge variant="secondary"><Plane />{trip.name}</Badge>}
            {tags.filter((x) => tagIds.includes(x.id)).map((x) => <TagChip key={x.id} tag={x} />)}
          </div>
        </div>
        <div className={cn("tx-amt privacy-sensitive text-sm font-medium tabular-nums", amountClass(t.amountCents, !!t.transferId))}>{moneySigned(t.amountCents)}</div>
      </div>
      {open && <div className="tx-edit flex flex-col gap-4 px-4 pt-1 pb-4">
        <div className="text-xs break-words text-muted-foreground">{t.counterparty}{t.description ? ` · ${t.description}` : ""}{t.foreignCurrency ? ` · ${money(t.foreignAmountCents).replace("€ ", "")} ${t.foreignCurrency}` : ""}{t.account ? ` · ${t.account}` : ""}</div>
        <FormGrid>
          <Field label="Category"><NativeSelect value={cat ?? ""} onChange={async (e) => {
            const v = e.target.value ? Number(e.target.value) : null;
            setCat(v);
            await patch(v ? { categoryId: v } : { clearCategory: true }, "Category saved");
            setRule(v ? { categoryId: v, pattern: t.merchant } : null);
          }}><NativeSelectOption value="">— Uncategorized —</NativeSelectOption>
            {sortedCategories().map((x) => <NativeSelectOption key={x.id} value={x.id}>{x.parentId ? "   › " : ""}{x.name}</NativeSelectOption>)}</NativeSelect></Field>
          <Field label="Country"><NativeSelect defaultValue={t.countryManual ? t.country || "" : ""} onChange={(e) => patch({ country: e.target.value }, "Country saved")}>
            <NativeSelectOption value="">{tr("Automatic ({x})", { x: countryName(t.effCountry) })}</NativeSelectOption>{countries.map((x) => <NativeSelectOption key={x.code} value={x.code}>{x.name}</NativeSelectOption>)}</NativeSelect></Field>
          <Field label="Holiday"><NativeSelect defaultValue={t.tripId ?? 0} onChange={async (e) => { await patch({ tripId: Number(e.target.value) }, "Holiday saved"); reload(); }}>
            <NativeSelectOption value={0}>{!t.tripId && trip ? tr("Automatic ({x})", { x: trip.name }) : tr("— none —")}</NativeSelectOption>{trips.map((x) => <NativeSelectOption key={x.id} value={x.id}>{x.name}</NativeSelectOption>)}</NativeSelect></Field>
          <Field label="Note"><Input type="text" defaultValue={t.note} placeholder="Optional" onBlur={(e) => e.target.value !== t.note && patch({ note: e.target.value }, "Note saved")} /></Field>
          <TagEditor transactionId={t.id} tagIds={tagIds} tags={tags} onChanged={setTagIds} onTagsChanged={onTagsChanged} />
          <Field label="Website, for the logo"><Input type="text" value={website} placeholder="e.g. ah.nl" onChange={(e) => setWebsite(e.target.value)}
            onBlur={async () => {
              if (website === (t.logoDomain || "")) return;
              try { const r = await api<{ domain: string }>("/merchants", { method: "PUT", json: { merchant: t.merchant, domain: website } }); setWebsite(r.domain); toast("Website saved for all transactions of this merchant"); }
              catch (e) { toast((e as Error).message, true); }
            }} /></Field>
        </FormGrid>
        {t.counterIban && !t.transferId && t.categoryKind !== "transfer" && looksLikeIban(t.counterIban) && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed bg-background p-3 text-sm">
          <ArrowLeftRight className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">Is <b className="privacy-sensitive">{t.counterIban}</b> one of your own accounts (savings, joint account)? Then money to and from it is a transfer, not spending or income.</span>
          <Button size="sm" variant="outline" onClick={async () => {
            try {
              const r = await api<{ changed: number }>("/accounts", { method: "PUT", json: { account: t.counterIban, name: t.counterparty || "", kind: "savings" } });
              toast(`Marked as your account · ${r.changed} transaction${r.changed === 1 ? "" : "s"} now count${r.changed === 1 ? "s" : ""} as a transfer`);
              window.dispatchEvent(new Event("accounts-changed")); await reload(); onChanged();
            } catch (e) { toast((e as Error).message, true); }
          }}>It's my account</Button></div>}
        {!t.counterIban && t.counterparty && !t.transferId && t.categoryKind !== "transfer" && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed bg-background p-3 text-sm">
          <ArrowLeftRight className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">Is <b>{t.counterparty}</b> you, or another account of yours? Then money to and from this name is a transfer, not spending or income.</span>
          <Button size="sm" variant="outline" onClick={async () => {
            try {
              let names: string[] = []; try { names = JSON.parse(settings.own_names || "[]"); } catch { /* none yet */ }
              await api("/settings", { method: "PUT", json: { own_names: [...names, t.counterparty] } });
              toast(`${t.counterparty} added to your names: their payments now count as transfers`); await reload(); onChanged();
            } catch (e) { toast((e as Error).message, true); }
          }}>It's me</Button></div>}
        {rule && c && <div className="banner flex flex-wrap items-center gap-2 rounded-lg border border-dashed bg-background p-3 text-sm">
          <span>Always put</span>
          <Input type="text" className="h-8 w-auto min-w-40 flex-1" value={rule.pattern} onChange={(e) => setRule({ ...rule, pattern: e.target.value })} />
          <span>in <b>{c.name}</b>?</span>
          <Button size="sm" onClick={async () => {
            if (!rule.pattern.trim()) return;
            const r = await api<{ changed: number }>("/rules", { method: "POST", json: { pattern: rule.pattern, categoryId: rule.categoryId } });
            toast(`Rule created · ${r.changed} other transactions updated`);
            setRule(null);
            if (r.changed) onChanged();
          }}>Create rule</Button></div>}
      </div>}
    </li>
  );
}
