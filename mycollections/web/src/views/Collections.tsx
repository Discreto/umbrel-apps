/** Home: every collection as a cover made of its latest items, and a form for a new one. */
import { FolderPlus, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, ErrorText, Loading, PageHeader, Section } from "@/components/kit/blocks";
import { CollectionCard } from "@/components/collection-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { collectionsChanged, listCollections, type Collection } from "@/lib/collections";
import { t } from "@/lib/i18n";
import { useNav } from "@/lib/router";

export default function Collections() {
  const { go } = useNav();
  const [list, setList] = useState<Collection[] | null>(null);
  const [name, setName] = useState(""), [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  useEffect(() => { listCollections().then(setList, () => setList([])); }, []);
  useEffect(() => { const on = () => setAdding(true); window.addEventListener("new-collection", on); return () => window.removeEventListener("new-collection", on); }, []);
  const create = async (e: FormEvent) => {
    e.preventDefault(); setError("");
    try { const r = await api<{ id: string }>("POST", "/api/collections", { name }); collectionsChanged(); go(`collection/${r.id}`); }
    catch (err) { setError(err instanceof ApiError ? err.message : t("Something went wrong.")); }
  };
  const form = <form className="flex flex-col gap-2 sm:flex-row" onSubmit={create}>
    <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("e.g. Pins, Lanyards, Coins")} maxLength={80} required aria-label={t("Collection name")} autoFocus={adding} />
    <Button type="submit" className="shrink-0"><Plus />{t("Create")}</Button>
  </form>;
  return <>
    <PageHeader title={t("Your collections")} description={t("Every collection with its latest items. Open one to add items with photos.")}
      action={<Button onClick={() => setAdding(true)}><FolderPlus />{t("New collection")}</Button>} />
    <div className="flex flex-col gap-4">
      {adding && list && list.length > 0 && <Section title={t("New collection")}>{form}<ErrorText msg={error} /></Section>}
      {list === null ? <Loading />
        : !list.length ? <Section title={t("Start your first collection")}><EmptyState icon={FolderPlus} title={t("What do you collect?")}>{t("Pins, lanyards, coins, stamps… Give it a name, then add items with photos.")}</EmptyState>
          <div className="mx-auto max-w-lg">{form}<ErrorText msg={error} /></div></Section>
        : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{list.map((c) => <CollectionCard key={c.id} c={c} />)}</div>}
    </div>
  </>;
}
