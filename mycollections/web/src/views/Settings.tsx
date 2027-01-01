/** Settings: the AI behind "Suggest from the photo" (with its web research), then the shared sections in the kit's tabs and order (SettingsPage). */
import { GoogleAnswer, GoogleBlocked } from "@/components/google-refusal";
import type { GoogleRefusal } from "@/lib/collections";
import { ChevronDown, Download, HardDrive, KeyRound, LogOut, MonitorSmartphone, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState, type ComponentProps } from "react";
import { RecoveryCodes } from "@/components/kit/auth";
import { Field, FormGrid, Section, tableHead } from "@/components/kit/blocks";
import { ACTIVITY_PAGE, ActivitySection, SettingsPage, SignedInDevices } from "@/components/kit/settings";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, download, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { fmtDate, num } from "@/lib/format";
import { notify } from "@/lib/toast";
import { PeopleSettings } from "@/components/people";
import { PublicAddressSettings } from "@/components/public-address";
import { PocketIdSettings } from "@/components/sso";
import { ApiSettings, SEARCH_NAME, useApis, type ApiState, type SearchProvider } from "@/components/apis";

interface SessionRow { current: boolean; createdAt: number; lastSeenAt: number; ip: string; userAgent: string }
interface EventRow { ts: number; event: string; ip: string; requestId: string }

const EVENT_TEXT: Record<string, string> = {
  setup: "Account created", login_ok: "Signed in", login_failed: "Wrong password", login_throttled: "Sign-in slowed down after wrong passwords", lockout: "Sign-in paused after wrong passwords",
  logout: "Signed out", logout_others: "Other devices signed out", password_change: "Password changed", recovery_used: "Password reset with a recovery code",
  recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made", reauth_ok: "Password confirmed", reauth_failed: "Password confirmation failed",
  settings_change: "Settings changed", export: "Data exported", delete: "Something deleted", delete_all: "All data deleted",
  collection_added: "Collection added", item_added: "Item added", photo_added: "Photo added", photo_edited: "Photo edited", photo_rejected: "Photo refused (not an image)", ai_description: "AI description suggested",
  csrf_refused: "Request from another site refused", auth_refused: "Request without sign-in refused",
  signup_requested: "Account requested",
  sso_login_ok: "Signed in with Pocket ID", sso_failed: "Pocket ID sign-in refused", sso_linked: "Pocket ID linked", sso_unlinked: "Pocket ID unlinked",
  user_approved: "Account request approved",
  user_rejected: "Account request turned down",
  user_changed: "Someone's role or access changed",
  user_created: "Person added",
  user_deleted: "Person removed",
  password_reset_by_admin: "Password set by an admin",
  owner_reset_started: "Owner password reset started",
  password_reset_by_owner: "Password reset by the server's owner",
  permission_denied: "Access refused",
};
const device = (ua: string) => /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
const browser = (ua: string) => /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";

export default function Settings() {
  const { isAdmin } = useAuth();
  const shared = { people: <PeopleSettings />, pocketId: <PocketIdSettings />, security: <SecuritySettings />,
    activity: <ActivitySettings />, data: <YourData /> };
  return isAdmin ? <AdminSettings {...shared} publicAddress={<PublicAddressSettings />} /> : <SettingsPage {...shared} />;
}

/** The AI card and APIs share the keys' state, so a key added under APIs shows up at once. */
function AdminSettings(shared: ComponentProps<typeof SettingsPage>) {
  const { apis, setApis, reload, myKeys } = useApis();
  const [use, setUse] = useState<{ ai: string; search: string }>({ ai: "", search: "" });
  const [tick, setTick] = useState(0);
  const uses: Record<string, string> = {};
  if (use.ai === "anthropic" || use.ai === "gemini") uses[use.ai] = "In use for AI descriptions.";
  if (use.search && use.search !== "none") uses[use.search] = "In use for web research.";
  return <SettingsPage {...shared}
    app={<AiSettings apis={apis} managed={!!myKeys?.managed} tick={tick} onUse={(u) => setUse((was) => ({ ...was, ...u }))} />}
    apis={<ApiSettings apis={apis} setApis={setApis} uses={uses} myKeys={myKeys} onChange={() => { void reload(); setTick((n) => n + 1); }} />} />;
}

interface Ai { provider: "ollama" | "anthropic" | "gemini"; geminiModel: string; geminiModels: string[]; queue?: boolean; confirmReading?: boolean; googleSearch?: boolean; ollamaUrl: string; ollamaModel: string; ollamaTextModel: string; claudeModel: string; keySet: boolean; keyHint: string;
  visionModels: { name: string; size: string; note: string }[]; textModels: { name: string; size: string; note: string }[]; claudeModels: string[]; pulls: { model: string; status: string; percent: number | null; error: string }[];
  /** 1.20.6: Gemini requests counted on this Umbrel, and the caps on Google searches */
  geminiUsage?: { all: { day: number; month: number }; grounded: { day: number; month: number }; refused: { day: number; month: number }; failed: { day: number; month: number }; caps: { groundedDay: number; groundedMonth: number }; left: { day: number; month: number }; resets: { day: string; month: string } }; googleRefusal?: GoogleRefusal | null }
type AiChoice = Pick<Ai, "provider" | "ollamaUrl" | "ollamaModel" | "ollamaTextModel" | "claudeModel" | "geminiModel">;
interface Search { provider: SearchProvider; ready: Exclude<SearchProvider, "none">[] }
interface ModelRow { name: string; size: string; note: string }

/** managed: MyKeys has the keys, so only what works now is offered: an AI with a key, and Ollama when it answers.
 *  One card for "Suggest from the photo": who writes (Ollama on this Umbrel, private; or Claude, the photo goes to
 *  Anthropic), which model, and whether facts are checked on the web. Each choice is saved as soon as it is made.
 *  With AI Queue the Ollama address is the default and stays out of sight. */
function AiSettings({ apis, managed, tick, onUse }: { apis: ApiState | null; managed: boolean; tick: number; onUse: (u: { ai?: string; search?: string }) => void }) {
  const [ai, setAi] = useState<Ai | null>(null);
  const [f, setF] = useState<AiChoice | null>(null);
  const [url, setUrl] = useState(""), [otherServer, setOtherServer] = useState(false), [other, setOther] = useState("");
  const [have, setHave] = useState<string[] | null>(null), [haveErr, setHaveErr] = useState("");
  const [vision, setVision] = useState<Record<string, boolean | null>>({});
  const [search, setSearch] = useState<Search | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const a = await api<Ai>("GET", "/api/settings/ai");
    setAi(a); onUse({ ai: a.provider });
    const choice = { provider: a.provider, ollamaUrl: a.ollamaUrl, ollamaModel: a.ollamaModel, ollamaTextModel: a.ollamaTextModel, claudeModel: a.claudeModel, geminiModel: a.geminiModel };
    setF(choice); setUrl(a.ollamaUrl);
    return a;
  };
  const check = () => api<{ models: string[]; vision?: Record<string, boolean | null> }>("GET", "/api/settings/ai/models").then((r) => { setHave(r.models); setVision(r.vision ?? {}); setHaveErr(""); }, (e) => { setHave(null); setHaveErr(errorText(e)); });
  const loadSearch = () => api<Search>("GET", "/api/settings/search").then((r) => { setSearch(r); onUse({ search: r.provider }); }, () => {});
  useEffect(() => { void load().then((a) => { if (a.provider === "ollama") void check(); }, () => {}); }, []);
  useEffect(() => { if (managed) void check(); }, [managed]);
  useEffect(() => { void loadSearch(); }, [tick, apis]);
  useEffect(() => { if (!ai?.pulls.some((p) => !p.error && p.status !== "success")) return; const h = setInterval(() => { void load(); void check(); }, 3000); return () => clearInterval(h); }, [ai?.pulls]);
  if (!ai || !f) return null;

  const save = async (change: Partial<AiChoice>) => {
    const next = { ...f, ...change };
    setBusy(true); setF(next);
    try { await api("PUT", "/api/settings/ai", next); await load(); notify("Saved"); if (next.provider === "ollama") void check(); }
    catch (e) { setF(f); setUrl(f.ollamaUrl); notify(errorText(e), true); } finally { setBusy(false); }
  };
  const saveSearch = async (provider: SearchProvider) => {
    if (!search || provider === search.provider) return;
    try { await api("PUT", "/api/settings/search", { provider }); await loadSearch(); notify("Saved"); } catch (e) { notify(errorText(e), true); }
  };
  const saveConfirm = async (on: boolean) => {
    if (!!ai.confirmReading === on) return;
    try { await api("PUT", "/api/settings/ai/confirm-reading", { on }); await load(); notify("Saved"); } catch (e) { notify(errorText(e), true); }
  };
  const saveGoogle = async (on: boolean) => {
    if (!!ai.googleSearch === on) return;
    try { await api("PUT", "/api/settings/ai/google-search", { on }); await load(); notify("Saved"); } catch (e) { notify(errorText(e), true); }
  };
  const pull = async (model: string) => { try { await api("POST", "/api/settings/ai/pull", { model }); notify("Downloading the model into Ollama"); await load(); } catch (e) { notify(errorText(e), true); } };

  const textOnly = (name: string) => vision[name] === false;
  const isHere = (name: string) => !!have?.some((m) => m === name || m.split(":")[0] === name && !name.includes(":"));
  const known = (name: string) => ai.visionModels.find((m) => m.name === name);
  // the short list: the vision models in Ollama and the chosen one; with none downloaded yet, the recommended one too
  const readers = (have ?? []).filter((n) => !textOnly(n));
  const main: ModelRow[] = [...new Set([...readers, ...(isHere(f.ollamaModel) ? [] : [f.ollamaModel]), ...(readers.length ? [] : [ai.visionModels[0]!.name])])]
    .map((name) => ({ name, size: known(name)?.size ?? "", note: known(name)?.note ?? (vision[name] === true ? "Reads photos." : "") }));
  // "More models": the other suggested vision models, and the ones in Ollama that only read text
  const more: ModelRow[] = [
    ...ai.visionModels.filter((m) => !main.some((x) => x.name === m.name)),
    ...(have ?? []).filter(textOnly).map((name) => ({ name, size: "", note: "Only reads text: can't describe photos." })),
  ];
  const modelRow = (m: ModelRow) => {
    const p = ai.pulls.find((x) => x.model === m.name), here = isHere(m.name), chosen = f.ollamaModel === m.name;
    return <div key={m.name} className="flex items-center gap-3 px-3 py-2">
      <span className="min-w-0 flex-1"><span className="font-medium" translate="no">{m.name}</span> <span className="text-muted-foreground">{[m.size, m.note].filter(Boolean).map((x) => `· ${x}`).join(" ")}</span></span>
      {!here && (p && !p.error && p.status !== "success" ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{p.percent !== null ? `${p.percent}%` : p.status}</span>
        : have && <Button size="sm" variant="outline" className="shrink-0" onClick={() => void pull(m.name)}><Download />Download</Button>)}
      {!textOnly(m.name) && (chosen ? <span className="shrink-0 rounded-full bg-positive/10 px-2 py-0.5 text-xs text-positive">In use</span>
        : <Button size="sm" variant="ghost" className="shrink-0" disabled={busy} onClick={() => void save({ ollamaModel: m.name })}>Use</Button>)}
    </div>;
  };
  const pulling = ai.pulls.find((p) => (p.model === f.ollamaModel || p.model === f.ollamaTextModel) && p.error);
  // the text model (1.9.0): the suggested ones, the text-only ones in Ollama, and the chosen one
  const writers = [...new Set([...ai.textModels.map((m) => m.name), ...(have ?? []).filter(textOnly), ...(f.ollamaTextModel ? [f.ollamaTextModel] : [])])];
  const writerPull = f.ollamaTextModel ? ai.pulls.find((p) => p.model === f.ollamaTextModel && !p.error && p.status !== "success") : undefined;
  const writerNote = ai.textModels.find((m) => m.name === f.ollamaTextModel);
  const choices = search ? [...new Set([...search.ready, ...(search.provider !== "none" ? [search.provider] : [])])] as Exclude<SearchProvider, "none">[] : [];
  const row = "flex flex-col gap-3 border-t pt-5";
  const offered = (p: AiChoice["provider"]) => p === f.provider || !managed || (p === "ollama" ? !!have : !!apis?.[p]?.keySet);
  const keyGone = managed && f.provider !== "ollama" && apis && !apis[f.provider]?.keySet;
  const searchGone = managed && !!search && search.provider !== "none" && !(search.ready as string[]).includes(search.provider);

  return <Section title={<><Sparkles className="size-4" />AI</>} contentClassName="flex flex-col gap-5"
    description="“Suggest from the photo” asks an AI to describe an item and can check the facts on the web.">
    <div className="flex flex-col gap-3">
      <div className="text-sm font-medium">Who describes the photo</div>
      <div className="segmented self-start" role="group" aria-label="AI provider">
        {offered("ollama") && <button type="button" disabled={busy} aria-pressed={f.provider === "ollama"} onClick={() => f.provider !== "ollama" && void save({ provider: "ollama" })}>Ollama (on your Umbrel)</button>}
        {offered("gemini") && <button type="button" disabled={busy} aria-pressed={f.provider === "gemini"} onClick={() => f.provider !== "gemini" && void save({ provider: "gemini" })}>Gemini (Google, cloud)</button>}
        {offered("anthropic") && <button type="button" disabled={busy} aria-pressed={f.provider === "anthropic"} onClick={() => f.provider !== "anthropic" && void save({ provider: "anthropic" })}>Claude (Anthropic, cloud)</button>}
      </div>
      <p className="text-sm text-muted-foreground">{f.provider === "ollama" ? "Photos stay on your Umbrel. Slower." : f.provider === "gemini" ? "Quick, but the photo goes to Google." : "Quicker, but the photo goes to Anthropic."}</p>
      {keyGone && <p className="text-sm text-destructive">{t("MyKeys has no key for this AI now. Choose another one, or add the key in MyKeys.")}</p>}
    </div>

    {f.provider === "ollama" ? <div className={row}>
      <div className="text-sm font-medium">Model</div>
      {ai.queue && !otherServer
        ? <p className="text-sm text-muted-foreground">Ollama, through AI Queue: your apps take turns with Ollama, and each shows who is ahead. <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => setOtherServer(true)}>Use another Ollama server</button></p>
        : <Field label="Ollama address" className="max-w-md" hint={ai.queue ? "Clear it to go back to AI Queue." : "On Umbrel, with Ollama from the App Store: http://ollama_ollama_1:11434"}>
          <Input value={url} onChange={(e) => setUrl(e.target.value)} onBlur={() => url !== f.ollamaUrl && void save({ ollamaUrl: url })}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} spellCheck={false} /></Field>}
      {!have && haveErr && <p className="text-sm text-muted-foreground">{haveErr}</p>}
      {!isHere(f.ollamaModel) && have && <p className="text-sm text-muted-foreground">The chosen model isn't in Ollama yet: download it below.</p>}
      {textOnly(f.ollamaModel) && <p className="text-sm text-destructive">{t("{x} only reads text: it can't describe photos. Pick a model that reads photos.", { x: f.ollamaModel })}</p>}
      <div className="flex flex-col divide-y rounded-lg border text-sm">{main.map(modelRow)}</div>
      {pulling && <p className="text-sm text-destructive">{pulling.error}</p>}
      <Collapsible className="group/more">
        <CollapsibleTrigger asChild><Button variant="ghost" size="sm" className="-ml-2">More models<ChevronDown className="transition-transform group-data-[state=open]/more:rotate-180" /></Button></CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-3 pt-2">
          {more.length > 0 && <div className="flex flex-col divide-y rounded-lg border text-sm">{more.map(modelRow)}</div>}
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (other.trim()) void save({ ollamaModel: other.trim() }).then(() => setOther("")); }}>
            <Field label="Another model" hint="Any vision model from ollama.com/library, e.g. qwen2.5vl:7b" className="w-full sm:w-80"><Input value={other} onChange={(e) => setOther(e.target.value)} spellCheck={false} /></Field>
            <Button type="submit" variant="secondary" disabled={busy || !other.trim()}>Use</Button>
          </form>
        </CollapsibleContent>
      </Collapsible>
      <Field label="Text model (reads the web pages and writes)" className="max-w-md"
        hint={writerNote ? writerNote.note : "The vision model reads the photo; a smaller text model can do the rest a little faster."}>
        <div className="flex items-center gap-2">
          <select className="h-9 min-w-0 flex-1 rounded-md border bg-transparent px-3 text-sm" disabled={busy} value={f.ollamaTextModel} onChange={(e) => void save({ ollamaTextModel: e.target.value })}>
            <option value="">{t("Same as the vision model")}</option>
            {writers.map((m) => <option key={m} value={m} translate="no">{m}</option>)}
          </select>
          {f.ollamaTextModel && have && !isHere(f.ollamaTextModel) && (writerPull
            ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{writerPull.percent !== null ? `${writerPull.percent}%` : writerPull.status}</span>
            : <Button size="sm" variant="outline" className="shrink-0" onClick={() => void pull(f.ollamaTextModel)}><Download />Download</Button>)}
        </div>
      </Field>
      {f.ollamaTextModel && have && !isHere(f.ollamaTextModel) && !writerPull && <p className="text-sm text-muted-foreground">{t("Until {x} is downloaded, the vision model writes.", { x: f.ollamaTextModel })}</p>}
    </div> : f.provider === "gemini" ? <div className={row}>
      <Field label="Model" className="max-w-md" hint={apis?.gemini?.keySet ? t("Gemini key saved ({x}) in Connections → APIs.", { x: apis.gemini.keyHint }) : managed ? undefined : "Add your Gemini key in Connections → APIs."}>
        <select className="h-9 rounded-md border bg-transparent px-3 text-sm" disabled={busy} value={f.geminiModel} onChange={(e) => void save({ geminiModel: e.target.value })}>
          {[...new Set([...ai.geminiModels, f.geminiModel])].map((m) => <option key={m} value={m} translate="no">{m}</option>)}</select></Field>
      <div className="text-sm font-medium">Search with Google</div>
      <div className="segmented self-start" role="group" aria-label="Search with Google">
        <button type="button" aria-pressed={!ai.googleSearch} onClick={() => void saveGoogle(false)}>Off</button>
        <button type="button" aria-pressed={!!ai.googleSearch} onClick={() => void saveGoogle(true)}>On</button>
      </div>
      <p className="text-sm text-muted-foreground">When on, Gemini searches Google itself, as in the Gemini app, and the app reads and checks the pages it finds. Google gives 5,000 of these searches a month free, then bills them to your Gemini key. Off uses the web search below.</p>
      {ai.geminiUsage && <GeminiUsage usage={ai.geminiUsage} refusal={ai.googleRefusal ?? null} onSaved={() => void load()} />}
    </div> : <div className={row}>
      <Field label="Model" className="max-w-md" hint={apis?.anthropic?.keySet ? `Anthropic key saved (${apis.anthropic.keyHint}) in Connections → APIs.` : managed ? undefined : "Add your Anthropic key in Connections → APIs."}>
        <select className="h-9 rounded-md border bg-transparent px-3 text-sm" disabled={busy} value={f.claudeModel} onChange={(e) => void save({ claudeModel: e.target.value })}>{ai.claudeModels.map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
    </div>}

    {search && <div className={row}>
      <div className="text-sm font-medium">Check the facts on the web</div>
      {choices.length ? <div className="segmented self-start" role="group" aria-label="Web search">
        <button type="button" aria-pressed={search.provider === "none"} onClick={() => void saveSearch("none")}>Off</button>
        {choices.map((p) => <button key={p} type="button" aria-pressed={search.provider === p} onClick={() => void saveSearch(p)} translate="no">{SEARCH_NAME[p]}</button>)}
      </div> : null}
      <p className="text-sm text-muted-foreground">{choices.length ? "Only the search words (never the photos) go to the search service, and the suggestion lists its sources." : managed ? "Add a key for Tavily, RapidAPI, Brave Search or Serper in MyKeys, then choose it here." : "Add a web search API in Connections → APIs (Tavily, RapidAPI, Brave Search or Serper), then choose it here. SearXNG on your network works too, when the app's SEARXNG_URL is set."}</p>
      {searchGone && <p className="text-sm text-destructive">{t("MyKeys has no key for this search service now. Choose another one, or add the key in MyKeys.")}</p>}
    </div>}
    <div className={row}>
      <div className="text-sm font-medium">Confirm what the AI read before searching</div>
      <div className="segmented self-start" role="group" aria-label="Confirm what the AI read before searching">
        <button type="button" aria-pressed={!ai.confirmReading} onClick={() => void saveConfirm(false)}>Off</button>
        <button type="button" aria-pressed={!!ai.confirmReading} onClick={() => void saveConfirm(true)}>On</button>
      </div>
      <p className="text-sm text-muted-foreground">When on, Suggest from the photo stops after reading the photo, so you can correct the category, country and inscriptions before anything is searched. Off is quicker for many items in a row.</p>
    </div>
  </Section>;
}

function SecuritySettings() {
  const { refresh, user } = useAuth();
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [codes, setCodes] = useState<string[] | null>(null);
  const load = () => {
    api<{ sessions: SessionRow[] }>("GET", "/api/auth/sessions").then((r) => setSessions(r.sessions), () => {});
    api<{ remaining: number }>("GET", "/api/auth/recovery-codes/status").then((r) => setLeft(r.remaining), () => {});
  };
  useEffect(load, []);

  return <Section title={<><ShieldCheck className="size-4" />Security</>} contentClassName="flex flex-col gap-6"
    description="Your own password protects the app, also when Umbrel's login is switched off or the app is opened over Tor or another device on your network.">
    {user?.hasPassword !== false && <form className="change-password flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (pw.next !== pw.again) return notify("The two new passwords don't match", true);
      try { await api("POST", "/api/auth/password", { currentPassword: pw.current, newPassword: pw.next }); notify("Password changed. Other devices are signed out."); setPw({ current: "", next: "", again: "" }); await refresh(); load(); }
      catch (err) { notify(errorText(err), true); }
    }}>
      <div className="text-sm font-medium">Change password</div>
      <FormGrid>
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} maxLength={128} /></Field>
        <Field label="New password"><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} minLength={12} maxLength={128} /></Field>
        <Field label="New password again"><Input type="password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} maxLength={128} /></Field>
      </FormGrid>
      <div><Button type="submit" variant="secondary" disabled={!pw.current || !pw.next}><KeyRound />Change password</Button></div>
    </form>}

    <div className="flex flex-col gap-3 border-t pt-5">
      <div className="text-sm font-medium">Recovery codes <span className="font-normal text-muted-foreground">· {left !== null ? `${left} left` : ""}</span></div>
      <p className="text-sm text-muted-foreground">If you forget your password, a recovery code lets you set a new one. Making new codes cancels the old ones.</p>
      {codes ? <div className="max-w-md"><RecoveryCodes codes={codes} doneLabel="Done" onDone={() => { setCodes(null); load(); }} /></div>
        : <div><Button variant="secondary" onClick={async () => {
          try { const r = await api<{ recoveryCodes: string[] }>("POST", "/api/auth/recovery-codes"); setCodes(r.recoveryCodes); } catch (err) { notify(errorText(err), true); }
        }}>Make new codes</Button></div>}
    </div>

    <SignedInDevices className="border-t pt-5" count={sessions ? sessions.length : null}
      action={sessions && sessions.length > 1 && <Button size="sm" variant="outline" onClick={async () => {
          try { const r = await api<{ signedOut: number }>("POST", "/api/auth/logout-others"); notify(`Signed out ${r.signedOut} other device${r.signedOut === 1 ? "" : "s"}`); load(); } catch (err) { notify(errorText(err), true); }
        }}><LogOut />Sign out other devices</Button>}>
      <div className="flex flex-col divide-y rounded-lg border">{sessions?.map((s, i) => <div key={i} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <MonitorSmartphone className="size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1"><div className="font-medium">{device(s.userAgent)} {browser(s.userAgent) && `· ${browser(s.userAgent)}`} {s.current && <span className="ml-1 rounded-full bg-positive/10 px-2 py-0.5 text-xs text-positive">this device</span>}</div>
          <div className="text-xs text-muted-foreground">Signed in {fmtDate(s.createdAt)} · last active {fmtDate(s.lastSeenAt)}{s.ip ? ` · ${s.ip}` : ""}</div></div>
      </div>)}</div>
    </SignedInDevices>
  </Section>;
}

/** Settings → Activity: the security log, newest first, a page at a time. */
function ActivitySettings() {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [offset, setOffset] = useState(0);
  useEffect(() => { api<{ events: EventRow[] }>("GET", `/api/security/events?limit=${ACTIVITY_PAGE}&offset=${offset}`).then((r) => setEvents(r.events), () => {}); }, [offset]);
  return <ActivitySection>
      <div className="activity-log overflow-x-auto rounded-lg border [&_[data-slot=table-container]]:overflow-visible"><Table>
        <TableHeader className={`sticky top-0 ${tableHead} [&_th]:bg-container-inset`}><TableRow><TableHead>When</TableHead><TableHead>What</TableHead><TableHead>From</TableHead></TableRow></TableHeader>
        <TableBody>{events.length ? events.map((e) => <TableRow key={e.requestId + e.ts + e.event}>
          <TableCell className="text-muted-foreground">{fmtDate(e.ts)}</TableCell>
          <TableCell className={/failed|lockout|refused|throttled|injection/.test(e.event) ? "text-negative" : ""}>{EVENT_TEXT[e.event] || e.event}</TableCell>
          <TableCell className="text-muted-foreground">{e.ip}</TableCell></TableRow>)
          : <TableRow><TableCell colSpan={3} className="h-14 text-center text-muted-foreground">Nothing yet.</TableCell></TableRow>}</TableBody>
      </Table></div>
      {(offset > 0 || events.length === ACTIVITY_PAGE) && <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - ACTIVITY_PAGE))}>Newer</Button>
        <Button size="sm" variant="outline" disabled={events.length < ACTIVITY_PAGE} onClick={() => setOffset(offset + ACTIVITY_PAGE)}>Older</Button></div>}
  </ActivitySection>;
}

function YourData() {
  const [confirm, setConfirm] = useState("");
  return <Section title={<><HardDrive className="size-4" />Your data</>} contentClassName="flex flex-col gap-4"
    description="Export gives you your collections and items as one JSON file. They are stored in a SQLite database and the photos in the app’s data folder on your Umbrel, both included in Umbrel backups.">
    <div><Button onClick={() => void download("/api/export/all", "mycollections-export.json").catch((e) => notify(errorText(e), true))}><Download />Everything as JSON</Button></div>
    <form className="flex flex-wrap items-end gap-2 border-t pt-4" onSubmit={async (e) => {
      e.preventDefault();
      try { await api("POST", "/api/data/delete-all", { confirm }); setConfirm(""); notify("All collections were deleted"); } catch (err) { notify(errorText(err), true); }
    }}>
      <Field label="Type DELETE to confirm" hint="This removes all collections, items and photos. It can't be undone." className="w-full sm:w-96"><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></Field>
      <Button type="submit" variant="destructive" disabled={confirm !== "DELETE"}><Trash2 />Delete all data</Button>
    </form>
  </Section>;
}

/**
 * Gemini requests counted on this Umbrel (1.20.6): Google's API doesn't say how much quota is left, so this shows
 * what the app sent against the owner's caps (by default 1,500 Google searches a day, 5,000 a month), reset at
 * midnight Pacific Time and on the 1st. Past a cap, Google isn't asked until it resets. AI Studio has the real numbers.
 */
function GeminiUsage({ usage, refusal, onSaved }: { usage: NonNullable<Ai["geminiUsage"]>; refusal: GoogleRefusal | null; onSaved: () => void }) {
  const [day, setDay] = useState(String(usage.caps.groundedDay)), [month, setMonth] = useState(String(usage.caps.groundedMonth));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDay(String(usage.caps.groundedDay)); setMonth(String(usage.caps.groundedMonth)); }, [usage.caps.groundedDay, usage.caps.groundedMonth]);
  const changed = day !== String(usage.caps.groundedDay) || month !== String(usage.caps.groundedMonth);
  const valid = /^\d{1,7}$/.test(day) && /^\d{1,8}$/.test(month);
  const save = async () => {
    setBusy(true);
    try { await api("PUT", "/api/settings/ai/gemini-caps", { groundedDay: Number(day), groundedMonth: Number(month) }); onSaved(); notify("Saved"); }
    catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  const at = (iso: string) => fmtDate(Date.parse(iso));
  return <div className="flex flex-col gap-2 rounded-md border p-3">
    <div className="text-sm font-medium">{t("Gemini requests from this Umbrel")}</div>
    <div className="flex flex-col gap-1 text-sm tabular-nums">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5"><span className="whitespace-nowrap">{t("Google searches left")}</span>
        <span className="whitespace-nowrap"><b>{num(usage.left.day)}</b> {t("of {n} today", { n: num(usage.caps.groundedDay) })}</span>
        <span className="whitespace-nowrap"><b>{num(usage.left.month)}</b> {t("of {n} this month", { n: num(usage.caps.groundedMonth) })}</span></div>
      {([["Searches completed", usage.grounded], ["Refused by Google", usage.refused], ["Failed", usage.failed]] as const).map(([k, n]) => <div key={k} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-muted-foreground">
        <span className="whitespace-nowrap">{t(k)}</span><span className="whitespace-nowrap">{t("{n} today", { n: num(n.day) })}</span><span className="whitespace-nowrap">{t("{n} this month", { n: num(n.month) })}</span></div>)}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-muted-foreground"><span className="whitespace-nowrap">{t("All Gemini requests sent")}</span>
        <span className="whitespace-nowrap">{t("{n} today", { n: num(usage.all.day) })}</span>
        <span className="whitespace-nowrap">{t("{n} this month", { n: num(usage.all.month) })}</span></div>
    </div>
    {refusal && (refusal.kind === "blocked" ? <GoogleBlocked r={refusal} /> : <GoogleAnswer r={refusal} />)}
    <p className="text-xs text-muted-foreground">{t("Counted here, as Google's API doesn't report the quota left. Resets {d} (midnight Pacific Time) and {m}.", { d: at(usage.resets.day), m: at(usage.resets.month) })}{" "}
      <a href="https://aistudio.google.com/usage?timeRange=last-28-days&tab=rate-limit" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">{t("Usage and rate limits in Google AI Studio")}</a></p>
    <div className="flex flex-wrap items-end gap-2">
      <Field label={t("Limit a day")} className="w-32"><Input inputMode="numeric" value={day} disabled={busy} onChange={(e) => setDay(e.target.value.trim())} /></Field>
      <Field label={t("Limit a month")} className="w-32"><Input inputMode="numeric" value={month} disabled={busy} onChange={(e) => setMonth(e.target.value.trim())} /></Field>
      <Button variant="outline" disabled={busy || !changed || !valid} onClick={() => void save()}>{t("Save")}</Button>
    </div>
    <p className="text-xs text-muted-foreground">{t("When a limit is reached, Google Search through Gemini pauses until it resets and the web search runs instead.")}</p>
  </div>;
}
