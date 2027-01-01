/** How it is going: the last two weeks, totals, milestones and the latest advice. */
import { Award, CalendarDays, Check, ChevronRight, MessageSquareQuote } from "lucide-react";
import { useEffect, useState } from "react";
import { Loading, Notice, PageHeader, Section, Stat } from "@/components/kit/blocks";
import { api } from "@/lib/api";
import { dayLabel } from "@/lib/format";
import { dateText, dayShort, t } from "@/lib/i18n";
import { said, type Progress } from "@/lib/practice";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";

const TEXT: Record<Progress["milestones"][number]["kind"], string> = { talks: "{n} conversations", complete: "All goals in {n} roleplays", streak: "{n} days in a row", messages: "{n} messages", known: "{n} words known well" };
const ONE: Partial<typeof TEXT> = { talks: "First conversation", complete: "All goals in a roleplay" };

export default function ProgressScreen() {
  const { go } = useNav();
  const [p, setP] = useState<Progress | null>(null), [error, setError] = useState("");
  useEffect(() => { api<Progress>("GET", "/api/progress").then(setP, (e) => setError(said(e))); }, []);
  if (!p) return error ? <Notice tone="error">{error}</Notice> : <Loading />;
  return <>
    <PageHeader title={t("Progress")} />
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat dark label={t("Streak")} value={p.streak} hint={t("Longest: {n}", { n: p.best })} />
        <Stat label={t("Messages")} value={p.totals.messages} hint={t("{n} today", { n: p.today })} />
        <Stat label={t("Well said")} value={p.totals.checked ? `${Math.round((p.totals.right / p.totals.checked) * 100)}%` : "–"} hint={t("of your messages")} />
        <Stat label={t("Words")} value={p.totals.words} hint={t("{n} known well", { n: p.totals.known })} />
      </div>
      <Section title={<><CalendarDays className="size-4" />{t("The last two weeks")}</>} description={t("A full circle is a day on which you reached your goal of {n} messages.", { n: p.dailyGoal })}>
        <ol className="grid grid-cols-7 gap-x-1 gap-y-4 lg:grid-cols-14">{p.days.map((d) => { const part = Math.min(1, d.messages / p.dailyGoal), d0 = new Date(`${d.day}T00:00:00Z`);
          return <li key={d.day} className="flex flex-col items-center gap-1.5" title={`${dateText(d.day)}: ${t("{n} messages", { n: d.messages })}`}>
            <span className="relative flex size-9 items-center justify-center rounded-full" style={{ background: `conic-gradient(var(--positive) ${part * 360}deg, var(--muted) 0deg)` }}><span className={cn("flex size-7 items-center justify-center rounded-full text-xs font-medium", part >= 1 ? "bg-positive text-background" : "bg-card")}>{part >= 1 ? <Check className="size-4" /> : d.messages || ""}</span></span>
            <span className="text-xs text-muted-foreground">{dayShort((d0.getUTCDay() + 6) % 7)} {d0.getUTCDate()}</span></li>; })}</ol>
      </Section>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title={<><Award className="size-4" />{t("Milestones")}</>}><ul className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">{p.milestones.map((m) => { const ok = m.have >= m.goal; return <li key={`${m.kind}${m.goal}`} className={cn("flex items-center gap-2.5", !ok && "text-muted-foreground")}>
          <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", ok ? "bg-positive/10 text-positive" : "bg-muted")}>{ok ? <Check className="size-3.5" /> : <Award className="size-3.5" />}</span><span className="min-w-0 flex-1">{t(m.goal === 1 ? ONE[m.kind]! : TEXT[m.kind], { n: m.goal })}</span>{!ok && <span className="text-xs tabular-nums">{m.have}/{m.goal}</span>}</li>; })}</ul></Section>
        <Section title={<><MessageSquareQuote className="size-4" />{t("Latest advice")}</>}>{p.feedback.length ? <div className="flex flex-col divide-y">{p.feedback.map((f) => <button key={f.id} type="button" onClick={() => go(`chat/${f.id}`)} className="group flex items-center gap-3 py-3 text-left first:pt-0 last:pb-0">
          <span className="min-w-0 flex-1 text-sm"><span className="flex items-baseline justify-between gap-3"><span className="truncate font-medium group-hover:underline" translate="no">{f.own ? f.title : t(f.title)}</span><span className="shrink-0 text-xs text-muted-foreground">{dayLabel(f.at)}</span></span><span className="mt-0.5 line-clamp-3 text-muted-foreground" translate="no">{f.improve[0] ?? f.summary}</span></span><ChevronRight className="size-4 shrink-0 text-subdued" /></button>)}</div>
          : <p className="text-sm text-muted-foreground">{t("Finish a conversation to get advice on what to work on.")}</p>}</Section>
      </div>
    </div>
  </>;
}
