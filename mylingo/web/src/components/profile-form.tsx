/** What someone practises: language, level, the language of the explanations and the daily goal. */
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { EXPLAIN, LANGUAGES, LEVEL_TEXT, LEVELS, type Explain, type Level } from "@shared/languages";
import { ErrorText, Field, FormGrid } from "@/components/kit/blocks";
import { Flag } from "@/components/kit/flag";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { currentLang, t } from "@/lib/i18n";
import { languageInText, myZone, said, saveProfile, type Profile } from "@/lib/practice";

const GOALS = [5, 10, 20, 40];
const EXPLAIN_LABEL: Record<Explain, string> = { "en-GB": "English", "pt-PT": "Português" };

export function ProfileForm({ profile, label, onSaved }: { profile: Profile | null; label: string; onSaved: (p: Profile) => void }) {
  const [f, setF] = useState<Profile>(profile ?? { target: "nl", level: "A2", explain: currentLang(), dailyGoal: 10, about: "", tz: myZone() });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const goals = GOALS.includes(f.dailyGoal) ? GOALS : [...GOALS, f.dailyGoal].sort((a, b) => a - b);
  return <form className="flex flex-col gap-5" onSubmit={async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    try { onSaved((await saveProfile({ ...f, tz: myZone() })).profile); } catch (err) { setError(said(err)); }
    setBusy(false);
  }}>
    <div className="flex flex-col gap-2"><span className="text-sm leading-none font-medium">{t("Language to practise")}</span>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" role="group" aria-label={t("Language to practise")}>
        {LANGUAGES.map((l) => <button key={l.id} type="button" aria-pressed={f.target === l.id} onClick={() => setF({ ...f, target: l.id })}
          className="flex h-11 items-center justify-center gap-2 rounded-xl border px-2 text-sm font-medium whitespace-nowrap hover:bg-accent aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:ring-1 aria-pressed:ring-primary"><Flag code={l.country} name={t(l.name)} />{t(l.name)}</button>)}</div></div>
    <FormGrid className="lg:grid-cols-3">
      <Field label={t("Your level in {x}", { x: languageInText(f.target) })}><NativeSelect value={f.level} onChange={(e) => setF({ ...f, level: e.target.value as Level })}>{LEVELS.map((l) => <NativeSelectOption key={l} value={l}>{l}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label={t("Explain mistakes in")}><NativeSelect translate="no" value={f.explain} onChange={(e) => setF({ ...f, explain: e.target.value as Explain })}>{EXPLAIN.map((x) => <NativeSelectOption key={x} value={x}>{EXPLAIN_LABEL[x]}</NativeSelectOption>)}</NativeSelect></Field>
      <Field label={t("Daily goal")}><NativeSelect value={f.dailyGoal} onChange={(e) => setF({ ...f, dailyGoal: Number(e.target.value) })}>{goals.map((n) => <NativeSelectOption key={n} value={n}>{t("{n} messages", { n })}</NativeSelectOption>)}</NativeSelect></Field>
    </FormGrid>
    <p className="-mt-3 text-xs text-muted-foreground">{f.level} · {t(LEVEL_TEXT[f.level])}</p>
    <Field label={t("About you (optional)")} hint={t("What you like, do or want to talk about. The AI uses it in conversations.")}><Textarea rows={2} maxLength={500} value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} /></Field>
    <ErrorText msg={error} />
    <div><Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{label}</Button></div>
  </form>;
}
