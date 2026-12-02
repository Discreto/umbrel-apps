/** One collection: its items as photo cards (or the wishlist part), search, tags, order, and add / edit. */
import { Columns3, Heart, LayoutGrid, List, Package, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { ColumnsDialog } from "@/components/columns-dialog";
import { useCallback, useEffect, useState } from "react";
import { ConfirmButton, EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { ItemCard } from "@/components/collection-bits";
import { ItemDialog } from "@/components/item-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, ApiError } from "@/lib/api";
import { BUILTIN_COLUMNS, CONDITION, HOW, NUMERIC_COLUMNS, RARITY, collectionsChanged, euros, labelOf, listCollections, photoUrl, type Collection, type CollectionInfo, type Item } from "@/lib/collections";
import { useCrumbs } from "@/lib/crumbs";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Data = { collection: CollectionInfo; items: Item[]; tags: { tag: string; count: number }[] };

/** One cell of the list, for a built-in column or one of the collection's own fields ("f:<id>"). */
function cellOf(i: Item, key: string): string {
  if (key.startsWith("f:")) return i.extra[key.slice(2)] ?? "";
  switch (key) {
    case "tags": return i.tags.join(", ");
    case "acquiredOn": return i.acquiredOn;
    case "how": return i.how ? t(labelOf(HOW, i.how)) : "";
    case "price": return euros(i.priceCents);
    case "value": return euros(i.valueCents);
    case "condition": return i.condition ? t(labelOf(CONDITION, i.condition)) : "";
    case "rarity": return i.rarity ? t(labelOf(RARITY, i.rarity)) : "";
    case "keptAt": return i.keptAt;
    case "description": return i.description;
    case "notes": return i.notes;
    default: return "";
  }
}
const keep = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k) ?? ""; localStorage.setItem(k, v); } catch { /* not kept */ } return v ?? ""; };

export default function CollectionView({ id }: { id: string }) {
  const { go } = useNav();
  const [d, setD] = useState<Data | null>(null), [error, setError] = useState("");
  const [all, setAll] = useState<Collection[]>([]);
  const [q, setQ] = useState(""), [tag, setTag] = useState(""), [sort, setSort] = useState(() => keep("mycollections.sort") || "newest");
  const [mode, setMode] = useState<"grid" | "list">(() => (keep("mycollections.mode") === "list" ? "list" : "grid"));
  const [wish, setWish] = useState(false);
  const [open, setOpen] = useState<Item | "new" | null>(null);
  const [renaming, setRenaming] = useState(false), [newName, setNewName] = useState("");
  const [columnsOpen, setColumnsOpen] = useState(false);
  const load = useCallback(async () => {
    const p = new URLSearchParams({ sort, ...(wish ? { wishlist: "1" } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(tag ? { tag } : {}) });
    try { setD(await api<Data>("GET", `/api/collections/${encodeURIComponent(id)}/items?${p}`)); } catch (e) { setError(e instanceof ApiError ? e.message : t("Something went wrong.")); }
  }, [id, sort, wish, q, tag]);
  useEffect(() => { const h = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(h); }, [load, q]);
  useEffect(() => { listCollections().then(setAll, () => {}); }, []);
  useCrumbs([{ label: d?.collection.name ?? "…" }], [d?.collection.name]);
  const changed = () => { void load(); collectionsChanged(); };
  if (error && !d) return <EmptyState icon={Package} title={t("This collection isn't there")} action={<Button onClick={() => go("collections")}>{t("Your collections")}</Button>}>{error}</EmptyState>;
  if (!d) return <Loading />;
  const c = all.find((x) => x.id === id);
  return <>
    <PageHeader title={<span translate="no">{d.collection.name}</span>}
      description={c ? [plural(c.owned, "{n} item", "{n} items"), c.wished ? t("{n} on your wishlist", { n: c.wished }) : "", c.spentCents ? t("bought for {x}", { x: euros(c.spentCents) }) : ""].filter(Boolean).join(" · ") : undefined}
      action={<div className="flex flex-wrap items-center gap-2">
        <div className="segmented" role="group" aria-label={t("View")}>
          <button type="button" aria-pressed={mode === "grid"} title={t("Photos")} onClick={() => { setMode("grid"); keep("mycollections.mode", "grid"); }}><LayoutGrid className="size-4" /></button>
          <button type="button" aria-pressed={mode === "list"} title={t("List")} onClick={() => { setMode("list"); keep("mycollections.mode", "list"); }}><List className="size-4" /></button>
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
        <div className="relative min-w-48 flex-1"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search this collection…")} aria-label={t("Search")} /></div>
        <NativeSelect value={sort} onChange={(e) => { setSort(e.target.value); keep("mycollections.sort", e.target.value); }} aria-label={t("Order")}>
          <NativeSelectOption value="newest">{t("Newest first")}</NativeSelectOption><NativeSelectOption value="oldest">{t("Oldest first")}</NativeSelectOption>
          <NativeSelectOption value="name">{t("By name")}</NativeSelectOption><NativeSelectOption value="acquired">{t("By date got")}</NativeSelectOption>
        </NativeSelect>
      </div>
      {d.tags.length > 0 && <div className="flex flex-wrap gap-1.5">{d.tags.map((x) => <button key={x.tag} type="button" onClick={() => setTag(tag === x.tag ? "" : x.tag)}
        className={cn("rounded-full px-2.5 py-0.5 text-xs shadow-border-xs", tag === x.tag ? "bg-foreground text-background" : "bg-card hover:bg-accent")} translate="no">{x.tag} <span className="opacity-60">{x.count}</span></button>)}</div>}
      {!d.items.length ? <EmptyState icon={wish ? Heart : Package} title={q || tag ? t("Nothing matches") : wish ? t("Nothing on the wishlist yet") : t("No items yet")}
          action={!q && !tag ? <Button onClick={() => setOpen("new")}><Plus />{wish ? t("Add to the wishlist") : t("Add an item")}</Button> : undefined}>
          {wish ? t("Keep track of what you're still looking for, with a photo.") : t("Add the first one with a photo; the AI can suggest its description.")}</EmptyState>
        : mode === "grid"
          ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">{d.items.map((i) => <ItemCard key={i.id} i={i} onOpen={() => setOpen(i)} />)}</div>
          : <div className="overflow-x-auto rounded-lg border bg-card"><Table>
            <TableHeader className="bg-container-inset"><TableRow><TableHead /><TableHead>{t("Name")}</TableHead>
              {d.collection.columns.map((k) => <TableHead key={k} className={cn("whitespace-nowrap", NUMERIC_COLUMNS.has(k) && "text-right")} translate={k.startsWith("f:") ? "no" : undefined}>
                {k.startsWith("f:") ? d.collection.fields.find((f) => `f:${f.id}` === k)?.name : t(BUILTIN_COLUMNS.find(([x]) => x === k)?.[1] ?? k)}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{d.items.map((i) => <TableRow key={i.id} className="cursor-pointer" onClick={() => setOpen(i)}>
              <TableCell className="w-12">{i.photos[0] ? <img src={photoUrl(i.photos[0])} alt="" loading="lazy" className="size-9 rounded-md object-cover" /> : <span className="flex size-9 items-center justify-center rounded-md bg-muted"><Package className="size-4 text-muted-foreground" /></span>}</TableCell>
              <TableCell className="font-medium" translate="no">{i.name}</TableCell>
              {d.collection.columns.map((k) => <TableCell key={k} className={cn(NUMERIC_COLUMNS.has(k) ? "text-right tabular-nums whitespace-nowrap" : "text-muted-foreground", (k === "description" || k === "notes") && "max-w-72 truncate")}
                translate={["tags", "keptAt", "description", "notes"].includes(k) || k.startsWith("f:") ? "no" : undefined} title={k === "description" || k === "notes" ? cellOf(i, k) : undefined}>{cellOf(i, k)}</TableCell>)}
            </TableRow>)}</TableBody></Table></div>}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4 text-sm">
        {renaming ? <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); try { await api("PATCH", `/api/collections/${encodeURIComponent(id)}`, { name: newName }); setRenaming(false); changed(); } catch (err) { notify(err instanceof ApiError ? err.message : t("Something went wrong."), true); } }}>
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} autoFocus aria-label={t("Collection name")} /><Button type="submit">{t("Save")}</Button><Button type="button" variant="ghost" onClick={() => setRenaming(false)}>{t("Cancel")}</Button></form>
          : <Button variant="ghost" size="sm" onClick={() => { setNewName(d.collection.name); setRenaming(true); }}><Pencil />{t("Rename")}</Button>}
        <ConfirmButton confirmText={t("Delete the collection and all its items?")} onConfirm={async () => {
          try { await api("DELETE", `/api/collections/${encodeURIComponent(id)}`); collectionsChanged(); notify(t("Collection deleted")); go("collections"); } catch (err) { if (!(err instanceof ApiError && err.code === "reauth_cancelled")) notify(err instanceof ApiError ? err.message : t("Something went wrong."), true); }
        }}><Trash2 />{t("Delete collection")}</ConfirmButton>
      </div>
    </div>
    {open && <ItemDialog item={open === "new" ? null : open} collectionId={id} collections={all} fields={d.collection.fields} wishlist={wish} onClose={() => setOpen(null)} onSaved={changed} />}
    {columnsOpen && <ColumnsDialog collection={d.collection} onClose={() => setColumnsOpen(false)} onChanged={(c) => setD((x) => (x ? { ...x, collection: c } : x))} />}
  </>;
}
