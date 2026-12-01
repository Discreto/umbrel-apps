/** The side panel: how many photos, the years, and your most used tags. */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { plural, t } from "@/lib/i18n";
import { listTags, type TagCount } from "@/lib/photos";
import { tagPath, useNav } from "@/lib/router";
import { cn } from "@/lib/utils";

export function TagsPanel({ onNavigate }: { onNavigate: () => void }) {
  const { go, view, id } = useNav();
  const [tags, setTags] = useState<TagCount[] | null>(null);
  useEffect(() => {
    const load = () => listTags().then(setTags, () => setTags([]));
    void load();
    window.addEventListener("photos-changed", load);
    return () => window.removeEventListener("photos-changed", load);
  }, []);
  const years = (tags ?? []).filter((x) => /^\d{4}$/.test(x.tag)).sort((a, b) => b.tag.localeCompare(a.tag));
  const own = (tags ?? []).filter((x) => !/^\d{4}$/.test(x.tag)).slice(0, 25);
  const total = years.reduce((a, y) => a + y.count, 0);
  const item = (x: TagCount) => <button key={x.tag} type="button" onClick={() => { go(tagPath(x.tag)); onNavigate(); }}
    className={cn("flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-accent", view === "tag" && id === x.tag && "bg-accent font-medium")}>
    <span className="truncate" translate="no">{x.tag}</span><span className="text-muted-foreground tabular-nums">{x.count}</span></button>;
  return <div className="flex flex-col gap-5">
    <div><div className="text-sm text-muted-foreground">{t("Your photos")}</div>
      <div className="text-2xl font-medium tabular-nums">{tags ? plural(total, "{n} photo", "{n} photos") : "…"}</div></div>
    {years.length > 0 && <div className="flex flex-col gap-0.5"><div className="px-2.5 pb-1 text-xs font-medium text-muted-foreground uppercase">{t("Years")}</div>{years.map(item)}</div>}
    {own.length > 0 && <div className="flex flex-col gap-0.5"><div className="px-2.5 pb-1 text-xs font-medium text-muted-foreground uppercase">{t("Tags")}</div>{own.map(item)}</div>}
    <Button variant="outline" onClick={() => { go("tags"); onNavigate(); }}>{t("All tags")}</Button>
  </div>;
}
