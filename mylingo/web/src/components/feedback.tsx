/** Looking back on a conversation: what went well, what to work on, and words worth keeping. */
import { BookmarkPlus, Check, Target, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { Section } from "@/components/kit/blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { t } from "@/lib/i18n";
import { said, type Feedback } from "@/lib/practice";
import { notify } from "@/lib/toast";

export function FeedbackView({ f, target }: { f: Feedback; target: string }) {
  const [saved, setSaved] = useState<string[]>([]);
  const save = async (w: { word: string; meaning: string }) => {
    try { await api("POST", "/api/words", { ...w, target }); } catch (e) { if (!(e instanceof ApiError && e.code === "exists")) return notify(said(e), true); }
    setSaved((x) => [...x, w.word]);
  };
  return <Section className="feedback mt-2" title={t("How it went")} action={<Badge variant="secondary">{t("Level shown: {x}", { x: f.level })}</Badge>} contentClassName="flex flex-col gap-5 text-sm">
    <p className="text-base" translate="no">{f.summary}</p>
    <div className="grid gap-5 sm:grid-cols-2">{([[t("What went well"), ThumbsUp, f.strengths, "text-positive"], [t("To work on"), Target, f.improve, "text-amber-600 dark:text-amber-400"]] as const).filter(([, , l]) => l.length).map(([title, I, lines, colour]) => <div key={title} className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 font-medium"><I className={`size-4 ${colour}`} />{title}</h3><ul className="flex list-disc flex-col gap-1.5 pl-5 text-muted-foreground" translate="no">{lines.map((x, i) => <li key={i} className="wrap-anywhere">{x}</li>)}</ul></div>)}</div>
    {f.words.length > 0 && <div className="flex flex-col gap-2"><h3 className="font-medium">{t("Useful words")}</h3>
      <div className="flex flex-col divide-y rounded-lg border">{f.words.map((w) => { const on = saved.includes(w.word); return <div key={w.word} className="flex items-center gap-3 px-3 py-2"><span className="min-w-0 flex-1 wrap-anywhere" translate="no"><span className="font-medium">{w.word}</span> <span className="text-muted-foreground">· {w.meaning}</span></span>
        <Button size="sm" variant="ghost" className="shrink-0" disabled={on} onClick={() => void save(w)}>{on ? <Check /> : <BookmarkPlus />}{on ? t("Saved") : t("Save")}</Button></div>; })}</div></div>}
  </Section>;
}
