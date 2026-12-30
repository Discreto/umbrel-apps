/** Saved words, and reviewing the ones that are due. */
import { BookOpen, Eye, Plus, Search, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { languageOf } from "@shared/languages";
import { useAddRequest } from "@/components/kit/app-shell";
import { EmptyState, Loading, PageHeader } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { WordForm } from "@/components/word-form";
import { api } from "@/lib/api";
import { plural, t } from "@/lib/i18n";
import { languageInText, said, useMe, type Word } from "@/lib/practice";
import { notify } from "@/lib/toast";
import { readVoice, speak, useVoice } from "@/lib/voice";

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Five dots: how well a word is known. */
const Known = ({ box }: { box: number }) => <span className="flex shrink-0 gap-1" role="img" title={t("Known {n} of 5", { n: box })} aria-label={t("Known {n} of 5", { n: box })}>{[1, 2, 3, 4, 5].map((i) => <span key={i} className={`size-1.5 rounded-full ${i <= box ? "bg-positive" : "bg-border"}`} />)}</span>;

function Review({ words, locale, onDone }: { words: Word[]; locale: string; onDone: () => void }) {
  const [line, setLine] = useState(words), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [right, setRight] = useState(0);
  const hasVoice = useVoice(locale), w = line[0];
  if (!w) return <EmptyState icon={BookOpen} title={t("All reviewed")} action={<Button onClick={onDone}>{t("Back to your words")}</Button>}>{plural(right, "You knew {n} word straight away. The others come back sooner.", "You knew {n} words straight away. The others come back sooner.")}</EmptyState>;
  const answer = async (known: boolean) => {
    setBusy(true);
    try {
      await api("POST", `/api/words/${w.id}/review`, { known });
      if (known && words.includes(w)) setRight(right + 1);
      // a word that wasn't known comes round again; its second time doesn't count as known straight away
      setLine([...line.slice(1), ...(known ? [] : [{ ...w }])]); setOpen(false);
    } catch (e) { notify(said(e), true); }
    setBusy(false);
  };
  return <div className="review mx-auto flex max-w-xl flex-col gap-4">
    <div className="flex items-center justify-between text-sm text-muted-foreground"><span>{plural(line.length, "{n} word to go", "{n} words to go")}</span><Button size="sm" variant="ghost" onClick={onDone}>{t("Stop")}</Button></div>
    <Card className="min-h-72 items-center justify-center gap-4 p-6 text-center"><span className="eyebrow text-muted-foreground">{t("How do you say this?")}</span><span className="text-2xl font-semibold wrap-anywhere" translate="no">{w.meaning}</span>
      {open && <><span className="flex items-center gap-2 text-2xl text-positive wrap-anywhere" translate="no">{w.word}{hasVoice && <Button size="icon" variant="ghost" className="text-foreground" aria-label={t("Listen")} title={t("Listen")} onClick={() => speak(w.word, locale, readVoice().rate)}><Volume2 /></Button>}</span>{w.example && <span className="text-sm text-muted-foreground italic" translate="no">{w.example}</span>}</>}</Card>
    {open ? <div className="grid grid-cols-2 gap-2"><Button size="lg" variant="outline" disabled={busy} onClick={() => void answer(false)}>{t("Not yet")}</Button><Button size="lg" disabled={busy} onClick={() => void answer(true)}>{t("I knew it")}</Button></div>
      : <Button size="lg" onClick={() => setOpen(true)}><Eye />{t("Show the answer")}</Button>}
  </div>;
}

export default function Words() {
  const { me } = useMe();
  const [words, setWords] = useState<Word[] | null>(null), [q, setQ] = useState(""), [form, setForm] = useState<Word | "new" | null>(null), [review, setReview] = useState<Word[] | null>(null);
  const load = () => api<{ words: Word[] }>("GET", "/api/words").then((r) => setWords(r.words), (e) => { notify(said(e), true); setWords([]); });
  useEffect(() => { void load(); }, []);
  useAddRequest(() => { setReview(null); setForm("new"); });
  if (!words || !me) return <Loading />;
  const target = me.profile?.target ?? "nl", due = words.filter((w) => w.dueAt <= Date.now());
  if (review) return <Review words={review} locale={languageOf(target).locale} onDone={() => { setReview(null); void load(); }} />;
  const shown = words.filter((w) => plain(`${w.word} ${w.meaning}`).includes(plain(q.trim())));
  const add = <Button variant={due.length ? "outline" : "default"} onClick={() => setForm("new")}><Plus />{t("Add a word")}</Button>;
  return <>
    <PageHeader title={t("Words")} description={words.length ? plural(words.length, "{n} word in {x}", "{n} words in {x}", { x: languageInText(target) }) : undefined}
      action={words.length > 0 && <>{add}{due.length > 0 && <Button onClick={() => setReview([...due].sort((a, b) => a.dueAt - b.dueAt).slice(0, 30))}><BookOpen />{plural(Math.min(30, due.length), "Review {n} word", "Review {n} words")}</Button>}</>} />
    {!words.length ? <EmptyState icon={BookOpen} title={t("No words yet")} action={add}>{t("Press a word in a conversation to see what it means and save it here. It then comes back for review, each time a little later.")}</EmptyState> : <>
      {words.length > 6 && <div className="relative mb-4 max-w-sm"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find a word…")} aria-label={t("Find a word…")} /></div>}
      {!shown.length ? <p className="py-6 text-center text-sm text-muted-foreground">{t("No word matches.")}</p>
        : <Card className="gap-0 divide-y overflow-hidden p-0">{shown.map((w) => <button key={w.id} type="button" onClick={() => setForm(w)} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-accent/60 sm:px-5">
          <span className="min-w-0 flex-1 sm:grid sm:grid-cols-2 sm:gap-4" translate="no"><span className="block truncate font-medium">{w.word}</span><span className="block truncate text-sm text-muted-foreground sm:text-base">{w.meaning}</span></span><Known box={w.box} /></button>)}</Card>}
    </>}
    {form && <WordForm word={form === "new" ? undefined : form} language={languageInText(target)} onClose={() => setForm(null)} onSaved={() => { setForm(null); void load(); }} />}
  </>;
}
