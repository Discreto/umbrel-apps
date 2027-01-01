/** Settings → AI (admins): who answers in the conversations. */
import { Download, Loader2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, Notice, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { said, useMe } from "@/lib/practice";
import { notify } from "@/lib/toast";

type Provider = "none" | "gemini" | "anthropic" | "ollama";
interface Choice { provider: Provider; geminiModel: string; claudeModel: string; ollamaUrl: string; ollamaModel: string }
interface Ai extends Choice { defaultOllamaUrl: string; geminiModels: string[]; claudeModels: string[]; ollamaModels: { name: string; size: string; note: string }[]; pulls: { model: string; status: string; percent: number | null; error: string }[] }
const ABOUT: Record<Provider, string> = {
  none: "Nothing is sent anywhere until you choose.",
  gemini: "Answers within seconds and can listen to you speaking. Your conversations and recordings go to Google.",
  anthropic: "Answers within seconds. Your conversations go to Anthropic. Speaking uses your browser's speech recognition.",
  ollama: "Your conversations stay on your Umbrel. Answers take longer, often half a minute or more, and corrections are less reliable.",
};

/** managed: MyKeys has the keys, so only what works now is offered: an AI with a key, and Ollama when it answers. */
export function AiSettings({ keys, managed }: { keys: Record<string, { keySet: boolean }> | null; managed: boolean }) {
  const [ai, setAi] = useState<Ai | null>(null), [here, setHere] = useState<string[] | null>(null), [problem, setProblem] = useState(""), [url, setUrl] = useState("");
  const [busy, setBusy] = useState(""), { me, load: loadMe } = useMe();
  const take = (a: Ai) => { setAi(a); setUrl(a.ollamaUrl); };
  const load = () => api<Ai>("GET", "/api/settings/ai").then((a) => { take(a); return a; });
  const look = () => api<{ models: string[] }>("GET", "/api/settings/ai/models").then((r) => { setHere(r.models); setProblem(""); }, (e) => { setHere(null); setProblem(said(e)); });
  useEffect(() => { load().then((a) => { if (a.provider === "ollama" || managed) void look(); }, () => {}); void loadMe(); }, [keys, managed]);
  const pulling = !!ai?.pulls.some((p) => !p.error && p.status !== "success");
  useEffect(() => { if (!pulling) return; const h = setInterval(() => { void load().catch(() => undefined); void look(); }, 3000); return () => clearInterval(h); }, [pulling]);
  if (!ai) return null;
  const save = async (change: Partial<Choice>) => {
    setBusy("save");
    const { provider, geminiModel, claudeModel, ollamaUrl, ollamaModel } = ai;
    try { const a = await api<Ai>("PUT", "/api/settings/ai", { provider, geminiModel, claudeModel, ollamaUrl, ollamaModel, ...change }); take(a); notify(t("Saved")); void loadMe(); if (a.provider === "ollama") void look(); } catch (e) { notify(said(e), true); }
    setBusy("");
  };
  const test = async () => { setBusy("test"); try { await api("POST", "/api/settings/ai/test", {}); notify(t("It works")); } catch (e) { notify(said(e), true); } setBusy(""); };
  const pull = async (model: string) => { try { await api("POST", "/api/settings/ai/pull", { model }); await load(); } catch (e) { notify(said(e), true); } };
  const has = (m: string) => !!here?.some((x) => x === m || x === `${m}:latest`);
  const rows = [...ai.ollamaModels, ...[...new Set([...(here ?? []), ai.ollamaModel])].filter((n) => !ai.ollamaModels.some((m) => m.name === n)).map((name) => ({ name, size: "", note: "" }))];
  const noKey = (ai.provider === "gemini" || ai.provider === "anthropic") && keys && !keys[ai.provider]?.keySet;
  const offered = (v: Provider) => v === "none" || v === ai.provider || !managed || (v === "ollama" ? !!here : !!keys?.[v]?.keySet);
  return <Section title={<><Sparkles className="size-4" />{t("AI")}</>} description={t("The AI you talk to. It is the same for everyone with an account here.")} contentClassName="flex flex-col gap-4">
    <div className="segmented self-start" role="group" aria-label={t("AI")}>{([["none", "None"], ["gemini", "Gemini"], ["anthropic", "Claude"], ["ollama", "Ollama"]] as const).filter(([v]) => offered(v)).map(([v, l]) => <button key={v} type="button" disabled={!!busy} aria-pressed={ai.provider === v} onClick={() => v !== ai.provider && void save({ provider: v })}>{v === "none" ? t(l) : <span translate="no">{l}</span>}</button>)}</div>
    <p className="text-sm text-muted-foreground">{t(ABOUT[ai.provider])}</p>
    {noKey && <Notice tone="warn">{t(managed ? "MyKeys has no key for this AI now. Choose another one, or add the key in MyKeys." : "Add the key under Connections → APIs to start.")}</Notice>}
    {(ai.provider === "gemini" || ai.provider === "anthropic") && <Field label={t("Model")} className="max-w-sm"><NativeSelect translate="no" disabled={!!busy} value={ai.provider === "gemini" ? ai.geminiModel : ai.claudeModel} onChange={(e) => void save(ai.provider === "gemini" ? { geminiModel: e.target.value } : { claudeModel: e.target.value })}>
      {(ai.provider === "gemini" ? [...new Set([...ai.geminiModels, ai.geminiModel])] : ai.claudeModels).map((m) => <NativeSelectOption key={m} value={m}>{m}</NativeSelectOption>)}</NativeSelect></Field>}
    {ai.provider === "ollama" && <>
      {problem && <Notice tone="warn">{problem}</Notice>}
      <div className="flex flex-col divide-y rounded-lg border text-sm">{rows.map((m) => { const p = ai.pulls.find((x) => x.model === m.name), on = ai.ollamaModel === m.name, going = p && !p.error && p.status !== "success"; return <div key={m.name} className="flex min-h-12 items-center gap-3 px-3 py-2">
        <span className="min-w-0 flex-1"><span className="font-medium" translate="no">{m.name}</span>{(m.size || m.note) && <span className="block text-muted-foreground">{[t(m.size), t(m.note)].filter(Boolean).join(". ")}</span>}{p?.error && <span className="block text-destructive">{t(p.error)}</span>}</span>
        {going ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{p.percent !== null ? `${p.percent}%` : t("Starting…")}</span> : here && !has(m.name) && <Button size="sm" variant="outline" className="shrink-0" onClick={() => void pull(m.name)}><Download />{t("Download")}</Button>}
        {on ? <span className="shrink-0 rounded-full bg-positive/10 px-2 py-0.5 text-xs whitespace-nowrap text-positive">{t("In use")}</span> : has(m.name) && <Button size="sm" variant="ghost" className="shrink-0" disabled={!!busy} onClick={() => void save({ ollamaModel: m.name })}>{t("Use")}</Button>}</div>; })}</div>
      <form className="flex max-w-xl items-end gap-2" onSubmit={(e) => { e.preventDefault(); void save({ ollamaUrl: url.trim() || ai.defaultOllamaUrl }); }}><Field label={t("Ollama's address")} className="min-w-0 flex-1"><Input value={url} maxLength={300} spellCheck={false} onChange={(e) => setUrl(e.target.value)} placeholder={ai.defaultOllamaUrl} /></Field>
        <Button type="submit" variant="secondary" disabled={!!busy || url.trim() === ai.ollamaUrl}>{t("Save")}</Button></form></>}
    {me?.ai.ready && <div><Button variant="outline" disabled={!!busy} onClick={() => void test()}>{busy === "test" && <Loader2 className="animate-spin" />}{t("Test the AI")}</Button></div>}
  </Section>;
}
