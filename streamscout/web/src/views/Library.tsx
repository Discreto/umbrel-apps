/**
 * Your lists. Watch list: what you saved for later, with "Watched" (moves it to Watched) and "Remove".
 * Watched: every movie and series you marked as watched, with "Not watched after all". Both can be searched
 * and filtered by kind; open a title to see where it streams.
 */
import { Bookmark, CircleCheck, Film, ListChecks, Search as SearchIcon, Tv, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { EmptyState, Loading, PageHeader, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { reloadLists, TmdbCredit } from "@/components/stream";
import { api, safeSrc } from "@/lib/api";
import { dateText } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { openInSearch } from "./Search";

interface Item { type: "movie" | "tv"; id: string; name: string; poster: string | null; year: string; ts: number }
interface Action { label: string; icon: React.ReactNode; run: () => Promise<void> }

function useLibrary() {
  const [data, setData] = useState<{ watched: Item[]; watchlist: Item[] } | null>(null);
  const load = () => api<{ watched: Item[]; watchlist: Item[] }>("api/library").then(setData, (e) => notify((e as Error).message, true));
  useEffect(() => { void load(); }, []);
  const after = async (msg: string) => { notify(msg); await Promise.all([load(), reloadLists()]); };
  return { data, after };
}

/** Search box and All / Movies / Series. */
function useFilter() {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"all" | "movie" | "tv">("all");
  const apply = (list: Item[]) => list.filter((t) => (kind === "all" || t.type === kind) && (!q.trim() || t.name.toLowerCase().includes(q.trim().toLowerCase())));
  const bar = <div className="flex flex-wrap items-center gap-2">
    <div className="relative min-w-56 flex-1"><SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a title…" aria-label="Find a title" /></div>
    <div className="segmented" role="group" aria-label="Kind">
      {([["all", "All"], ["movie", "Movies"], ["tv", "Series"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={kind === v} onClick={() => setKind(v)}>{l}</button>)}
    </div>
  </div>;
  return { apply, bar, filtered: !!q || kind !== "all", deps: [q, kind] };
}
const countText = (list: Item[]) => `${list.filter((t) => t.type === "movie").length} movies and ${list.filter((t) => t.type === "tv").length} series`;

export function WatchList() {
  const { go } = useNav();
  const { data, after } = useLibrary();
  const f = useFilter();
  const items = useMemo(() => f.apply(data?.watchlist ?? []), [data, ...f.deps]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (t: Item) => { openInSearch(t.type, t.id, t.name); go("search"); };
  return <>
    <PageHeader title="Watch list" description={data ? `${countText(data.watchlist)} saved for later.` : undefined} />
    <div className="flex flex-col gap-4">
      {f.bar}
      {!data ? <Section title="Watch list"><Loading /></Section>
        : <Section title={<span className="flex items-center gap-2"><Bookmark className="size-4" />Watch list · {items.length}</span>} description="Newest first. When you've seen one, press Watched to move it to your Watched list.">
          {items.length ? <Grid items={items} onOpen={open} actions={(t) => [
            { label: "Watched", icon: <CircleCheck />, run: async () => { await api("api/feedback", { method: "POST", body: { type: t.type, id: t.id, name: t.name, poster: t.poster ?? "", year: t.year, kind: "watched" } }); await after(`“${t.name}” moved to Watched`); } },
            { label: "Remove", icon: <X />, run: async () => { await api(`api/watchlist/${t.type}/${t.id}`, { method: "DELETE" }); await after(`Removed “${t.name}” from your watch list`); } },
          ]} />
            : <EmptyState icon={Bookmark} title={f.filtered ? "Nothing matches" : "Your watch list is empty"}>Press “Watch list” on a movie or series on Home or in Search to save it for later.</EmptyState>}
        </Section>}
    </div>
    <TmdbCredit />
  </>;
}

export default function Library() {
  const { go } = useNav();
  const { data, after } = useLibrary();
  const f = useFilter();
  const items = useMemo(() => f.apply(data?.watched ?? []), [data, ...f.deps]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (t: Item) => { openInSearch(t.type, t.id, t.name); go("search"); };
  return <>
    <PageHeader title="Watched list" description={data ? `${countText(data.watched)} watched.` : undefined} />
    <div className="flex flex-col gap-4">
      {f.bar}
      {!data ? <Section title="Watched"><Loading /></Section>
        : <Section title={<span className="flex items-center gap-2"><ListChecks className="size-4" />Watched · {items.length}</span>} description="Newest first. Watched titles aren't suggested again.">
          {items.length ? <Grid items={items} onOpen={open} sub={(t) => dateText(new Date(t.ts).toISOString().slice(0, 10))} actions={(t) => [
            { label: "Not watched", icon: <Undo2 />, run: async () => { await api(`api/feedback/${t.type}/${t.id}`, { method: "DELETE" }); await after(`“${t.name}” is no longer marked as watched`); } },
          ]} />
            : <EmptyState icon={ListChecks} title={f.filtered ? "Nothing matches" : "Nothing watched yet"}>Mark a movie or series as watched on Home or in Search and it shows up here.</EmptyState>}
        </Section>}
    </div>
    <TmdbCredit />
  </>;
}

/** Posters with their buttons underneath (always visible, also on phones). */
function Grid({ items, onOpen, sub, actions }: { items: Item[]; onOpen: (t: Item) => void; sub?: (t: Item) => string; actions: (t: Item) => Action[] }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-4">{items.map((t) => {
    const src = safeSrc(t.poster);
    return <div key={t.type + t.id} className="flex flex-col gap-1.5">
      <button type="button" onClick={() => onOpen(t)} className="flex flex-col gap-1.5 text-left">
        {src ? <img src={src} alt="" loading="lazy" className="aspect-[2/3] w-full rounded-lg object-cover shadow-border-xs" />
          : <div className="flex aspect-[2/3] w-full items-center justify-center rounded-lg bg-muted">{t.type === "movie" ? <Film className="size-6 text-muted-foreground" /> : <Tv className="size-6 text-muted-foreground" />}</div>}
        <span className="line-clamp-2 text-sm leading-tight font-medium" translate="no">{t.name}</span>
      </button>
      <span className="text-xs text-muted-foreground">{t.type === "movie" ? "Movie" : "Series"}{t.year ? ` · ${t.year}` : ""}{sub ? ` · ${sub(t)}` : ""}</span>
      <div className="flex flex-wrap gap-1">{actions(t).map((a) => <Button key={a.label} size="sm" variant="outline" className="h-7 px-2 text-xs"
        onClick={() => void a.run().catch((e) => notify((e as Error).message, true))}>{a.icon}{a.label}</Button>)}</div>
    </div>;
  })}</div>;
}
