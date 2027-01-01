/** The start: today's figures, and the roleplays to choose from. */
import { Bike, Cake, Check, Coffee, Croissant, HeartPulse, Home, Landmark, Loader2, Luggage, MapPin, MessageCircle, Pencil, Pill, Plane, Plus, Presentation, Shirt, ShoppingBasket, Sparkles, TrainFront, Undo2, UserRound, Users, UtensilsCrossed, Wrench, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { languageOf } from "@shared/languages";
import { SCENARIO_GROUPS, SCENARIOS } from "@shared/scenarios";
import { useAddRequest } from "@/components/kit/app-shell";
import { Loading, Notice, PageHeader, Section } from "@/components/kit/blocks";
import { Cover, Hero, HeroCell } from "@/components/kit/cover";
import { Flag } from "@/components/kit/flag";
import { ProfileForm } from "@/components/profile-form";
import { ScenarioForm } from "@/components/scenario-form";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { plural, t } from "@/lib/i18n";
import { isOwn, languageName, listChats, said, startChat, useMe, type ChatSummary, type OwnScenario } from "@/lib/practice";
import { useNav } from "@/lib/router";
import { notify } from "@/lib/toast";

const ICONS: Record<string, LucideIcon> = { neighbour: Home, supermarket: ShoppingBasket, clothes: Shirt, return: Undo2, birthday: Cake, cafe: Coffee, restaurant: UtensilsCrossed, bakery: Croissant, directions: MapPin, train: TrainFront, hotel: Luggage, airport: Plane, doctor: HeartPulse, pharmacy: Pill, interview: Presentation, colleagues: Users, townhall: Landmark, landlord: Wrench, free: MessageCircle, own: UserRound };
export const scenarioIcon = (id: string): LucideIcon => ICONS[id] ?? Bike;

function Tile({ id, title, text, own, done, busy, disabled, onStart, onEdit }: { id: string; title: string; text: string; own?: boolean; done?: boolean; busy: boolean; disabled: boolean; onStart: () => void; onEdit?: () => void }) {
  const I = scenarioIcon(own ? "own" : id);
  return <div className="scenario relative flex min-w-0 items-start gap-3 rounded-xl bg-card p-4 shadow-border-xs transition-colors has-[.go:hover]:bg-accent/60">
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">{busy ? <Loader2 className="size-5 animate-spin" /> : <I className="size-5" />}</span>
    <span className="min-w-0 flex-1" translate={own ? "no" : undefined}>
      <button type="button" disabled={disabled} onClick={onStart} className="go block max-w-full truncate text-left font-medium after:absolute after:inset-0 after:rounded-xl disabled:cursor-default">{title}</button>
      <span className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{text}</span></span>
    {done && <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-positive/10 text-positive" title={t("All goals reached")}><Check className="size-3.5" aria-label={t("All goals reached")} /></span>}
    {onEdit && <Button size="icon" variant="ghost" className="relative z-10 -mt-1.5 -mr-1.5 size-8 shrink-0 text-muted-foreground" aria-label={t("Edit roleplay")} title={t("Edit roleplay")} onClick={onEdit}><Pencil /></Button>}
  </div>;
}
const Group = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => <section className="flex flex-col gap-3">
  <div className="flex min-h-8 items-center justify-between gap-3 px-1"><h3 className="eyebrow text-muted-foreground">{title}</h3>{action}</div>
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div></section>;

export default function Practise() {
  const { go } = useNav();
  const { isAdmin } = useAuth();
  const { me, load } = useMe();
  const [chats, setChats] = useState<ChatSummary[] | null>(null), [own, setOwn] = useState<OwnScenario[]>([]);
  const [starting, setStarting] = useState(""), [form, setForm] = useState<OwnScenario | "new" | null>(null);
  const loadOwn = () => api<{ scenarios: OwnScenario[] }>("GET", "/api/scenarios").then((r) => setOwn(r.scenarios), () => {});
  useEffect(() => { listChats().then(setChats, () => setChats([])); void loadOwn(); }, []);
  useAddRequest(() => setForm("new"));
  if (!me || !chats) return <Loading />;

  if (!me.profile) return <div className="mx-auto max-w-4xl"><PageHeader title={t("What would you like to practise?")} description={t("You can change all of this later in Settings.")} />
    <Section title={<><Sparkles className="size-4" />{t("Your practice")}</>}><ProfileForm profile={null} label={t("Start practising")} onSaved={() => void load().then(() => window.scrollTo(0, 0))} /></Section></div>;

  const p = me.profile, here = chats.filter((c) => c.target === p.target);
  const done = new Set(here.filter((c) => c.goals.length > 0 && c.goalsDone.length === c.goals.length).map((c) => c.scenario));
  const open = here.find((c) => !c.finished && c.mine > 0);
  // otherwise the next roleplay not done yet, in order
  const next = SCENARIOS.find((s) => !done.has(s.id)) ?? SCENARIOS[new Date().getDate() % SCENARIOS.length]!;
  const start = async (id: string) => {
    if (starting) return;
    setStarting(id);
    try { go(`chat/${(await startChat(id)).chat.id}`); } catch (e) { notify(said(e), true); setStarting(""); }
  };
  const off = !me.ai.ready || !!starting;
  const show = open ? { label: t("Go on where you were"), title: isOwn(open.scenario) ? open.title : t(open.title), text: isOwn(open.scenario) ? open.situation : t(open.situation), icon: scenarioIcon(isOwn(open.scenario) ? "own" : open.scenario), press: () => go(`chat/${open.id}`), ready: true }
    : { label: t("Next up"), title: t(next.title), text: t(next.situation), icon: scenarioIcon(next.id), press: () => void start(next.id), ready: me.ai.ready };

  return <>
    {!me.ai.ready && <Notice tone="warn" className="mb-4" title={t("Choose an AI to talk to")} action={isAdmin && <Button size="sm" variant="outline" onClick={() => go("settings")}>{t("Open Settings")}</Button>}>
      {isAdmin ? t("Pick Gemini or Claude with your own key, or Ollama on your Umbrel, in Settings → AI.") : t("An admin of this app can set it up in Settings → AI.")}</Notice>}
    <div className="mb-8"><Hero cover={<Cover hue={292} icon={show.icon} />} label={show.label} title={show.title} translateTitle={false} onOpen={show.ready ? show.press : undefined} note={<span translate="no">{show.text}</span>}
      kicker={<><Flag code={languageOf(p.target).country} name={languageName(p.target)} /><span translate="no">{languageName(p.target)} · {p.level}</span></>}
      action={<Button size="sm" className="bg-white text-neutral-900 hover:bg-white/90" disabled={!show.ready || !!starting} onClick={show.press}>{starting ? <Loader2 className="animate-spin" /> : <MessageCircle />}{open ? t("Go on") : t("Start")}</Button>}>
      <HeroCell label={t("Streak")} value={me.streak} unit={t(me.streak === 1 ? "day" : "days")} />
      <HeroCell label={t("Today")} value={`${me.today} / ${p.dailyGoal}`} unit={t("messages")} />
      <HeroCell label={t("To review")} value={me.due} unit={t(me.due === 1 ? "word" : "words")} />
    </Hero></div>
    <PageHeader under title={t("Choose a situation")} description={me.due > 0 ? undefined : t("Each roleplay has three goals. The AI starts, you answer, and every message is checked.")}
      action={me.due > 0 && <Button variant="outline" onClick={() => go("words")}>{plural(me.due, "Review {n} word", "Review {n} words")}</Button>} />
    <div className="flex flex-col gap-7">
      <Group title={t("Your own")} action={<Button size="sm" variant="ghost" onClick={() => setForm("new")}><Plus />{t("Make a roleplay")}</Button>}>
        <Tile id="free" title={t("Free conversation")} text={t("A relaxed chat about anything you like.")} busy={starting === "free"} disabled={off} onStart={() => void start("free")} />
        {own.map((s) => <Tile key={s.id} id={s.id} own title={s.title} text={s.situation} busy={starting === s.id} disabled={off} onStart={() => void start(s.id)} onEdit={() => setForm(s)} />)}
      </Group>
      {SCENARIO_GROUPS.map((g) => <Group key={g} title={t(g)}>{SCENARIOS.filter((s) => s.group === g).map((s) => <Tile key={s.id} id={s.id} title={t(s.title)} text={t(s.situation)} done={done.has(s.id)} busy={starting === s.id} disabled={off} onStart={() => void start(s.id)} />)}</Group>)}
    </div>
    {form && <ScenarioForm scenario={form === "new" ? undefined : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); void loadOwn(); }} />}
  </>;
}
