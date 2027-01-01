/** The setlists and songs saved on this device: opens without a connection and without signing in. */
import { ChevronRight, CloudOff, Search } from "lucide-react";
import { useState } from "react";
import { APP } from "@/app.config";
import { EmptyState, PageHeader } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useDownloads } from "@/lib/downloads";
import { fmtDate } from "@/lib/format";
import { dateText, plural, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { clock } from "@/lib/timing";
import { matches } from "./Songs";

const Row = ({ title, sub, onClick }: { title: string; sub: string; onClick: () => void }) => <button type="button" onClick={onClick} className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-accent/60">
  <span className="min-w-0 flex-1"><span className="block truncate font-medium" translate="no">{title}</span><span className="block truncate text-sm text-muted-foreground">{sub}</span></span>
  <ChevronRight className="size-4 shrink-0 text-subdued" /></button>;

export default function Offline() {
  const { go } = useNav();
  const here = useDownloads();
  const [q, setQ] = useState("");
  const sets = [...(here?.sets ?? [])].sort((a, b) => (b.set.date ?? "").localeCompare(a.set.date ?? "") || a.set.name.localeCompare(b.set.name));
  const songs = (here?.songs ?? []).map((x) => x.song).sort((a, b) => a.title.localeCompare(b.title));
  const shown = songs.filter((s) => matches(s, q));
  return <div className="min-h-svh overflow-y-auto bg-background px-4 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-10"><div className="mx-auto max-w-2xl">
    <div className="mb-8 flex items-center justify-between"><span className="flex items-center gap-2.5 text-lg font-semibold" translate="no"><img src={APP.icon} alt="" className="size-8 rounded-[9px]" />{APP.name}</span>
      <Button variant="outline" onClick={() => go("songs")}>{t("Open the app")}</Button></div>
    <PageHeader title={t("Saved songs")} description={t("On this device, ready without internet.")} />
    {here && !sets.length && !songs.length && <EmptyState icon={CloudOff} title={t("Nothing downloaded")}>{t("While you are online, open Settings → Without internet and keep all your songs here, or download one setlist from its page.")}</EmptyState>}
    <div className="flex flex-col gap-6">
      {sets.length > 0 && <section className="flex flex-col gap-2"><h2 className="eyebrow px-1 text-muted-foreground">{t("Setlists")}</h2>
        <Card className="gap-0 divide-y overflow-hidden p-0">{sets.map((d) => <Row key={d.id} title={d.set.name} onClick={() => go(`stage/${d.id}`)}
          sub={[d.set.date && dateText(d.set.date), plural(d.set.items.filter((i) => i.song).length, "{n} song", "{n} songs"), t("downloaded {x}", { x: fmtDate(d.savedAt) })].filter(Boolean).join(" · ")} />)}</Card></section>}
      {songs.length > 0 && <section className="flex flex-col gap-2"><h2 className="eyebrow px-1 text-muted-foreground">{t("Songs")}</h2>
        {songs.length > 8 && <div className="relative"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="bg-card pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find a song…")} aria-label={t("Find a song…")} /></div>}
        {shown.length ? <Card className="gap-0 divide-y overflow-hidden p-0">{shown.map((s) => <Row key={s.id} title={s.title} onClick={() => go(`sing/${s.id}`)} sub={[s.artist, s.key, s.durationMs && clock(s.durationMs)].filter(Boolean).join(" · ") || "–"} />)}</Card>
          : <p className="py-6 text-center text-sm text-muted-foreground">{t("No song matches.")}</p>}</section>}
    </div>
  </div></div>;
}
