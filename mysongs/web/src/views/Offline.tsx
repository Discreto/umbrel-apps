/** The setlists downloaded to this device: opens without a connection and without signing in. */
import { ChevronRight, CloudOff } from "lucide-react";
import { useEffect, useState } from "react";
import { APP } from "@/app.config";
import { EmptyState, PageHeader } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { listDownloads, type Download } from "@/lib/downloads";
import { fmtDate } from "@/lib/format";
import { dateText, plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";

export default function Offline() {
  const { go } = useNav();
  const [all, setAll] = useState<Download[] | null>(null);
  useEffect(() => { void listDownloads().then((d) => setAll(d.sort((a, b) => b.savedAt - a.savedAt))); }, []);
  return <div className="min-h-svh overflow-y-auto bg-background px-4 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-10"><div className="mx-auto max-w-2xl">
    <div className="mb-8 flex items-center justify-between"><span className="flex items-center gap-2.5 text-lg font-semibold" translate="no"><img src={APP.icon} alt="" className="size-8 rounded-[9px]" />{APP.name}</span>
      <Button variant="outline" onClick={() => go("songs")}>{t("Open the app")}</Button></div>
    <PageHeader title={t("Downloaded setlists")} description={t("On this device, ready without internet.")} />
    {all && (!all.length ? <EmptyState icon={CloudOff} title={t("Nothing downloaded")}>{t("Open a setlist while you are online and press Download for the gig.")}</EmptyState>
      : <Card className="gap-0 divide-y overflow-hidden p-0">{all.map((d) => <button key={d.id} type="button" onClick={() => go(`stage/${d.id}`)} className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-accent/60">
        <span className="min-w-0 flex-1"><span className="block truncate font-medium" translate="no">{d.set.name}</span>
          <span className="block truncate text-sm text-muted-foreground">{[d.set.date && dateText(d.set.date), plural(d.set.items.filter((i) => i.song).length, "{n} song", "{n} songs"), t("downloaded {x}", { x: fmtDate(d.savedAt) })].filter(Boolean).join(" · ")}</span></span>
        <ChevronRight className="size-4 shrink-0 text-subdued" /></button>)}</Card>)}
  </div></div>;
}
