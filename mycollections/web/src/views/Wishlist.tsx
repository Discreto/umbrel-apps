/** Everything you're still looking for, across collections. */
import { Heart } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { PhotoGrid } from "@/components/collection-bits";
import { ItemDialog } from "@/components/item-dialog";
import { api } from "@/lib/api";
import { collectionsChanged, listCollections, type Collection, type Item } from "@/lib/collections";
import { plural, t } from "@/lib/i18n";

export default function Wishlist() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [all, setAll] = useState<Collection[]>([]);
  const [open, setOpen] = useState<Item | null>(null);
  const load = useCallback(() => api<{ items: Item[] }>("GET", "/api/wishlist").then((r) => setItems(r.items), () => setItems([])), []);
  useEffect(() => { void load(); listCollections().then(setAll, () => {}); }, [load]);
  return <>
    <PageHeader title={t("Wishlist")} description={items ? plural(items.length, "{n} item you're still looking for.", "{n} items you're still looking for.") : undefined} />
    {items === null ? <Loading /> : !items.length ? <EmptyState icon={Heart} title={t("Nothing on the wishlist yet")}>{t("In a collection, switch to Wishlist and add what you're looking for. When you get it, untick the wishlist box.")}</EmptyState>
      : <PhotoGrid groups={[{ label: "", items }]} onOpen={setOpen} sub={(i) => i.collectionName} />}
    {open && <ItemDialog item={open} list={items ?? []} collectionId={open.collectionId} collections={all} onClose={() => setOpen(null)} onSaved={() => { void load(); collectionsChanged(); }} />}
  </>;
}
