/** Every conversation, newest first. */
import { ChevronRight, MessagesSquare } from "lucide-react";
import { useEffect, useState } from "react";
import { languageOf } from "@shared/languages";
import { EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { dayLabel } from "@/lib/format";
import { plural, t } from "@/lib/i18n";
import { isOwn, languageName, listChats, said, type ChatSummary } from "@/lib/practice";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { scenarioIcon } from "./Practise";

/** Without the year when it is this one, so the line fits on a phone. */
const shortDay = (at: number) => { const day = dayLabel(at), year = ` ${new Date().getFullYear()}`; return day.endsWith(year) ? day.slice(0, -year.length) : day; };

export default function Chats() {
  const { go } = useNav();
  const [chats, setChats] = useState<ChatSummary[] | null>(null), [more, setMore] = useState(false);
  const load = (from: number) => listChats(from).then((c) => { setChats((was) => [...(from ? was ?? [] : []), ...c]); setMore(c.length === 100); }, (e) => { notify(said(e), true); setChats((was) => was ?? []); });
  useEffect(() => { void load(0); }, []);
  return <>
    <PageHeader title={t("Conversations")} />
    {!chats ? <Loading /> : !chats.length ? <EmptyState icon={MessagesSquare} title={t("No conversations yet")} action={<Button onClick={() => go("practise")}>{t("Choose a situation")}</Button>}>{t("Your conversations stay here, with their corrections, so you can look back at them.")}</EmptyState>
      : <><Card className="gap-0 divide-y overflow-hidden p-0">{chats.map((c) => { const own = isOwn(c.scenario), I = scenarioIcon(own ? "own" : c.scenario); return <button key={c.id} type="button" onClick={() => go(`chat/${c.id}`)} className="flex w-full items-center gap-4 px-4 py-3.5 text-left hover:bg-accent/60 sm:px-5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted"><I className="size-4" /></span>
        <span className="min-w-0 flex-1"><span className="flex min-w-0 items-center gap-2"><span className="truncate font-medium" translate="no">{own ? c.title : t(c.title)}</span><Flag code={languageOf(c.target).country} name={languageName(c.target)} size="sm" /></span>
          <span className="block truncate text-sm text-muted-foreground">{[shortDay(c.updatedAt), plural(c.mine, "{n} message", "{n} messages"), c.mistakes > 0 && plural(c.mistakes, "{n} correction", "{n} corrections")].filter(Boolean).join(" · ")}</span></span>
        {c.goals.length > 0 && <span className="hidden shrink-0 text-sm text-muted-foreground tabular-nums sm:block">{t("{n1} of {n2} goals", { n1: c.goalsDone.length, n2: c.goals.length })}</span>}
        <span className={`hidden w-20 shrink-0 text-right text-sm sm:block ${c.finished ? "text-positive" : "text-muted-foreground"}`}>{c.finished ? t("Finished") : t("Open")}</span><ChevronRight className="size-4 shrink-0 text-subdued" /></button>; })}</Card>
        {more && <div className="mt-4 flex justify-center"><Button variant="outline" onClick={() => void load(chats.length)}>{t("Show more")}</Button></div>}</>}
  </>;
}
