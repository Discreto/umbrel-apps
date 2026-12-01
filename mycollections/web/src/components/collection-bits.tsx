/** Pieces shared by the screens: a collection's cover, an item card, and the side panel. */
import { Heart, Package, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { listCollections, euros, photoUrl, type Collection, type Item } from "@/lib/collections";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";

const TINTS = ["#fec84b", "#f97066", "#53b1fd", "#7a5af8", "#12b76a", "#0ba5ec", "#f63d68", "#fdb022"];
const tint = (s: string) => TINTS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length]!;

/** Three latest photos side by side; coloured tiles when there are fewer. */
export function Cover({ c, className }: { c: Collection; className?: string }) {
  const tiles = [0, 1, 2].map((n) => c.covers[n]);
  return <div className={cn("grid grid-cols-3 gap-0.5 overflow-hidden", className)}>
    {tiles.map((p, n) => p ? <img key={n} src={photoUrl(p)} alt="" loading="lazy" className="size-full object-cover" />
      : <div key={n} style={{ background: tint(c.name + n), opacity: 0.35 + n * 0.15 }} />)}
  </div>;
}

export function CollectionCard({ c }: { c: Collection }) {
  const { go } = useNav();
  return <button type="button" onClick={() => go(`collection/${c.id}`)} className="overflow-hidden rounded-xl bg-card text-left shadow-border-xs transition-shadow hover:shadow-md">
    <Cover c={c} className="h-32" />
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
      {i.photos.length > 1 && <span className="absolute right-2 bottom-2 rounded-full bg-black/55 px-1.5 text-xs text-white tabular-nums">{i.photos.length}</span>}
    </div>
    <div className="flex flex-col gap-0.5 px-3 py-2.5">
      <span className="line-clamp-2 text-sm leading-snug font-medium" translate="no">{i.name}</span>
      <span className="truncate text-xs text-muted-foreground">{sub ?? ([i.tags[0], how, i.acquiredOn.slice(0, 4)].filter(Boolean).join(" · ") || " ")}</span>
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
    <div><div className="text-sm text-muted-foreground">{t("Your collections")}</div>
      <div className="text-2xl font-medium tabular-nums">{list ? `${list.length} · ${plural(total, "{n} item", "{n} items")}` : "…"}</div></div>
    <div className="flex flex-col gap-2.5">
      {(list ?? []).map((c) => <button key={c.id} type="button" onClick={() => { go(`collection/${c.id}`); onNavigate(); }}
        className={cn("overflow-hidden rounded-xl bg-card text-left shadow-border-xs hover:shadow-md", view === "collection" && id === c.id && "ring-2 ring-primary")}>
        <Cover c={c} className="h-16" />
        <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm"><span className="truncate font-medium" translate="no">{c.name}</span><span className="text-muted-foreground tabular-nums">{c.owned}</span></div>
      </button>)}
    </div>
    <Button variant="outline" onClick={() => { go("collections"); onNavigate(); window.dispatchEvent(new Event("new-collection")); }}><Plus />{t("New collection")}</Button>
  </div>;
}
