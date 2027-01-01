/** Settings: AI provider, how long CVs are kept, security (order and layout from the kit's SettingsPage) and your data. */
import { Flag } from "@/components/kit/flag";
import { regionName } from "@/lib/i18n";
import { Download, KeyRound, LogOut, MonitorSmartphone, Radar, ShieldCheck, Sparkles, Trash2, HardDrive } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ApiMenu, type ApiDef, type ApiStatus, type MyKeysInfo } from "@/components/kit/apis";
import { t } from "@/lib/i18n";
import { RecoveryCodes } from "@/components/kit/auth";
import { SearchSelect } from "@/components/kit/multi-select";
import { CheckRow, ErrorText, Field, FormGrid, Section, tableHead } from "@/components/kit/blocks";
import { ACTIVITY_PAGE, ActivitySection, SettingsPage, SignedInDevices } from "@/components/kit/settings";
import { Checkbox } from "@/components/ui/checkbox";
import { SOURCE_NAMES, type JobSettings } from "./Feed";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { jobsChanged } from "@/components/jobs-sidebar";
import { api, download, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { notify } from "@/lib/toast";
import { PeopleSettings } from "@/components/people";
import { NotificationSettings } from "@/components/notifications";
import { PublicAddressSettings } from "@/components/public-address";
import { PocketIdSettings } from "@/components/sso";

interface SettingsData { provider: "anthropic" | "ollama"; ollamaUrl: string; ollamaModel: string | null; ollamaUseGpu: boolean; aiKeySet: boolean; aiKeyHint: string | null; aiReady: boolean; model: string; allowedModels: string[];
  suggestedOllamaModels: { name: string; size: string; note: string }[] }
interface SessionRow { current: boolean; createdAt: number; lastSeenAt: number; ip: string; userAgent: string }
interface EventRow { ts: number; event: string; ip: string; requestId: string }

const EVENT_TEXT: Record<string, string> = {
  setup: "Account created", login_ok: "Signed in", login_failed: "Wrong password", login_throttled: "Sign-in slowed down after wrong passwords", lockout: "Sign-in paused after wrong passwords",
  logout: "Signed out", logout_others: "Other devices signed out", password_change: "Password changed", recovery_used: "Password reset with a recovery code",
  recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made", reauth_ok: "Password confirmed", reauth_failed: "Password confirmation failed",
  settings_change: "Settings changed", export: "Data exported", delete: "Something deleted", delete_all: "All data deleted", retention_purge: "Old CVs removed automatically",
  ai_assessment: "AI assessment run", ai_injection_suspected: "CV may contain instructions aimed at the AI", review_signed_off: "Decision signed off", assessment_adjusted: "Ratings set by you", cv_copied: "CV added from another job", cv_help: "CV tips or interview preparation made",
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
  const [s, setS] = useState<SettingsData | null>(null);
  const load = async () => { try { setS(await api<SettingsData>("GET", "/api/settings")); } catch (e) { notify(errorText(e), true); } };
  useEffect(() => { void load(); }, []);
  const [tick, setTick] = useState(0), [managed, setManaged] = useState(false);
  return <SettingsPage
    app={isAdmin && <>
      {s && <AiSettings s={s} managed={managed} reload={load} />}
      <JobFeedSettings key={tick} />
    </>}
    notifications={<NotificationSettings description="Hear on your phone when the job feed finds a match for one of your CVs (at or above the match score in the job feed settings). One message per run, best match first." />}
    apis={isAdmin && s && <ApiSettings s={s} onManaged={setManaged} onChange={() => { void load(); setTick((n) => n + 1); }} />}
    people={<PeopleSettings />}
    pocketId={<PocketIdSettings />}
    publicAddress={isAdmin && <PublicAddressSettings />}
    security={<SecuritySettings />}
    activity={<ActivitySettings />}
    data={<YourData />}
  />;
}

type Provider = "anthropic" | "ollama";
interface OllamaModel { name: string; sizeBytes: number; parameters: string }
interface PullState { model: string; status: "running" | "done" | "failed"; completedBytes: number; totalBytes: number; message: string }
const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;

/** managed: MyKeys has the keys, so only what works now is offered: Claude with a key, and Ollama when it answers. */
function AiSettings({ s, managed, reload }: { s: SettingsData; managed: boolean; reload: () => Promise<void> }) {
  const [provider, setProvider] = useState<Provider>(s.provider);
  const active = s.provider === "ollama" ? `Ollama · ${s.ollamaModel ?? "no model"}` : s.aiReady ? `Claude · key ${s.aiKeyHint}` : null;
  const [ollama, setOllama] = useState(false);
  useEffect(() => { if (managed) fetchModels(s.ollamaUrl).then(() => setOllama(true), () => setOllama(false)); }, [managed, s.ollamaUrl]);
  const offered = (v: Provider) => !managed || (v === "ollama" ? ollama || s.provider === v : s.aiKeySet || (s.provider === v && !ollama));
  return <Section title={<><Sparkles className="size-4" />AI provider</>}
    description="Who reads the CVs: Anthropic's Claude in the cloud, or a model running on your own Umbrel with Ollama (nothing leaves your network, but it is slower and less precise)."
    action={active ? <Badge variant="secondary">In use: {active}</Badge> : <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">Not set up</Badge>}>
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label="AI provider" className="grid gap-2 sm:grid-cols-2">
        {([["anthropic", "Claude (Anthropic, cloud)", "Best results. Each CV and the criteria are sent to Anthropic. Needs an API key."],
          ["ollama", "Ollama (on your Umbrel)", "Private: everything stays on your Umbrel. Slower on a CPU, and small models judge less well."]] as const).filter(([v]) => offered(v)).map(([v, title, text]) =>
          <button key={v} type="button" role="radio" aria-checked={provider === v} onClick={() => setProvider(v)}
            className={`rounded-lg border p-3 text-left text-sm transition-colors ${provider === v ? "border-primary ring-2 ring-primary/20" : "hover:bg-accent/50"}`}>
            <div className="font-medium">{title}{s.provider === v && active && <span className="ml-2 text-xs font-normal text-positive">in use</span>}</div>
            <div className="mt-0.5 text-muted-foreground">{text}</div>
          </button>)}
      </div>
      {managed && provider === "anthropic" && !s.aiKeySet && <p className="text-sm text-destructive">{t("MyKeys has no key for this AI now. Choose another one, or add the key in MyKeys.")}</p>}
      {provider === "anthropic" ? <AnthropicSettings s={s} managed={managed} reload={reload} /> : <OllamaSettings s={s} reload={reload} />}
    </div>
  </Section>;
}

function AnthropicSettings({ s, managed, reload }: { s: SettingsData; managed: boolean; reload: () => Promise<void> }) {
  const [model, setModel] = useState(s.model);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try { await api("PUT", "/api/settings/ai", { model }); notify("Saved; Claude is in use"); await reload(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  return <form className="flex flex-col gap-4" onSubmit={save}>
    <FormGrid>
      <Field label="Model" hint={s.aiKeySet ? t("Anthropic key saved ({x}) in Connections → APIs.", { x: s.aiKeyHint ?? "" }) : managed ? undefined : t("Add your Anthropic key in Connections → APIs.")}><NativeSelect value={model} onChange={(e) => setModel(e.target.value)}>
        {s.allowedModels.map((m) => <NativeSelectOption key={m} value={m}>{m}</NativeSelectOption>)}</NativeSelect></Field>
    </FormGrid>
    <ErrorText msg={error} />
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy || !s.aiKeySet}>{s.provider === "anthropic" && s.aiReady ? "Save" : "Use Claude"}</Button>
    </div>
  </form>;
}

async function fetchModels(url: string) { return api<{ url: string; models: OllamaModel[] }>("POST", "/api/settings/ollama/models", { url }); }

function OllamaSettings({ s, reload }: { s: SettingsData; reload: () => Promise<void> }) {
  const [url, setUrl] = useState(s.ollamaUrl);
  const [models, setModels] = useState<OllamaModel[] | null>(null);
  const [model, setModel] = useState(s.ollamaModel ?? "");
  const [useGpu, setUseGpu] = useState(s.ollamaUseGpu);
  const [download, setDownload] = useState<string>(s.suggestedOllamaModels[0]?.name ?? "");
  const [pull, setPull] = useState<PullState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const show = (r: { url: string; models: OllamaModel[] }, keep: string) => {
    setUrl(r.url); setModels(r.models);
    setModel(r.models.some((m) => m.name === keep) ? keep : (r.models[0]?.name ?? ""));
  };
  const connect = async () => {
    setBusy("connect"); setError("");
    try { show(await fetchModels(url), model); } catch (err) { setModels(null); setError(errorText(err)); } finally { setBusy(""); }
  };
  // On open: try the saved address quietly, and pick up a download still running.
  useEffect(() => {
    fetchModels(s.ollamaUrl).then((r) => show(r, s.ollamaModel ?? ""), () => setModels(null));
    api<{ pull: PullState | null }>("GET", "/api/settings/ollama/pull").then((r) => setPull(r.pull), () => {});
  }, [s.ollamaUrl, s.ollamaModel]);
  // While a download runs: show its progress; when done, list the models again and select it.
  const running = pull?.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      try {
        const r = await api<{ pull: PullState | null }>("GET", "/api/settings/ollama/pull");
        setPull(r.pull);
        if (r.pull?.status === "done") { notify(`${r.pull.model} downloaded`); show(await fetchModels(url), r.pull.model); }
        if (r.pull?.status === "failed") setError(r.pull.message);
      } catch { /* try again on the next tick */ }
    }, 2000);
    return () => clearInterval(t);
  }, [running, url]);
  const startDownload = async () => {
    setError(""); setBusy("pull");
    try { setPull(await api<PullState>("POST", "/api/settings/ollama/pull", { url, model: download })); } catch (err) { setError(errorText(err)); } finally { setBusy(""); }
  };
  const use = async () => {
    setError(""); setBusy("save");
    try { await api("PUT", "/api/settings/ai/ollama", { url, model, useGpu }); notify(`Ollama · ${model} is in use`); await reload(); } catch (err) { setError(errorText(err)); } finally { setBusy(""); }
  };
  const pct = pull && pull.totalBytes ? Math.round((pull.completedBytes / pull.totalBytes) * 100) : 0;
  return <div className="flex flex-col gap-4">
    <FormGrid>
      <Field label="Ollama address" hint="On Umbrel, with Ollama from the App Store: http://ollama_ollama_1:11434">
        <div className="flex gap-2"><Input value={url} onChange={(e) => setUrl(e.target.value)} maxLength={300} spellCheck={false} />
          <Button type="button" variant="outline" disabled={busy !== ""} onClick={() => void connect()}>{busy === "connect" ? "Connecting…" : "Connect"}</Button></div></Field>
      <Field label="Model to use" hint={models && !models.length ? "Nothing downloaded yet: download a model below." : undefined}>
        <NativeSelect value={model} onChange={(e) => setModel(e.target.value)} disabled={!models?.length}>
          {!models?.length && <NativeSelectOption value="">{models ? "No models yet" : "Connect first"}</NativeSelectOption>}
          {models?.map((m) => <NativeSelectOption key={m.name} value={m.name}>{m.name}{m.parameters ? ` · ${m.parameters}` : ""}{m.sizeBytes ? ` · ${gb(m.sizeBytes)}` : ""}</NativeSelectOption>)}
        </NativeSelect></Field>
    </FormGrid>
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="text-sm font-medium">Download a model into Ollama</div>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Model" className="min-w-64 flex-1"><NativeSelect value={s.suggestedOllamaModels.some((m) => m.name === download) ? download : "other"} onChange={(e) => setDownload(e.target.value === "other" ? "" : e.target.value)}>
          {s.suggestedOllamaModels.map((m) => <NativeSelectOption key={m.name} value={m.name}>{m.name} · {m.size} · {m.note}</NativeSelectOption>)}
          <NativeSelectOption value="other">Another model from ollama.com/library…</NativeSelectOption></NativeSelect></Field>
        {!s.suggestedOllamaModels.some((m) => m.name === download) && <Field label="Model name" className="w-56"><Input value={download} onChange={(e) => setDownload(e.target.value.trim())} placeholder="e.g. mistral:7b" maxLength={120} spellCheck={false} /></Field>}
        <Button type="button" variant="outline" disabled={busy !== "" || running || !models || !download} onClick={() => void startDownload()}><Download />Download</Button>
      </div>
      {pull && pull.status !== "failed" && <div className="text-sm text-muted-foreground">
        {pull.status === "done" ? `${pull.model} is downloaded.` : <>Downloading {pull.model}: {pull.message}{pull.totalBytes ? ` · ${pct}% of ${gb(pull.totalBytes)}` : ""}</>}
        {running && <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} /></div>}
      </div>}
    </div>
    <CheckRow label="Use the graphics card (only for a GPU Ollama supports; leave off on most home servers, where the model runs on the CPU)">
      <Checkbox checked={useGpu} onCheckedChange={(v) => setUseGpu(v === true)} /></CheckRow>
    <ErrorText msg={error} />
    <div><Button type="button" disabled={busy !== "" || !model || !models?.some((m) => m.name === model)} onClick={() => void use()}>{busy === "save" ? "Checking…" : s.provider === "ollama" && s.ollamaModel === model && s.ollamaUseGpu === useGpu ? "Save" : "Use this model"}</Button></div>
  </div>;
}

const COUNTRIES: [string, string][] = ([["nl", "Netherlands"], ["pt", "Portugal"], ["be", "Belgium"], ["de", "Germany"], ["fr", "France"], ["es", "Spain"], ["it", "Italy"], ["at", "Austria"],
  ["ch", "Switzerland"], ["lu", "Luxembourg"], ["ie", "Ireland"], ["gb", "United Kingdom"], ["dk", "Denmark"], ["se", "Sweden"], ["no", "Norway"], ["fi", "Finland"], ["pl", "Poland"],
  ["cz", "Czech Republic"], ["hu", "Hungary"], ["ro", "Romania"], ["gr", "Greece"], ["us", "United States"], ["ca", "Canada"], ["mx", "Mexico"], ["br", "Brazil"], ["ar", "Argentina"],
  ["cl", "Chile"], ["co", "Colombia"], ["au", "Australia"], ["nz", "New Zealand"], ["in", "India"], ["sg", "Singapore"], ["jp", "Japan"], ["ae", "United Arab Emirates"], ["il", "Israel"],
  ["za", "South Africa"]] as [string, string][]).sort((x, y) => x[1].localeCompare(y[1]));
const SOURCE_HINT: Record<string, string> = {
  fantastic: "Jobs from 200,000+ company career pages, updated hourly. Needs an API key (dashboard.fantastic.jobs); each job returned costs one credit.",
  arbeitnow: "Free, no key. Mostly Europe, many tech jobs.", remotive: "Free, no key. Remote jobs only.",
};

function JobFeedSettings() {
  const [s, setS] = useState<JobSettings | null>(null);
  const [error, setError] = useState("");
  // not saved yet: start from this browser's time zone
  useEffect(() => { api<{ settings: JobSettings; timeZone: string }>("GET", "/api/jobfeed").then((r) => setS({ ...r.settings, timeZone: r.settings.timeZone || browserTimeZone() || r.timeZone }), (e) => setError(errorText(e))); }, []);
  if (!s) return error ? <Section title="Job feed"><ErrorText msg={error} /></Section> : null;
  const save = async (e: FormEvent) => {
    e.preventDefault(); setError("");
    try {
      const { fantasticKeySet: _f, ...rest } = s;
      const r = await api<{ settings: JobSettings }>("PUT", "/api/jobfeed/settings", rest);
      setS(r.settings); notify("Job feed settings saved");
    } catch (err) { setError(errorText(err)); }
  };
  return <Section title={<><Radar className="size-4" />Job feed</>} description="Where to look for new jobs for your CVs, and how much AI to spend on scoring them. Searches use your jobs' titles plus the words below.">
    <form className="flex flex-col gap-5" onSubmit={save}>
      <div className="grid gap-2"><div className="text-sm font-medium">Job sites</div>
        <div className="grid gap-2 sm:grid-cols-3">{(Object.keys(SOURCE_HINT) as (keyof JobSettings["sources"])[]).map((k) =>
          <CheckRow key={k} className="rounded-lg border p-3" label={<span><span className="font-medium">{SOURCE_NAMES[k]}</span><span className="block text-xs text-muted-foreground">{SOURCE_HINT[k]}</span></span>}>
            <Checkbox checked={s.sources[k]} onCheckedChange={(v) => setS({ ...s, sources: { ...s.sources, [k]: v === true } })} /></CheckRow>)}</div>
      </div>
      {s.sources.fantastic && <div className="flex flex-col gap-3 rounded-lg border p-3">
        <div className="text-sm font-medium">fantastic.jobs {!s.fantasticKeySet && <span className="font-normal text-muted-foreground">· {t("add its key in Connections → APIs")}</span>}</div>
        <FormGrid>
          <Field label="Most jobs per search" hint="Each job fantastic.jobs returns costs one credit. Later searches only ask for jobs added since the last one.">
            <Input type="number" min={10} max={1000} value={s.fantasticMaxJobs} onChange={(e) => setS({ ...s, fantasticMaxJobs: Number(e.target.value) })} /></Field>
        </FormGrid>
        <CheckRow label="Also job boards (LinkedIn, Wellfound, Y Combinator); a second search, up to the same number of credits"><Checkbox checked={s.fantasticBoards} onCheckedChange={(v) => setS({ ...s, fantasticBoards: v === true })} /></CheckRow>
      </div>}
      <FormGrid>
        <Field label="Search words" hint="Comma-separated, up to 5, e.g. backend developer, platform engineer. The job feed can be filtered by each. Without search words, your jobs' titles are used."><Input value={s.keywords} onChange={(e) => setS({ ...s, keywords: e.target.value })} maxLength={300} /></Field>
        <Field label="Countries that interest you" hint="Searched on fantastic.jobs; postings from Arbeitnow and Remotive are kept when their location fits (remote and worldwide always fit). Up to 6.">
          <SearchSelect multiple options={COUNTRIES.map(([v, l]) => ({ value: v, label: regionName(v, l), icon: <Flag code={v} name={regionName(v, l)} /> }))} value={s.countries} onChange={(v) => setS({ ...s, countries: v.slice(0, 6) })}
            searchPlaceholder="Find a country…" summary={(v) => (v.length ? COUNTRIES.filter(([c]) => v.includes(c)).map(([c, l]) => regionName(c, l)).join(", ") : "Pick at least one country")} /></Field>
        <Field label="City or region (optional)" hint={'Searches fantastic.jobs in this place instead of the countries, e.g. Amsterdam or "North Holland, Netherlands".'}><Input value={s.location} onChange={(e) => setS({ ...s, location: e.target.value })} maxLength={100} placeholder="e.g. Amsterdam" /></Field>
        <Field label="AI calls per day (at most)" hint="One call scores one posting against one CV."><Input type="number" min={0} max={200} value={s.dailyBudget} onChange={(e) => setS({ ...s, dailyBudget: Number(e.target.value) })} /></Field>
        <Field label="Postings scored per CV per run"><Input type="number" min={1} max={20} value={s.perCv} onChange={(e) => setS({ ...s, perCv: Number(e.target.value) })} /></Field>
        <Field label="Show as a match from score" hint="50-100. Postings below it stay under All postings."><Input type="number" min={50} max={100} value={s.minScore} onChange={(e) => setS({ ...s, minScore: Number(e.target.value) })} /></Field>
        <Field label="…and AI confidence from (%)" hint="0-100. How sure the AI is, based on how many of its quotes were found in your CV. Local models are often less sure: 50 is a good start."><Input type="number" min={0} max={100} value={s.minConfidence} onChange={(e) => setS({ ...s, minConfidence: Number(e.target.value) })} /></Field>
        <Field label="Time zone of the night run" hint="New jobs are fetched and scored once a night, between 00:00 and 06:00 in this time zone. What isn't scored by 06:00 waits for the next night.">
          <SearchSelect options={TIME_ZONES.map((z) => ({ value: z, label: z.replace(/_/g, " ") }))} value={[s.timeZone]} onChange={(v) => setS({ ...s, timeZone: v[0] ?? s.timeZone })} searchPlaceholder="Find a time zone…" /></Field>
      </FormGrid>
      <CheckRow label="Look for new jobs automatically, once a night between 00:00 and 06:00"><Checkbox checked={s.auto} onCheckedChange={(v) => setS({ ...s, auto: v === true })} /></CheckRow>
      <ErrorText msg={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Save</Button>
      </div>
    </form>
  </Section>;
}

const browserTimeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ""; } };
/** Every IANA time zone the browser knows (UTC first). */
const TIME_ZONES: string[] = (() => {
  const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return ["UTC", ...all.filter((z) => z !== "UTC")];
})();

const CATALOG: ApiDef[] = [
  { id: "anthropic", name: "Anthropic (Claude)", group: "AI", placeholder: "sk-ant-…", link: "https://console.anthropic.com/settings/keys",
    what: "Claude reads the CVs and the job postings, when you choose Claude under AI provider. Each CV (contact details masked) and the criteria go to Anthropic.",
    how: "console.anthropic.com → API keys. The key is tried with a tiny request before it is saved." },
  { id: "fantastic", name: "fantastic.jobs", group: "Job sites", placeholder: "zpka_…", link: "https://dashboard.fantastic.jobs",
    what: "Jobs from 200,000+ company career pages, updated hourly, for the job feed. Each job returned costs one credit.",
    how: "From your subscription page on dashboard.fantastic.jobs." },
];

/** Settings → APIs: the kit's menu with CV Matcher's outside services. Arbeitnow and Remotive need no key. */
function ApiSettings({ s, onManaged, onChange }: { s: SettingsData; onManaged: (on: boolean) => void; onChange: () => void }) {
  const [apis, setApis] = useState<Record<string, ApiStatus> | null>(null), [myKeys, setMyKeys] = useState<MyKeysInfo | null>(null);
  useEffect(() => { api<{ apis: Record<string, ApiStatus>; myKeys: MyKeysInfo }>("GET", "/api/settings/apis").then((r) => { setMyKeys(r.myKeys); setApis(r.apis); if (r.myKeys.managed) { onManaged(true); onChange(); } }, () => {}); }, []);
  if (!apis) return null;
  const status = Object.fromEntries(Object.entries(apis).map(([id, v]) => [id, { ...v, use: id === "anthropic" && s.provider === "anthropic" && s.aiReady ? "In use for assessments." : undefined }]));
  const call = async (method: "PUT" | "DELETE", id: string, body?: unknown) => {
    try { const r = await api<{ apis: typeof apis }>(method, `/api/settings/apis/${encodeURIComponent(id)}`, body); setApis(r.apis); onChange(); notify(method === "PUT" ? "Key checked and saved" : "Key removed"); }
    catch (e) { throw new Error(errorText(e)); }
  };
  return <ApiMenu catalog={CATALOG} status={status} myKeys={myKeys} onSave={(id, key) => call("PUT", id, { key })} onRemove={(id) => call("DELETE", id)}
    description="The outside services CV Matcher can use. Keys are stored encrypted on your Umbrel and never shown again." />;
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
    description="Export gives you everything of yours in CV Matcher (your jobs, CVs, assessments, job feed matches) as one JSON file. Everything is stored in a SQLite database on your Umbrel, included in Umbrel backups.">
    <div><Button onClick={() => void download("/api/export/all", "cv-matcher-export.json").catch((e) => notify(errorText(e), true))}><Download />Everything as JSON</Button></div>
    <form className="flex flex-wrap items-end gap-2 border-t pt-4" onSubmit={async (e) => {
      e.preventDefault();
      try { await api("POST", "/api/data/delete-all", { confirm }); setConfirm(""); jobsChanged(); notify("Your jobs, CVs and assessments were deleted"); } catch (err) { notify(errorText(err), true); }
    }}>
      <Field label="Type DELETE to confirm" hint="This removes your jobs, CVs and assessments. Other people's stay. It can't be undone." className="w-full sm:w-96"><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></Field>
      <Button type="submit" variant="destructive" disabled={confirm !== "DELETE"}><Trash2 />Delete all my data</Button>
    </form>
  </Section>;
}
