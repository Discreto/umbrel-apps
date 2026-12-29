/** Your setlists: the ones to come first, then those without a date, then the past ones. */
import { ChevronRight, CloudDownload, ListMusic, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useAddRequest } from "@/components/kit/app-shell";
import { EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { SetlistForm } from "@/components/setlist-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { errorText } from "@/lib/api";
import { listDownloads, onDownloads } from "@/lib/downloads";
import { dateText, plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { listSetlists, today, type SetlistSummary } from "@/lib/songs";
import { clock } from "@/lib/timing";
import { notify } from "@/lib/toast";

export default function Setlists() {
  const { go } = useNav();
  const [all, setAll] = useState<SetlistSummary[] | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    listSetlists().then(setAll, (e) => { notify(errorText(e), true); setAll([]); });
    const look = () => void listDownloads().then((d) => setSaved(new Set(d.map((x) => x.id))));
    look();
    return onDownloads(look);
  }, []);
  useAddRequest(() => setAdding(true));
  const now = today();
  const groups: [string, SetlistSummary[]][] = all ? [
    [t("Coming up"), all.filter((l) => l.date && l.date >= now).sort((a, b) => a.date!.localeCompare(b.date!))],
    [t("Without a date"), all.filter((l) => !l.date)],
    [t("Past"), all.filter((l) => l.date && l.date < now)]] : [];
  const add = <Button onClick={() => setAdding(true)}><Plus />{t("New setlist")}</Button>;
  return <>
    <PageHeader title={t("Setlists")} action={!!all?.length && add} />
    {!all ? <Loading /> : !all.length ? <EmptyState icon={ListMusic} title={t("No setlists yet")} action={add}>{t("Put the songs of a gig in order, with breaks and the total time, and download it to sing without internet.")}</EmptyState>
      : <div className="flex flex-col gap-6">{groups.filter(([, l]) => l.length).map(([title, list]) => <section key={title} className="flex flex-col gap-2"><h2 className="eyebrow px-1 text-muted-foreground">{title}</h2>
        <Card className="gap-0 divide-y overflow-hidden p-0">{list.map((l) => <button key={l.id} type="button" onClick={() => go(`setlist/${l.id}`)} className="flex w-full items-center gap-4 px-4 py-3.5 text-left hover:bg-accent/60 sm:px-5">
          <span className="min-w-0 flex-1"><span className="block truncate font-medium" translate="no">{l.name}</span>
            <span className="block truncate text-sm text-muted-foreground">{[l.date && dateText(l.date), plural(l.songs, "{n} song", "{n} songs"), l.totalMs > 0 && clock(l.totalMs)].filter(Boolean).join(" · ")}</span></span>
          {saved.has(l.id) && <CloudDownload className="size-4 shrink-0 text-positive" aria-label={t("Downloaded to this device")} />}<ChevronRight className="size-4 shrink-0 text-subdued" /></button>)}</Card></section>)}</div>}
    {adding && <SetlistForm onClose={() => setAdding(false)} onSaved={(l) => go(`setlist/${l.id}`)} />}
  </>;
}
