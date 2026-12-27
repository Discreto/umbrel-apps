/** Home: every collection as a cover made of its latest items, and a form for a new one. */
import { FolderPlus, LayoutGrid, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useAddRequest } from "@/components/kit/app-shell";
import { EmptyState, ErrorText, Loading, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { Cover, Hero, HeroCell } from "@/components/kit/cover";
import { CollectionCard } from "@/components/collection-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { collectionsChanged, euros, listCollections, photoUrl, type Collection } from "@/lib/collections";
import { plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";

/** The largest collection, behind its latest photo. */
function Largest({ c }: { c: Collection }) {
  const { go } = useNav();
  return <Hero cover={<Cover src={c.covers[0] && photoUrl(c.covers[0])} seed={c.name} icon={LayoutGrid} />} label={t("Largest collection")}
    title={c.name} translateTitle={false} onOpen={() => go(`collection/${c.id}`)}>
    <HeroCell label={t("Items")} value={c.owned} />
    <HeroCell label={t("Wishlist")} value={c.wished} />
    <HeroCell label={t("Spent")} value={euros(c.spentCents) || "–"} />
  </Hero>;
}

function Figures({ list }: { list: Collection[] }) {
  const sum = (f: (c: Collection) => number) => list.reduce((a, c) => a + f(c), 0);
  return <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
    <Stat dark label={t("Items")} value={sum((c) => c.owned)} hint={plural(list.length, "in {n} collection", "in {n} collections")} />
    <Stat label={t("Collections")} value={list.length} />
    <Stat label={t("Wishlist")} value={sum((c) => c.wished)} hint={t("still looking for")} />
    <Stat label={t("Spent")} value={euros(sum((c) => c.spentCents)) || "–"} />
  </div>;
}

export default function Collections() {
  const { go } = useNav();
  const [list, setList] = useState<Collection[] | null>(null);
  const [name, setName] = useState(""), [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  useEffect(() => { listCollections().then(setList, () => setList([])); }, []);
  useAddRequest(() => setAdding(true));
  const create = async (e: FormEvent) => {
    e.preventDefault(); setError("");
    try { const r = await api<{ id: string }>("POST", "/api/collections", { name }); collectionsChanged(); go(`collection/${r.id}`); }
    catch (err) { setError(err instanceof ApiError ? err.message : t("Something went wrong.")); }
  };
  const form = <form className="flex flex-col gap-2 sm:flex-row" onSubmit={create}>
    <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("e.g. Pins, Lanyards, Coins")} maxLength={80} required aria-label={t("Collection name")} autoFocus={adding} />
    <Button type="submit" className="shrink-0"><Plus />{t("Create")}</Button>
  </form>;
  const largest = [...(list ?? [])].sort((a, b) => b.owned - a.owned)[0];
  return <>
    {adding && list && list.length > 0 && <div className="mb-6"><Section title={t("New collection")}>{form}<ErrorText msg={error} /></Section></div>}
    {largest && <div className="mb-6 flex flex-col gap-6">{largest.owned > 0 && <Largest c={largest} />}<Figures list={list!} /></div>}
    <PageHeader under={!!largest?.owned} title={t("Your collections")} description={t("Every collection with its latest items. Open one to add items with photos.")}
      action={<Button onClick={() => setAdding(true)}><FolderPlus />{t("New collection")}</Button>} />
    <div className="flex flex-col gap-4">
      {list === null ? <Loading />
        : !list.length ? <Section title={t("Start your first collection")}><EmptyState icon={FolderPlus} title={t("What do you collect?")}>{t("Pins, lanyards, coins, stamps… Give it a name, then add items with photos.")}</EmptyState>
          <div className="mx-auto max-w-lg">{form}<ErrorText msg={error} /></div></Section>
        : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{list.map((c) => <CollectionCard key={c.id} c={c} />)}</div>}
    </div>
  </>;
}
