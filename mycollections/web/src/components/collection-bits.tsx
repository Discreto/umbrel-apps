/** Pieces shared by the screens: a collection's cover, an item card, and the side panel. */
import { Copy, FolderOpen, Heart, Package, Plus } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { requestAdd } from "@/components/kit/app-shell";
import { Button } from "@/components/ui/button";
import { listCollections, euros, photoUrl, type Collection, type Item } from "@/lib/collections";
import { plural, t } from "@/lib/i18n";
import { justify, learnShape, shapeOf, useShapes } from "@/lib/photo-shape";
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

/**
 * One item in the grid (1.23.0, like MyGallery): its first photo in its own shape, no text under it; the name on hover
 * and for screen readers. The photo's shape is learnt as it loads (lib/photo-shape.ts).
 */
export function PhotoTile({ i, onOpen, sub, width }: { i: Item; onOpen: () => void; sub?: string; width: number }) {
  const cover = i.photos[0];
  return <button type="button" onClick={onOpen} title={[i.name, sub].filter(Boolean).join(" · ")} aria-label={i.name} style={{ width }}
    className="group relative shrink-0 overflow-hidden bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
    {cover ? <img src={photoUrl(cover)} alt="" loading="lazy" decoding="async" onLoad={(e) => learnShape(cover, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
        className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
      : <span className="flex size-full flex-col items-center justify-center gap-1.5 p-2 text-center text-muted-foreground"><Package className="size-6" /><span className="line-clamp-2 text-xs" translate="no">{i.name}</span></span>}
    {i.photos.length > 1 && <span className="absolute top-1.5 right-1.5 flex items-center gap-0.5 text-xs font-medium text-white tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,.8)]">{i.photos.length}<Copy className="size-3.5" /></span>}
    {(i.quantity ?? 1) > 1 && <span className="absolute right-1.5 bottom-1.5 text-xs font-medium text-white tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,.8)] transition-opacity group-hover:opacity-0" title={t("Quantity")}>×{i.quantity}</span>}
    {i.wishlist && <span className="absolute top-1.5 left-1.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.8)]"><Heart className="size-4 fill-rose-500 text-rose-500" /></span>}
    {cover && <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pt-6 pb-1.5 text-left text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" translate="no">
      <span className="line-clamp-2">{i.name}</span>{sub && <span className="block truncate font-normal opacity-80">{sub}</span>}</span>}
  </button>;
}

/** The width of an element, kept up to date as it changes. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

type Group = { label: string; items: Item[]; icon?: ReactNode; mark?: string };

/**
 * Items grouped under a heading (e.g. by month or country), like MyGallery's timeline (1.23.0): photos in their own
 * shapes in justified rows, and with several groups a scrubber on the right to jump between them. `onOpen` also gets
 * every item shown, in order, so the item viewer can go to the next one.
 */
export function PhotoGrid({ groups, onOpen, sub }: { groups: Group[]; onOpen: (i: Item, list: Item[]) => void; sub?: (i: Item) => string | undefined }) {
  useShapes();
  const [box, width] = useWidth<HTMLDivElement>();
  const target = width < 640 ? 110 : width < 1100 ? 180 : 220, gap = 4;
  const all = groups.flatMap((g) => g.items);
  const ratio = (i: Item) => shapeOf(i.photos[0]) ?? 1;
  const jumps = groups.length > 2 && groups.every((g) => g.label);
  const base = useId();
  return <div className="flex gap-2">
    <div ref={box} className="flex min-w-0 flex-1 flex-col gap-5">{width > 0 && groups.map((g, n) => <section key={g.label || "all"} id={`${base}-${n}`} className="flex scroll-mt-20 flex-col gap-2">
      {g.label && <h3 className="flex items-center gap-1.5 text-sm font-medium">{g.icon}<span>{g.label}</span> <span className="font-normal text-muted-foreground tabular-nums">{g.items.length}</span></h3>}
      <div className="flex flex-col overflow-hidden rounded-lg" style={{ gap }}>
        {justify(g.items, ratio, width, target, gap).map((r, ri) => <div key={ri} className="flex" style={{ gap, height: r.h }}>
          {r.items.map(({ x, w }) => <PhotoTile key={x.id} i={x} width={w} onOpen={() => onOpen(x, all)} sub={sub?.(x)} />)}</div>)}
      </div>
    </section>)}</div>
    {jumps && <Scrubber base={base} groups={groups.map((g) => ({ label: g.label, count: g.items.length, mark: g.mark }))} />}
  </div>;
}

/**
 * The scrubber on the right edge (like MyGallery's): each group a share of its height by how many items it has, the
 * years (or other marks) along it. Point, tap or drag to jump to a group; the group under the pointer shows beside it.
 */
function Scrubber({ base, groups }: { base: string; groups: { label: string; count: number; mark?: string }[] }) {
  const bar = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ y: number; n: number } | null>(null);
  const [at, setAt] = useState(0);
  const total = groups.reduce((a, g) => a + g.count, 0);
  // where each group starts along the bar, 0..1 (a group gets at least a sliver)
  const weights = groups.map((g) => Math.max(g.count, total / 200));
  const sumW = weights.reduce((a, b) => a + b, 0);
  const starts: number[] = [];
  weights.reduce((acc, w) => { starts.push(acc / sumW); return acc + w; }, 0);
  const groupAt = (clientY: number) => {
    const r = bar.current!.getBoundingClientRect();
    const f = Math.min(0.9999, Math.max(0, (clientY - r.top) / r.height));
    let n = 0;
    while (n + 1 < starts.length && starts[n + 1]! <= f) n++;
    return { y: clientY - r.top, n };
  };
  const show = (n: number) => { setAt(n); document.getElementById(`${base}-${n}`)?.scrollIntoView({ block: "start" }); };
  const jump = (clientY: number) => { const h = groupAt(clientY); setHover(h); show(h.n); };
  const marks = groups.map((g, n) => ({ m: g.mark, at: starts[n]! })).filter((x, n, a) => x.m && (n === 0 || a[n - 1]!.m !== x.m));
  return <div className="w-8 shrink-0"><div ref={bar} role="slider" aria-label={t("Jump to a group")} aria-valuemin={0} aria-valuemax={groups.length - 1} aria-valuenow={at}
    aria-valuetext={groups[at]?.label} tabIndex={0}
    className="sticky top-[calc(5rem+env(safe-area-inset-top))] h-[calc(100dvh-11.5rem-env(safe-area-inset-bottom)-env(safe-area-inset-top))] cursor-ns-resize touch-none select-none lg:top-4 lg:h-[calc(100dvh-7rem)]"
    onKeyDown={(e) => { const d = e.key === "ArrowDown" || e.key === "PageDown" ? 1 : e.key === "ArrowUp" || e.key === "PageUp" ? -1 : 0; if (d) { e.preventDefault(); show(Math.min(groups.length - 1, Math.max(0, at + d))); } }}
    onPointerMove={(e) => { if (e.buttons) jump(e.clientY); else if (e.pointerType === "mouse") setHover(groupAt(e.clientY)); }}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); jump(e.clientY); }}
    onPointerUp={(e) => { if (e.pointerType !== "mouse") setTimeout(() => setHover(null), 800); }}
    onPointerLeave={() => setHover(null)}>
    <span className="absolute inset-y-0 right-3.5 w-px bg-border" />
    {groups.map((g, n) => <span key={n} className="absolute right-3 size-[3px] rounded-full bg-muted-foreground/50" style={{ top: `${starts[n]! * 100}%` }} />)}
    {marks.map((x) => <span key={`${x.m}-${x.at}`} className="absolute right-0 -translate-y-1/2 rounded bg-background px-0.5 text-[10px] leading-none font-medium text-muted-foreground tabular-nums" style={{ top: `${x.at * 100}%` }}>{x.m}</span>)}
    {hover && <span className="pointer-events-none absolute right-9 z-10 -translate-y-1/2 rounded-md bg-popover px-2 py-1 text-xs font-medium whitespace-nowrap shadow-md" style={{ top: hover.y }}>{groups[hover.n]!.label}</span>}
  </div></div>;
}

/**
 * An album (1.20.7): a maker's or a series' items behind one cover, the first four photos as a mosaic, its name, how
 * many items and, when known, their value together. A press opens it.
 */
export function AlbumCard({ label, items, valueCents, extra, onOpen, muted }: { label: string; items: Item[]; valueCents: number | null; extra?: string; onOpen: () => void; muted?: boolean }) {
  const covers = items.filter((i) => i.photos[0]).slice(0, 4);
  return <button type="button" onClick={onOpen} title={label} className="group flex min-w-0 flex-col gap-1.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <span className={cn("grid aspect-square w-full gap-0.5 overflow-hidden rounded-lg bg-muted ring-1 ring-border", covers.length > 2 ? "grid-cols-2 grid-rows-2" : covers.length === 2 ? "grid-cols-2" : "grid-cols-1")}>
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

