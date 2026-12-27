/** Pieces shared by the screens: a collection's cover, an item card, and the side panel. */
import { Copy, FolderOpen, Heart, Package, Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { requestAdd } from "@/components/kit/app-shell";
import { Button } from "@/components/ui/button";
import { listCollections, euros, photoUrl, type Collection, type Item } from "@/lib/collections";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";

const TINTS = ["#fec84b", "#f97066", "#53b1fd", "#7a5af8", "#12b76a", "#0ba5ec", "#f63d68", "#fdb022"];
const tint = (s: string) => TINTS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length]!;

/**
 * Three latest photos side by side; coloured tiles when there are fewer. `square`: each photo a square, cut the
 * same way as the item cards inside a collection (the overview); otherwise a strip of the given height (the panel).
 */
export function Cover({ c, className, square }: { c: Collection; className?: string; square?: boolean }) {
  const tiles = [0, 1, 2].map((n) => c.covers[n]);
  const cell = square ? "aspect-square" : "";
  return <div className={cn("grid grid-cols-3 gap-0.5 overflow-hidden", className)}>
    {tiles.map((p, n) => p ? <img key={n} src={photoUrl(p)} alt="" loading="lazy" className={cn("size-full bg-muted object-cover", cell)} />
      : <div key={n} className={cell} style={{ background: tint(c.name + n), opacity: 0.35 + n * 0.15 }} />)}
  </div>;
}

export function CollectionCard({ c }: { c: Collection }) {
  const { go } = useNav();
  return <button type="button" onClick={() => go(`collection/${c.id}`)} className="overflow-hidden rounded-xl bg-card text-left shadow-border-xs transition-shadow hover:shadow-md">
    <Cover c={c} square />
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <span className="min-w-0"><span className="block truncate font-medium" translate="no">{c.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{plural(c.owned, "{n} item", "{n} items")}{c.wished ? ` · ${t("{n} wished", { n: c.wished })}` : ""}</span></span>
      {c.spentCents > 0 && <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{euros(c.spentCents)}</span>}
    </div>
  </button>;
}

export function ItemCard({ i, onOpen, sub }: { i: Item; onOpen: () => void; sub?: string }) {
  const how = i.how ? t(i.how[0]!.toUpperCase() + i.how.slice(1)) : "";
  return <button type="button" onClick={onOpen} className="group flex flex-col overflow-hidden rounded-xl bg-card text-left shadow-border-xs transition-shadow hover:shadow-md">
    <div className="relative aspect-square bg-muted">
      {i.photos[0] ? <img src={photoUrl(i.photos[0])} alt="" loading="lazy" className="size-full object-cover" />
        : <div className="flex size-full items-center justify-center text-muted-foreground"><Package className="size-8" /></div>}
      {i.wishlist && <span className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full bg-card/90 text-rose-500 shadow-sm"><Heart className="size-4" /></span>}
      {(i.quantity ?? 1) > 1 && <span className="absolute bottom-2 left-2 rounded-full bg-black/55 px-1.5 text-xs text-white tabular-nums" title={t("Quantity")}>×{i.quantity}</span>}
      {i.photos.length > 1 && <span className="absolute right-2 bottom-2 rounded-full bg-black/55 px-1.5 text-xs text-white tabular-nums">{i.photos.length}</span>}
    </div>
    <div className="flex flex-col gap-0.5 px-3 py-2.5">
      <span className="line-clamp-2 text-sm leading-snug font-medium" translate="no">{i.name}</span>
      <span className="truncate text-xs text-muted-foreground">{sub ?? ([i.category, how, i.acquiredOn.slice(0, 4)].filter(Boolean).join(" · ") || " ")}</span>
    </div>
  </button>;
}

/** The side panel: every collection, and a button for a new one. */
export function CollectionsPanel({ onNavigate }: { onNavigate: () => void }) {
  const { go, view, id } = useNav();
  const [list, setList] = useState<Collection[] | null>(null);
  useEffect(() => {
    const load = () => listCollections().then(setList, () => setList([]));
    void load();
    window.addEventListener("collections-changed", load);
    return () => window.removeEventListener("collections-changed", load);
  }, []);
  const total = (list ?? []).reduce((a, c) => a + c.owned, 0);
  return <div className="flex flex-col gap-4">
    <div className="px-1"><div className="text-sm text-muted-foreground">{t("Your collections")}</div>
      <div className="text-2xl font-medium tabular-nums">{list ? `${list.length} · ${plural(total, "{n} item", "{n} items")}` : "…"}</div></div>
    <div className="flex flex-col gap-2.5">
      {(list ?? []).map((c) => <button key={c.id} type="button" onClick={() => { go(`collection/${c.id}`); onNavigate(); }}
        className={cn("overflow-hidden rounded-xl bg-card text-left shadow-border-xs hover:shadow-md", view === "collection" && id === c.id && "ring-2 ring-primary")}>
        <Cover c={c} square />
        <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm"><span className="truncate font-medium" translate="no">{c.name}</span><span className="text-muted-foreground tabular-nums">{c.owned}</span></div>
      </button>)}
    </div>
    <Button variant="outline" onClick={() => { go("collections"); onNavigate(); requestAdd(); }}><Plus />{t("New collection")}</Button>
  </div>;
}

/** One square photo in the grid, like a phone's gallery: no text under it; the name on hover and for screen readers. */
export function PhotoTile({ i, onOpen, sub }: { i: Item; onOpen: () => void; sub?: string }) {
  return <button type="button" onClick={onOpen} title={[i.name, sub].filter(Boolean).join(" · ")} aria-label={i.name}
    className="group relative aspect-square overflow-hidden bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
    {i.photos[0] ? <img src={photoUrl(i.photos[0])} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
      : <span className="flex size-full flex-col items-center justify-center gap-1.5 p-2 text-center text-muted-foreground"><Package className="size-6" /><span className="line-clamp-2 text-xs" translate="no">{i.name}</span></span>}
    {i.photos.length > 1 && <span className="absolute top-1.5 right-1.5 flex items-center gap-0.5 text-xs font-medium text-white tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,.8)]">{i.photos.length}<Copy className="size-3.5" /></span>}
    {(i.quantity ?? 1) > 1 && <span className="absolute right-1.5 bottom-1.5 text-xs font-medium text-white tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,.8)] transition-opacity group-hover:opacity-0" title={t("Quantity")}>×{i.quantity}</span>}
    {i.wishlist && <span className="absolute top-1.5 left-1.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.8)]"><Heart className="size-4 fill-rose-500 text-rose-500" /></span>}
    {i.photos[0] && <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pt-6 pb-1.5 text-left text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" translate="no">
      <span className="line-clamp-2">{i.name}</span>{sub && <span className="block truncate font-normal opacity-80">{sub}</span>}</span>}
  </button>;
}

/** Items grouped under a heading (e.g. by month), each group a tight grid of square photos. */
export function PhotoGrid({ groups, onOpen, sub }: { groups: { label: string; items: Item[]; icon?: ReactNode }[]; onOpen: (i: Item) => void; sub?: (i: Item) => string | undefined }) {
  return <div className="flex flex-col gap-4">{groups.map((g) => <section key={g.label || "all"} className="flex flex-col gap-2">
    {g.label && <h3 className="flex items-center gap-1.5 text-sm font-medium">{g.icon}<span>{g.label}</span> <span className="font-normal text-muted-foreground tabular-nums">{g.items.length}</span></h3>}
    <div className="grid grid-cols-3 gap-0.5 overflow-hidden rounded-lg sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8">
      {g.items.map((i) => <PhotoTile key={i.id} i={i} onOpen={() => onOpen(i)} sub={sub?.(i)} />)}</div>
  </section>)}</div>;
}

/**
 * An album (1.20.7): a maker's or a series' items behind one cover, the first four photos as a mosaic, its name, how
 * many items and, when known, their value together. A press opens it.
 */
export function AlbumCard({ label, items, valueCents, extra, onOpen, muted }: { label: string; items: Item[]; valueCents: number | null; extra?: string; onOpen: () => void; muted?: boolean }) {
  const covers = items.filter((i) => i.photos[0]).slice(0, 4);
  return <button type="button" onClick={onOpen} title={label} className="group flex min-w-0 flex-col gap-1.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <span className={cn("grid aspect-square w-full gap-0.5 overflow-hidden rounded-lg bg-muted ring-1 ring-border", covers.length > 1 ? "grid-cols-2 grid-rows-2" : "grid-cols-1")}>
      {covers.length ? covers.map((i, n) => <img key={i.id} src={photoUrl(i.photos[0]!)} alt="" loading="lazy"
          className={cn("size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]", covers.length === 3 && n === 0 && "row-span-2")} />)
        : <span className="flex size-full items-center justify-center text-muted-foreground"><FolderOpen className="size-8" /></span>}
    </span>
    <span className={cn("line-clamp-2 break-words text-sm font-medium", muted && "text-muted-foreground")} translate={muted ? undefined : "no"}>{label}</span>
    <span className="-mt-1 truncate text-xs text-muted-foreground tabular-nums">{[plural(items.length, "{n} item", "{n} items"), extra].filter(Boolean).join(" · ")}</span>
    {valueCents !== null && <span className="-mt-1 truncate text-xs text-muted-foreground tabular-nums">{t("worth about {x}", { x: euros(valueCents) })}</span>}
  </button>;
}
/** Albums side by side: two on a phone, more as the screen widens (each at least 10rem). */
export const AlbumGrid = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">{children}</div>;

