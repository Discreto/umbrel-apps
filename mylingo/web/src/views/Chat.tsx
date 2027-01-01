/** One conversation: the lines with their corrections, the goals, and the bar to type or speak. */
import { Check, CheckCircle2, Circle, Flag as Finish, Languages, Lightbulb, Loader2, Mic, RotateCw, Send, Settings2, Square, Trash2, Volume2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { languageOf } from "@shared/languages";
import { AiCountdown } from "@/components/kit/ai-countdown";
import { ConfirmButton, Loading, Notice, Section } from "@/components/kit/blocks";
import { FeedbackView } from "@/components/feedback";
import { WordDialog } from "@/components/word-dialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { VoiceControls } from "@/components/voice-controls";
import { api, ApiError } from "@/lib/api";
import { useCrumbs } from "@/lib/crumbs";
import { plural, t } from "@/lib/i18n";
import { ask, finished, isOwn, listen, said, useMe, type Chat, type ChatPage, type Correction, type Job, type Message } from "@/lib/practice";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { cannotSpeak, hush, readVoice, recognise, record, saveVoice, speak, useVoice, type Speaking } from "@/lib/voice";

/** A line whose words can be pressed. */
function Words({ text, onWord }: { text: string; onWord: (w: string) => void }) {
  return <>{text.split(/(\p{L}[\p{L}\p{M}'’-]*)/u).map((x, i) => (i % 2 ? <button key={i} type="button" onClick={() => onWord(x)} className="rounded-sm underline-offset-4 hover:underline focus-visible:underline">{x}</button> : x))}</>;
}
const Small = ({ label, children, ...p }: { label: string; children: ReactNode } & React.ComponentProps<"button">) =>
  <button type="button" aria-label={label} title={label} {...p} className="flex h-7 items-center gap-1.5 rounded-full px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-60 [&_svg]:size-3.5">{children}</button>;

function CorrectionBox({ c, onSpeak }: { c: Correction; onSpeak?: (text: string) => void }) {
  if (c.ok) return <span className="flex items-center gap-1.5 pr-1 text-xs text-positive"><Check className="size-3.5" />{t("Well said")}</span>;
  return <div className="correction w-full rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-sm">
    <div className="flex items-start justify-between gap-2"><p className="font-medium wrap-anywhere" translate="no">{c.better}</p>{onSpeak && <Small label={t("Listen")} onClick={() => onSpeak(c.better)}><Volume2 /></Small>}</div>
    {c.notes.length > 0 && <ul className="mt-1.5 flex flex-col gap-1.5 text-muted-foreground" translate="no">{c.notes.map((n, i) => <li key={i} className="wrap-anywhere">{n.wrong && <><s>{n.wrong}</s> → </>}<span className="font-medium text-foreground">{n.right}</span>: {n.why}</li>)}</ul>}
  </div>;
}

export default function ChatScreen({ id }: { id: string }) {
  const { go } = useNav();
  const { me } = useMe();
  const [chat, setChat] = useState<Chat | null>(null), [missing, setMissing] = useState(false);
  const [job, setJob] = useState<Job | null>(null), [failed, setFailed] = useState("");
  const [text, setText] = useState(""), [tip, setTip] = useState("");
  const [help, setHelp] = useState<{ text: string; translation: string }[] | null>(null), [helping, setHelping] = useState(false);
  const [word, setWord] = useState<{ message: string; word: string } | null>(null);
  const [mic, setMic] = useState<"" | "on" | "reading">("");
  const [voice, setVoice] = useState(readVoice);
  const [translating, setTranslating] = useState<string[]>([]), [shown, setShown] = useState<string[]>([]);
  const speaking = useRef<Speaking<Blob> | Speaking<string> | null>(null), end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null), alive = useRef(true), voiceNow = useRef(voice);
  voiceNow.current = voice;
  const locale = languageOf(chat?.target ?? "nl").locale, hasVoice = useVoice(locale);
  const own = chat ? isOwn(chat.scenario) : false, title = chat ? (own ? chat.title : t(chat.title)) : "";
  useCrumbs(chat ? [{ label: t("Conversations"), onClick: () => go("chats") }, { label: <span translate="no">{title}</span> }] : undefined, [title]);

  const take = (p: ChatPage) => { setChat(p.chat); setJob(p.job); };
  useEffect(() => {
    alive.current = true;
    api<ChatPage>("GET", `/api/chats/${id}`).then((p) => { if (alive.current) take(p); }, (e) => { if (e instanceof ApiError && e.status === 404) setMissing(true); else setFailed(said(e)); });
    return () => { alive.current = false; speaking.current?.cancel(); hush(); };
  }, [id]);
  // while the AI is busy with this conversation: wait, then show what it added
  useEffect(() => {
    if (!job) return;
    let gone = false;
    const kind = job.kind;
    void (async () => {
      let problem = "";
      try { await finished(job, (j) => { if (!gone && j.state === "running") setNews(j); }, () => gone); } catch (e) { problem = said(e); }
      if (gone) return;
      try {
        const p = await api<ChatPage>("GET", `/api/chats/${id}`);
        if (gone) return;
        take(p);
        const last = p.chat.messages.at(-1);
        if (!problem && kind !== "feedback" && last?.who === "ai" && voiceNow.current.auto) speak(last.text, languageOf(p.chat.target).locale, voiceNow.current.rate);
      } catch (e) { problem ||= said(e); setJob(null); }
      setNews(null); setFailed(problem);
    })();
    return () => { gone = true; };
  }, [job?.id]);
  const [news, setNews] = useState<Job | null>(null);
  const count = chat?.messages.length ?? 0;
  useEffect(() => { if (count > 1 || job) end.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [count, job?.id, help, failed]);

  if (missing) return <Notice tone="warn" title={t("This conversation isn't here")} action={<Button size="sm" variant="outline" onClick={() => go("chats")}>{t("Back to conversations")}</Button>}>{t("It may have been deleted.")}</Notice>;
  if (!chat) return failed ? <Notice tone="error">{failed}</Notice> : <Loading />;

  const mine = chat.messages.filter((m) => m.who === "me").length, last = chat.messages.at(-1);
  const waiting = !!job, myTurn = !waiting && !chat.finished && last?.who === "ai";
  const start = async (what: string, body?: unknown) => { setFailed(""); try { take(await api<ChatPage>("POST", `/api/chats/${id}/${what}`, body ?? {})); return true; } catch (e) { setFailed(said(e)); return false; } };
  const send = async (words = text) => {
    if (!words.trim() || !myTurn) return;
    hush();
    if (await start("messages", { text: words.trim() })) { setText(""); setTip(""); setHelp(null); } else setText(words);
  };
  const say = (words: string) => speak(words, locale, voice.rate);
  const translate = async (m: Message) => {
    if (shown.includes(m.id)) return setShown(shown.filter((x) => x !== m.id));
    if (translating.includes(m.id)) return;
    setTranslating((x) => [...x, m.id]);
    try {
      const r = await api<{ translation: string | null; job: Job | null }>("POST", `/api/chats/${id}/messages/${m.id}/translate`, {});
      const translation = r.translation ?? (r.job ? ((await finished(r.job)) as { translation: string }).translation : "");
      setChat((c) => c && { ...c, messages: c.messages.map((x) => (x.id === m.id ? { ...x, translation } : x)) });
      setShown((x) => [...x, m.id]);
    } catch (e) { notify(said(e), true); }
    setTranslating((x) => x.filter((y) => y !== m.id));
  };
  const getHelp = async () => {
    if (help) return setHelp(null);
    setHelping(true);
    try { setHelp((await ask<{ lines: { text: string; translation: string }[] }>(`/api/chats/${id}/help`)).lines); } catch (e) { notify(said(e), true); }
    setHelping(false);
  };
  const talk = async () => {
    if (mic === "on") { speaking.current?.stop(); return; }
    if (mic) return;
    const why = cannotSpeak(!!me?.ai.listens);
    if (why) return notify(why, true);
    hush(); setTip("");
    try {
      let words = "", hint = "";
      if (me?.ai.listens) {
        const s = await record();
        if (!alive.current) { s.cancel(); return; }
        speaking.current = s; setMic("on");
        const wav = await s.done;
        if (!wav || !alive.current) return;
        setMic("reading");
        ({ text: words, tip: hint } = await listen(id, wav));
      } else {
        const s = recognise(locale);
        speaking.current = s; setMic("on");
        words = (await s.done) ?? "";
      }
      if (!alive.current || !words) return;
      setTip(hint);
      const all = [text.trim(), words].filter(Boolean).join(" ").slice(0, 1000);
      if (voice.direct) await send(all); else { setText(all); box.current?.focus(); }
    } catch (e) { notify(said(e), true); } finally { speaking.current = null; if (alive.current) setMic(""); }
  };
  const remove = async () => { try { await api("DELETE", `/api/chats/${id}`); notify(t("Conversation deleted")); go("chats"); } catch (e) { notify(said(e), true); } };
  const finish = <Button variant={chat.goals.length > 0 && chat.goalsDone.length === chat.goals.length ? "default" : "outline"} disabled={waiting || !mine} onClick={() => void start("finish")}><Finish />{t("Finish and look back")}</Button>;
  const goals = chat.goals.length > 0 && <ul className="flex flex-col gap-2 text-sm" translate={own ? "no" : undefined}>{chat.goals.map((g, i) => { const ok = chat.goalsDone.includes(i + 1); return <li key={i} className={cn("flex items-start gap-2", ok && "text-muted-foreground")}>
    {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-positive" aria-label={t("Reached")} /> : <Circle className="mt-0.5 size-4 shrink-0 text-subdued" />}<span>{own ? g : t(g)}</span></li>; })}</ul>;

  return <div className="chat grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
    <div className="flex min-h-[calc(100svh-9.5rem)] min-w-0 flex-col lg:min-h-[calc(100svh-9rem)]">
      <div className="mb-4"><h1 className="text-2xl lg:text-3xl" translate="no">{title}</h1><p className="mt-1 text-sm text-muted-foreground lg:text-base" translate="no">{own ? chat.situation : t(chat.situation)}</p></div>
      {goals && <div className="mb-4 rounded-xl bg-card p-4 shadow-border-xs lg:hidden">{goals}</div>}
      <div className="flex grow flex-col gap-4 pb-4" aria-live="polite">
        {chat.messages.map((m) => m.who === "ai" ? <div key={m.id} className="flex max-w-[88%] flex-col items-start gap-1 sm:max-w-[75%]">
          <div className="line-ai rounded-2xl rounded-bl-md bg-card px-4 py-2.5 leading-relaxed whitespace-pre-line shadow-border-xs wrap-anywhere" translate="no" lang={locale}><Words text={m.text} onWord={(w) => setWord({ message: m.id, word: w })} />
            {shown.includes(m.id) && m.translation && <p className="mt-2 border-t pt-2 text-sm text-muted-foreground" lang={me?.profile?.explain}>{m.translation}</p>}</div>
          <div className="flex items-center">{hasVoice && <Small label={t("Listen")} onClick={() => say(m.text)}><Volume2 />{t("Listen")}</Small>}
            <Small label={t("Translate")} aria-pressed={shown.includes(m.id)} disabled={translating.includes(m.id)} onClick={() => void translate(m)}>{translating.includes(m.id) ? <Loader2 className="animate-spin" /> : <Languages />}{shown.includes(m.id) ? t("Hide translation") : t("Translate")}</Small></div>
        </div> : <div key={m.id} className="ml-auto flex max-w-[88%] flex-col items-end gap-1.5 sm:max-w-[75%]">
          <div className="line-me rounded-2xl rounded-br-md bg-primary px-4 py-2.5 leading-relaxed whitespace-pre-line text-primary-foreground wrap-anywhere" translate="no" lang={locale}>{m.text}</div>
          {m.correction && <CorrectionBox c={m.correction} onSpeak={hasVoice ? say : undefined} />}
        </div>)}
        {waiting && <div className="w-fit max-w-[88%] rounded-2xl rounded-bl-md bg-card px-4 py-3 shadow-border-xs" role="status">
          {(news?.seconds ?? 0) > 6 ? <div className="flex w-64 max-w-full flex-col gap-1"><AiCountdown elapsed={news!.seconds} expected={news!.expected} />
            {news!.queue && <span className="text-xs text-muted-foreground" translate="no">{plural(news!.queue.ahead, "{n} request ahead: {apps}", "{n} requests ahead: {apps}", { apps: news!.queue.apps.join(", ") })}</span>}</div>
            : <span className="flex items-center gap-1.5" aria-label={job.kind === "feedback" ? t("Looking back at your conversation…") : t("Writing an answer…")}>{[0, 1, 2].map((i) => <span key={i} className="size-2 animate-pulse rounded-full bg-muted-foreground" style={{ animationDelay: `${i * 200}ms` }} />)}{job.kind === "feedback" && <span className="ml-1.5 text-sm text-muted-foreground">{t("Looking back at your conversation…")}</span>}</span>}</div>}
        {!waiting && !chat.finished && (failed || last?.who !== "ai") && <Notice tone={failed ? "error" : "info"} title={failed ? undefined : t("There is no answer yet")} action={last?.who !== "ai" && <Button size="sm" variant="outline" onClick={() => void start("retry")}><RotateCw />{t("Try again")}</Button>}>{failed || t("The app stopped before the AI could answer.")}</Notice>}
        {chat.feedback && <FeedbackView f={chat.feedback} target={chat.target} />}
        <div ref={end} className={chat.finished ? "h-6" : "h-px scroll-mb-48"} />
      </div>
      {!chat.finished && <div className="composer sticky bottom-0 z-20 -mx-3 flex flex-col gap-2 bg-background px-3 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] lg:mx-0 lg:px-0 lg:pb-6">
        {help && <div className="flex flex-col gap-1.5">{help.map((h, i) => <button key={i} type="button" onClick={() => { setText(h.text); setHelp(null); box.current?.focus(); }} className="rounded-xl border bg-card px-3.5 py-2 text-left text-sm hover:bg-accent" translate="no"><span className="block font-medium" lang={locale}>{h.text}</span><span className="block text-muted-foreground">{h.translation}</span></button>)}</div>}
        {tip && <p className="flex items-start gap-2 px-1 text-sm text-muted-foreground"><Mic className="mt-0.5 size-3.5 shrink-0" /><span className="min-w-0 flex-1" translate="no">{tip}</span><button type="button" aria-label={t("Close")} onClick={() => setTip("")}><X className="size-4" /></button></p>}
        <form className="flex items-end gap-2 rounded-[26px] bg-card p-1.5 shadow-border-sm" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <Button type="button" size="icon" variant="ghost" className="size-10 shrink-0" disabled={!myTurn || helping} aria-label={t("What could I say?")} title={t("What could I say?")} onClick={() => void getHelp()}>{helping ? <Loader2 className="animate-spin" /> : <Lightbulb />}</Button>
          <Textarea ref={box} rows={1} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} enterKeyHint="send" lang={locale} spellCheck={false} autoCapitalize="sentences" aria-label={t("Your message")}
            placeholder={mic === "on" ? t("Listening…") : mic ? t("Writing down what you said…") : t("Your message")}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
            className="max-h-36 min-h-10 min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-2 shadow-none focus-visible:ring-0 dark:bg-transparent" />
          <Button type="button" size="icon" variant={mic === "on" ? "destructive" : "ghost"} className={cn("size-10 shrink-0", mic === "on" && "animate-pulse")} disabled={!myTurn || mic === "reading"} aria-pressed={mic === "on"} aria-label={mic === "on" ? t("Stop speaking") : t("Speak")} title={mic === "on" ? t("Stop speaking") : t("Speak")} onClick={() => void talk()}>
            {mic === "on" ? <Square /> : mic ? <Loader2 className="animate-spin" /> : <Mic />}</Button>
          <Button type="submit" size="icon" className="size-10 shrink-0" disabled={!myTurn || !text.trim() || !!mic} aria-label={t("Send")} title={t("Send")}><Send /></Button>
        </form>
        <div className="flex items-center justify-between gap-2 lg:hidden">{finish}
          <Popover><PopoverTrigger asChild><Button variant="ghost" size="icon" aria-label={t("Voice")} title={t("Voice")}><Settings2 /></Button></PopoverTrigger>
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)]"><VoiceControls v={voice} hasVoice={hasVoice} target={chat.target} listens={!!me?.ai.listens} onChange={(v) => { setVoice(v); saveVoice(v); }} /></PopoverContent></Popover></div>
      </div>}
      {chat.finished && <div className="mb-8 flex flex-wrap gap-2 lg:hidden"><Button onClick={() => go("practise")}>{t("Next conversation")}</Button><ConfirmButton size="default" onConfirm={() => void remove()}><Trash2 />{t("Delete")}</ConfirmButton></div>}
    </div>
    <aside className="sticky top-0 hidden flex-col gap-4 pb-6 lg:flex">
      {goals && <Section title={t("Your goals")}>{goals}</Section>}
      {!chat.finished && <Section title={t("Voice")}><VoiceControls v={voice} hasVoice={hasVoice} target={chat.target} listens={!!me?.ai.listens} onChange={(v) => { setVoice(v); saveVoice(v); }} /></Section>}
      <div className="flex flex-col items-start gap-2">{chat.finished ? <Button onClick={() => go("practise")}>{t("Next conversation")}</Button> : finish}
        <ConfirmButton size="default" onConfirm={() => void remove()}><Trash2 />{t("Delete conversation")}</ConfirmButton></div>
    </aside>
    {word && <WordDialog chat={id} target={chat.target} message={word.message} word={word.word} onSpeak={hasVoice ? say : undefined} onClose={() => setWord(null)} />}
  </div>;
}
