/** One collection: its items as photo cards or a list (or the wishlist part), search, order, and add / edit. */
import { PlaceText } from "@/lib/countries";
import { Flag } from "@/components/kit/flag";
import { SearchSelect } from "@/components/kit/multi-select";
import { NO_COUNTRY, countryCounts, countryGroups, inCountry, sortByCountry } from "@/lib/by-country";
import { Album, ChevronDown, ChevronRight, Columns3, Heart, Layers, LayoutGrid, List, Package, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { ColumnsDialog } from "@/components/columns-dialog";
import { useCallback, useEffect, useState } from "react";
import { ConfirmButton, EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { AlbumCard, AlbumGrid, PhotoGrid } from "@/components/collection-bits";
import { CollectionDialog } from "@/components/collection-dialog";
import { areaAlbums, areaName } from "@/lib/areas";
import { KINDS, kindOf, type Kind } from "@/lib/kinds";
import { Frames, SeriesDialog, SeriesSheet } from "@/components/series-sheet";
import { ItemDialog } from "@/components/item-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, ApiError } from "@/lib/api";
import { BUILTIN_COLUMNS, CONDITION, GROUPS, HOW, NOWRAP_COLUMNS, NUMERIC_COLUMNS, OLD_RARITY, RARITY, collectionsChanged, euros, groupItems, groupOf, groupedColumns, labelOf, listCollections, makerAlbums, photoUrl, seriesGroups, seriesKey, type SeriesGroup, type SeriesInfo, type Collection, type CollectionInfo, type Item } from "@/lib/collections";
import { useCrumbs } from "@/lib/crumbs";
import { locale, monthText, plural, t, useLang } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** Where in the albums: the maker, then the series opened, or the area (1.30.0); null = not opened. */
type Place = { maker: string | null; series: string | null; area?: string | null };
type Data = { collection: CollectionInfo; items: Item[]; series: SeriesInfo[] };

/** One cell of the list, for a built-in column or one of the collection's own fields ("f:<id>"). */
function cellOf(i: Item, key: string): string {
  if (key.startsWith("f:")) return i.extra[key.slice(2)] ?? "";
  switch (key) {
    case "category": return i.category;
    case "area": return i.area ? areaName(i.area, t) : "";
    case "quantity": return String(i.quantity ?? 1);
    case "acquiredOn": return i.acquiredOn;
    case "how": return i.how ? t(labelOf(HOW, i.how)) : "";
    case "price": return euros(i.priceCents);
    case "value": return euros(i.valueCents);
    case "condition": return i.condition ? t(labelOf(CONDITION, i.condition)) : "";
    case "rarity": return i.rarity ? t(labelOf([...RARITY, ...OLD_RARITY], i.rarity)) : "";
    case "country": return i.country;
    case "year": return i.year;
    case "maker": return i.maker;
    case "series": return i.series;
    case "catalogue": return i.catalogueRef;
    case "keptAt": return i.keptAt;
    case "notes": return i.notes;
    default: return "";
  }
}
/** Long text cut to one line (the whole text on hover); short values never wrap. */
const WIDE = new Set(["notes"]), MEDIUM = new Set(["category", "area", "maker", "series", "keptAt"]);
const RAW = new Set(["category", "area", "maker", "series", "catalogue", "keptAt", "notes"]);
const keep = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k) ?? ""; localStorage.setItem(k, v); } catch { /* not kept */ } return v ?? ""; };

export default function CollectionView({ id }: { id: string }) {
  const { go } = useNav();
  const [d, setD] = useState<Data | null>(null), [error, setError] = useState("");
  const [all, setAll] = useState<Collection[]>([]);
  const [q, setQ] = useState(""), [sort, setSort] = useState(() => keep("mycollections.sort") || "acquired");
  const [mode, setMode] = useState<"grid" | "list" | "albums">(() => { const m = keep("mycollections.mode"); return m === "list" || m === "albums" ? m : "grid"; });
  // albums (1.20.7): the maker or issuer opened, then the series opened; null = not opened
  const [at, setAt] = useState<Place>({ maker: null, series: null });
  useEffect(() => { setAt({ maker: null, series: null }); }, [id]);
  const [wish, setWish] = useState(false);
  // the country filter (1.21.0): "" = all countries, NO_COUNTRY = items without one; for this visit
  const [country, setCountry] = useState("");
  useEffect(() => { setCountry(""); }, [id]);
  const lang = useLang();
  // grouped by series or edition (1.7.0): on unless turned off; a series' header folds it away for this visit
  const [bySeries, setBySeries] = useState(() => keep("mycollections.series") !== "0");
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const fold = (k: string) => setFolded((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const [open, setOpen] = useState<Item | "new" | null>(null);
  // a new item for an empty place of a series (1.28.0)
  const [start, setStart] = useState<Partial<Item>>();
  // what the item was opened from, in the order shown: the item viewer goes to the next one in it (1.23.0)
  const [openList, setOpenList] = useState<Item[]>([]);
  const show = (i: Item, list: Item[]) => { setOpenList(list); setOpen(i); };
  const [editing, setEditing] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const load = useCallback(async () => {
    const p = new URLSearchParams({ sort: sort === "country" ? "name" : sort, ...(wish ? { wishlist: "1" } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
    try { setD(await api<Data>("GET", `/api/collections/${encodeURIComponent(id)}/items?${p}`)); } catch (e) { setError(e instanceof ApiError ? e.message : t("Something went wrong.")); }
  }, [id, sort, wish, q]);
  useEffect(() => { const h = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(h); }, [load, q]);
  useEffect(() => { listCollections().then(setAll, () => {}); }, []);
  useCrumbs([{ label: d?.collection.name ?? "…" }], [d?.collection.name]);
  const changed = () => { void load(); collectionsChanged(); listCollections().then(setAll, () => {}); };
  if (error && !d) return <EmptyState icon={Package} title={t("This collection isn't there")} action={<Button onClick={() => go("collections")}>{t("Your collections")}</Button>}>{error}</EmptyState>;
  if (!d) return <Loading />;
  const c = all.find((x) => x.id === id);
  const counts = countryCounts(d.items, lang);
  // a country no longer in the list (its last item moved or the search changed) shows everything again
  const picked = country === NO_COUNTRY ? (counts.none ? country : "") : counts.countries.some((x) => x.key === country) ? country : "";
  const filtered = inCountry(d.items, picked, lang);
  const items = sort === "country" ? sortByCountry(filtered, lang) : filtered;
  const shown = { ...d, items };
  return <>
    <PageHeader title={<span translate="no">{d.collection.name}</span>}
      description={c ? [plural(c.owned, "{n} item", "{n} items"), c.wished ? t("{n} on your wishlist", { n: c.wished }) : "", c.spentCents ? t("bought for {x}", { x: euros(c.spentCents) }) : ""].filter(Boolean).join(" · ") : undefined}
      action={<div className="flex flex-wrap items-center gap-2">
        <div className="segmented" role="group" aria-label={t("View")}>
          <button type="button" aria-pressed={mode === "grid"} title={t("Photos")} onClick={() => { setMode("grid"); keep("mycollections.mode", "grid"); }}><LayoutGrid className="size-4" /></button>
          <button type="button" aria-pressed={mode === "list"} title={t("List")} onClick={() => { setMode("list"); keep("mycollections.mode", "list"); }}><List className="size-4" /></button>
          <button type="button" aria-pressed={mode === "albums"} title={t("Albums")} onClick={() => { setMode("albums"); keep("mycollections.mode", "albums"); }}><Album className="size-4" /></button>
        </div>
        {mode === "list" && <Button variant="outline" onClick={() => setColumnsOpen(true)}><Columns3 />{t("Columns")}</Button>}
        <Button onClick={() => setOpen("new")}><Plus />{wish ? t("Add to the wishlist") : t("Add an item")}</Button>
      </div>} />
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="segmented" role="group" aria-label={t("Show")}>
          <button type="button" aria-pressed={!wish} onClick={() => setWish(false)}>{t("I have")}</button>
          <button type="button" aria-pressed={wish} onClick={() => setWish(true)}><Heart className="mr-1.5 size-4" />{t("Wishlist")}</button>
        </div>
        <div className="relative min-w-48 flex-1 max-sm:order-first max-sm:basis-full"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search this collection…")} aria-label={t("Search")} /></div>
        <NativeSelect value={sort} onChange={(e) => { setSort(e.target.value); keep("mycollections.sort", e.target.value); }} aria-label={t("Order")}>
          <NativeSelectOption value="acquired">{t("By date got")}</NativeSelectOption>
          <NativeSelectOption value="newest">{t("Last added first")}</NativeSelectOption><NativeSelectOption value="oldest">{t("First added first")}</NativeSelectOption>
          <NativeSelectOption value="name">{t("By name")}</NativeSelectOption><NativeSelectOption value="country">{t("By country")}</NativeSelectOption>
        </NativeSelect>
        {(counts.countries.length > 0 || picked) && <SearchSelect className="w-auto max-w-64" options={[{ value: "", label: t("All countries"), hint: String(d.items.length) },
            ...counts.countries.map((x) => ({ value: x.key, label: x.label, hint: String(x.count), icon: x.code ? <Flag code={x.code} name={x.label} size="sm" /> : <span className="inline-block h-3 w-[18px] shrink-0" aria-hidden="true" /> })),
            ...(counts.none ? [{ value: NO_COUNTRY, label: t("No country"), hint: String(counts.none), icon: <span className="inline-block h-3 w-[18px] shrink-0" aria-hidden="true" /> }] : [])]}
          value={[picked]} onChange={(v) => setCountry(v[0] ?? "")} placeholder="All countries" searchPlaceholder="Search countries…" />}
        {mode !== "albums" && <Button variant="outline" aria-pressed={bySeries} className={cn(bySeries && "bg-secondary")} title={t("Items of the same series or edition together")}
          onClick={() => { setBySeries(!bySeries); keep("mycollections.series", bySeries ? "0" : "1"); }}><Layers />{t("Group by series")}</Button>}
      </div>
      {!items.length ? <EmptyState icon={wish ? Heart : Package} title={q || picked ? t("Nothing matches") : wish ? t("Nothing on the wishlist yet") : t("No items yet")}
          action={!q && !picked ? <Button onClick={() => setOpen("new")}><Plus />{wish ? t("Add to the wishlist") : t("Add an item")}</Button> : undefined}>
          {wish ? t("Keep track of what you're still looking for, with a photo.") : t("Add the first one with a photo; the AI can suggest its description.")}</EmptyState>
        : mode === "albums" ? <Albums items={items} infos={d.series} whole={!wish && !q && !picked} collectionId={id} kind={kindOf(d.collection)} onChanged={changed} onAdd={(x) => { setStart(x); setOpen("new"); }} at={at} setAt={setAt} onOpen={show} />
        : (() => {
          const series = bySeries ? seriesGroups(items) : [];
          const grouped = series.some((g) => g.key);
          const inOrder = grouped ? series.flatMap((g) => (folded.has(g.key) ? [] : g.items)) : items;
          if (mode === "list") return <ItemTable d={shown} groups={grouped ? series : null} folded={folded} onFold={fold} onOpen={(i) => show(i, inOrder)} />;
          if (!grouped) return <PhotoGrid groups={sort === "country" ? countryGroups(items, lang, t("No country")).map((g) => ({ ...g, icon: g.code ? <Flag code={g.code} name={g.label} size="sm" /> : undefined }))
            : groupItems(items, sort, monthText, t("No date")).map((g) => ({ ...g, mark: g.items[0]!.acquiredOn.slice(0, 4) }))} onOpen={show} />;
          return <div className="flex flex-col gap-3">{series.map((g) => <section key={g.key || "alone"} className="flex flex-col gap-2">
            <SeriesHeader g={g} open={!folded.has(g.key)} onFold={() => fold(g.key)} />
            {!folded.has(g.key) && <PhotoGrid groups={[{ label: "", items: g.items }]} onOpen={(i) => show(i, inOrder)} />}
          </section>)}</div>;
        })()}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4 text-sm">
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}><Pencil />{t("Edit collection")}</Button>
        <ConfirmButton confirmText={t("Delete the collection and all its items?")} onConfirm={async () => {
          try { await api("DELETE", `/api/collections/${encodeURIComponent(id)}`); collectionsChanged(); notify(t("Collection deleted")); go("collections"); } catch (err) { if (!(err instanceof ApiError && err.code === "reauth_cancelled")) notify(err instanceof ApiError ? err.message : t("Something went wrong."), true); }
        }}><Trash2 />{t("Delete collection")}</ConfirmButton>
      </div>
    </div>
    {open && <ItemDialog item={open === "new" ? null : open} list={openList} collectionId={id} collections={all} fields={d.collection.fields} wishlist={wish} start={open === "new" ? start : undefined} series={d.series} onClose={() => { setOpen(null); setStart(undefined); }} onSaved={changed} />}
    {editing && <CollectionDialog collection={d.collection} onClose={() => setEditing(false)} onSaved={changed} />}
    {columnsOpen && <ColumnsDialog collection={d.collection} onClose={() => setColumnsOpen(false)} onChanged={(c) => setD((x) => (x ? { ...x, collection: c } : x))} />}
  </>;
}

type AlbumsProps = { items: Item[]; infos: SeriesInfo[]; /** every item you have is here (no search or filter) */ whole: boolean; collectionId: string; kind: Kind; onChanged: () => void; onAdd: (x: Partial<Item>) => void; at: Place; setAt: (x: Place) => void; onOpen: (i: Item, list: Item[]) => void };
/** Albums by maker and series, or by area (1.30.0) where the items have one: lanyards, pins, and any with an area filled in. */
function Albums(p: AlbumsProps) {
  const key = `mycollections.albums.${p.collectionId}`, some = p.items.some((i) => i.area);
  const [by, setBy] = useState(() => keep(key));
  if (!KINDS[p.kind].area && !some) return <MakerAlbums {...p} />;
  const area = by ? by === "area" : some, pick = (v: string) => { setBy(v); keep(key, v); p.setAt({ maker: null, series: null }); };
  return <div className="flex flex-col gap-3">
    <div className="segmented self-start" role="group" aria-label={t("Albums")}>
      <button type="button" aria-pressed={!area} onClick={() => pick("maker")}>{t("By maker")}</button>
      <button type="button" aria-pressed={area} onClick={() => pick("area")}>{t("By area")}</button></div>
    {area ? <AreaAlbums {...p} /> : <MakerAlbums {...p} />}</div>;
}
/** An album per area; inside one, its items framed, each with its maker. */
function AreaAlbums({ items, whole, at, setAt, onAdd, onOpen }: AlbumsProps) {
  const list = areaAlbums(items, t, locale()), open = at.area === undefined || at.area === null ? undefined : list.find((a) => a.key === at.area);
  const name = (a: { key: string; label: string }) => (a.key ? a.label : t("No area yet"));
  if (!open) return <AlbumGrid>{list.map((a) => <AlbumCard key={a.key || "none"} label={name(a)} muted={!a.key} items={a.items} valueCents={a.valueCents} onOpen={() => setAt({ maker: null, series: null, area: a.key })} />)}</AlbumGrid>;
  return <div className="flex flex-col gap-3">
    <nav aria-label={t("Albums")} className="flex min-w-0 items-center gap-1 text-sm">
      <button type="button" onClick={() => setAt({ maker: null, series: null })} className="text-muted-foreground hover:text-foreground">{t("All areas")}</button><ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate font-medium" translate="no">{name(open)}</span><span className="ml-auto shrink-0 text-muted-foreground tabular-nums">{plural(open.items.length, "{n} item", "{n} items")}</span></nav>
    <Frames places={open.items.map((item) => ({ no: null, item }))} onOpen={(i) => onOpen(i, open.items)} sub={(i) => i.maker} more={whole && !!open.key} onAdd={() => onAdd({ area: open.items[0]!.area })} /></div>;
}

/**
 * Albums (1.20.7): the collection by maker or issuer (the organisation), each holding an album per series and one for
 * the items in no series; inside a series, its items. With one maker only (or none), its series show straight away;
 * a maker whose items have no series opens on its items. A path above says where you are and goes back.
 */
function MakerAlbums({ items, infos, whole, collectionId, kind, onChanged, onAdd, at, setAt, onOpen }: AlbumsProps) {
  const makers = makerAlbums(items, locale());
  const [editing, setEditing] = useState(false);
  const single = makers.length <= 1;
  const maker = single ? makers[0] : makers.find((m) => m.key === at.maker);
  const makerName = (k: string, label: string) => (k ? label : t("No maker or issuer"));
  const seriesName = (k: string, label: string) => (k ? label : t("Not in a series"));
  const crumbs: [string, (() => void) | null][] = [];
  if (!single) crumbs.push([t("All makers"), maker ? () => setAt({ maker: null, series: null }) : null]);
  const onlyLoose = !!maker && maker.series.length === 1 && !maker.series[0]!.key;
  const series = maker && !onlyLoose ? maker.series.find((g) => g.key === at.series) : undefined;
  if (maker && !single) crumbs.push([makerName(maker.key, maker.label), series ? () => setAt({ maker: maker.key, series: null }) : null]);
  if (maker && single && series) crumbs.push([maker.key ? maker.label : t("All series"), () => setAt({ maker: null, series: null })]);
  if (series) crumbs.push([seriesName(series.key, series.label), null]);
  const path = crumbs.length > 1 && <nav aria-label={t("Albums")} className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
    {crumbs.map(([label, go], n) => <span key={n} className="flex min-w-0 items-center gap-1">
      {n > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
      {go ? <button type="button" onClick={go} className="truncate text-muted-foreground hover:text-foreground" translate="no">{label}</button>
        : <span className="truncate font-medium" translate="no">{label}</span>}</span>)}
  </nav>;
  // inside a series: its catalogue sheet (1.28.0)
  if (maker && series?.key) {
    const info = infos.find((x) => x.maker === maker.key && x.series === series.key), seriesKind = kind !== "other" ? kind : kindOf(undefined, series.items[0]!.category), one = (k: "country" | "category" | "area") => (series.items.every((i) => i[k] === series.items[0]![k]) ? series.items[0]![k] : "");
    return <div className="flex flex-col gap-3">{path}
      <SeriesSheet name={series.label} maker={maker.label} items={series.items} valueCents={series.valueCents} info={info} kind={seriesKind} whole={whole} onOpen={onOpen} onEdit={() => setEditing(true)}
        onAdd={(seriesNo) => onAdd({ maker: maker.label, series: series.label, seriesNo, country: one("country"), category: one("category"), area: one("area") })} />
      {editing && <SeriesDialog collectionId={collectionId} name={series.label} maker={maker.label} info={info} kind={seriesKind} onClose={() => setEditing(false)} onSaved={(n, m) => { setAt({ maker: seriesKey(m), series: seriesKey(n) }); onChanged(); }} />}
    </div>;
  }
  // the items in no series, or a maker with no series at all: the items
  if (series || onlyLoose) return <div className="flex flex-col gap-3">{path}
    <PhotoGrid groups={[{ label: "", items: (series ?? maker!.series[0]!).items }]} onOpen={onOpen} /></div>;
  // a maker opened (or the only one): its series as albums
  if (maker) return <div className="flex flex-col gap-3">{path}<AlbumGrid>
    {maker.series.map((g) => <AlbumCard key={g.key || "loose"} label={seriesName(g.key, g.label)} muted={!g.key} items={g.items} valueCents={g.valueCents} onOpen={() => setAt({ maker: maker.key, series: g.key })} />)}
  </AlbumGrid></div>;
  // every maker as an album
  return <AlbumGrid>{makers.map((m) => { const n = m.series.filter((g) => g.key).length;
    return <AlbumCard key={m.key || "none"} label={makerName(m.key, m.label)} muted={!m.key} items={m.items} valueCents={m.valueCents}
      extra={n ? plural(n, "{n} series", "{n} series") : ""} onOpen={() => setAt({ maker: m.key, series: null })} />; })}</AlbumGrid>;
}

/** A series' header: its name, how many items and their estimated value together; a press folds it. */
function SeriesHeader({ g, open, onFold }: { g: SeriesGroup<Item>; open: boolean; onFold: () => void }) {
  return <button type="button" onClick={onFold} aria-expanded={open} className="flex w-full items-center gap-2 rounded-md py-1 text-left text-sm font-medium hover:text-foreground/80">
    <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
    <span className="truncate" translate={g.key ? "no" : undefined}>{g.key ? g.label : t("Not in a series")}</span>
    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-normal whitespace-nowrap text-muted-foreground tabular-nums">{plural(g.items.length, "{n} item", "{n} items")}</span>
    {g.valueCents !== null && <span className="ml-auto shrink-0 text-xs font-normal whitespace-nowrap text-muted-foreground tabular-nums">{t("worth about {x}", { x: euros(g.valueCents) })}</span>}
  </button>;
}

/**
 * The list: photo and name, then the chosen columns topic by topic (What it is, Origin, Condition and value, How
 * you got it, Your fields, Storage and notes). With columns from two or more topics, a heading row names each
 * topic over its columns, and a thin line separates the topics in every row. Numbers line up on the right.
 */
function ItemTable({ d, groups, folded, onFold, onOpen }: { d: Data; groups: SeriesGroup<Item>[] | null; folded: Set<string>; onFold: (k: string) => void; onOpen: (i: Item) => void }) {
  const cols = groupedColumns(d.collection.columns);
  const spans: { id: string; title: string; n: number }[] = [];
  for (const k of cols) { const g = groupOf(k), last = spans.at(-1); if (last?.id === g) last.n++; else spans.push({ id: g, title: GROUPS.find((x) => x.id === g)!.title, n: 1 }); }
  const starts = new Set(cols.filter((k, n) => n === 0 || groupOf(cols[n - 1]!) !== groupOf(k)));
  const headed = spans.length >= 2;
  const label = (k: string) => (k.startsWith("f:") ? d.collection.fields.find((f) => `f:${f.id}` === k)?.name : t(BUILTIN_COLUMNS.find(([x]) => x === k)?.[1] ?? k));
  const edge = (k: string) => headed && starts.has(k) && "border-l";
  return <div className="overflow-x-auto rounded-lg border bg-card"><Table>
    <TableHeader className="bg-container-inset">
      {headed && <TableRow className="hover:bg-transparent">
        <TableHead colSpan={2} className="h-8" />
        {spans.map((g, n) => <TableHead key={`${g.id}${n}`} colSpan={g.n} className="h-8 border-l text-[11px] font-semibold tracking-wide text-foreground/80">{t(g.title)}</TableHead>)}
      </TableRow>}
      <TableRow className="hover:bg-transparent"><TableHead className="w-14 min-w-14" /><TableHead>{t("Name")}</TableHead>
        {cols.map((k) => <TableHead key={k} className={cn(NUMERIC_COLUMNS.has(k) && "text-right", edge(k))} translate={k.startsWith("f:") ? "no" : undefined}>{label(k)}</TableHead>)}</TableRow>
    </TableHeader>
    <TableBody>{(groups ?? [{ key: "", label: "", items: d.items, valueCents: null }]).flatMap((g) => [
      ...(groups ? [<TableRow key={`series:${g.key}`} className="bg-container-inset/60 hover:bg-container-inset/60"><TableCell colSpan={2 + cols.length} className="py-1.5">
        <div className="sticky left-2 w-fit max-w-[calc(100vw-4rem)] min-w-72"><SeriesHeader g={g} open={!folded.has(g.key)} onFold={() => onFold(g.key)} /></div></TableCell></TableRow>] : []),
      ...(folded.has(g.key) && groups ? [] : g.items.map((i) => <TableRow key={i.id} className="cursor-pointer" onClick={() => onOpen(i)}>
      {/* a wide table must not squeeze the photo away (an image's max-width is 100% of its cell) */}
      <TableCell className="w-14 min-w-14">{i.photos[0] ? <img src={photoUrl(i.photos[0])} alt="" loading="lazy" className="size-9 max-w-none rounded-md object-cover" /> : <span className="flex size-9 items-center justify-center rounded-md bg-muted"><Package className="size-4 text-muted-foreground" /></span>}</TableCell>
      <TableCell className="max-w-72 min-w-40 truncate font-medium" translate="no" title={i.name}>{i.name}</TableCell>
      {cols.map((k) => { const v = cellOf(i, k);
        return <TableCell key={k} className={cn(NUMERIC_COLUMNS.has(k) ? "text-right tabular-nums" : "text-muted-foreground", NOWRAP_COLUMNS.has(k) && "tabular-nums", WIDE.has(k) && "max-w-72 truncate", (MEDIUM.has(k) || k.startsWith("f:")) && "max-w-56 truncate", edge(k))}
          translate={RAW.has(k) || k.startsWith("f:") ? "no" : undefined} title={WIDE.has(k) || MEDIUM.has(k) || k.startsWith("f:") ? v : undefined}>{k === "country" && v ? <PlaceText value={v} /> : v}</TableCell>; })}
    </TableRow>))])}</TableBody></Table></div>;
}
