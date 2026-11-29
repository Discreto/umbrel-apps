/** Settings: AI provider, how long CVs are kept, security (same layout as MyFinances) and your data. */
import { Download, KeyRound, LogOut, MonitorSmartphone, Radar, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { RecoveryCodes } from "@/components/kit/auth";
import { CheckRow, ErrorText, Field, FormGrid, PageHeader, Section, tableHead } from "@/components/kit/blocks";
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

interface SettingsData { aiKeySet: boolean; aiKeyHint: string | null; model: string; retentionDays: number; allowedModels: string[] }
interface SessionRow { current: boolean; createdAt: number; lastSeenAt: number; ip: string; userAgent: string }
interface EventRow { ts: number; event: string; ip: string; requestId: string }

const EVENT_TEXT: Record<string, string> = {
  setup: "Account created", login_ok: "Signed in", login_failed: "Wrong password", login_throttled: "Sign-in slowed down after wrong passwords", lockout: "Sign-in paused after wrong passwords",
  logout: "Signed out", logout_others: "Other devices signed out", password_change: "Password changed", recovery_used: "Password reset with a recovery code",
  recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made", reauth_ok: "Password confirmed", reauth_failed: "Password confirmation failed",
  settings_change: "Settings changed", export: "Data exported", delete: "Something deleted", delete_all: "All data deleted", retention_purge: "Old CVs removed automatically",
  ai_assessment: "AI assessment run", ai_injection_suspected: "CV may contain instructions aimed at the AI", review_signed_off: "Decision signed off",
  csrf_refused: "Request from another site refused", auth_refused: "Request without sign-in refused",
};
const device = (ua: string) => /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
const browser = (ua: string) => /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";

export default function Settings() {
  const [s, setS] = useState<SettingsData | null>(null);
  const load = async () => { try { setS(await api<SettingsData>("GET", "/api/settings")); } catch (e) { notify(errorText(e), true); } };
  useEffect(() => { void load(); }, []);
  return <>
    <PageHeader title="Settings" />
    <div className="flex flex-col gap-4">
      {s && <AiSettings s={s} reload={load} />}
      {s && <Retention days={s.retentionDays} />}
      <JobFeedSettings />
      <SecuritySettings />
      <YourData />
    </div>
  </>;
}

function AiSettings({ s, reload }: { s: SettingsData; reload: () => Promise<void> }) {
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(s.model);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (apiKey) await api("POST", "/api/settings/ai/test", { apiKey, model });
      await api("PUT", "/api/settings/ai", apiKey ? { apiKey, model } : { model });
      setApiKey(""); notify(apiKey ? "Key checked and saved" : "Saved"); await reload();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  return <Section title={<><Sparkles className="size-4" />AI provider</>}
    description="Assessments use Anthropic's Claude API. For each assessment the CV text and the job criteria are sent to Anthropic; nothing else is. The key is stored encrypted on your Umbrel."
    action={s.aiKeySet ? <Badge variant="secondary">Key saved · {s.aiKeyHint}</Badge> : <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">No key</Badge>}>
    <form className="flex flex-col gap-4" onSubmit={save}>
      <FormGrid>
        <Field label={s.aiKeySet ? "Replace API key (empty keeps the current one)" : "API key"}>
          <Input type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} maxLength={300} placeholder="sk-ant-…" /></Field>
        <Field label="Model"><NativeSelect value={model} onChange={(e) => setModel(e.target.value)}>
          {s.allowedModels.map((m) => <NativeSelectOption key={m} value={m}>{m}</NativeSelectOption>)}</NativeSelect></Field>
      </FormGrid>
      <ErrorText msg={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || (!apiKey && !s.aiKeySet)}>{busy ? "Checking…" : "Save"}</Button>
        {s.aiKeySet && <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={async () => {
          try { await api("DELETE", "/api/settings/ai-key"); notify("Key removed"); await reload(); } catch (err) { setError(errorText(err)); }
        }}>Remove key</Button>}
      </div>
    </form>
  </Section>;
}

function Retention({ days: initial }: { days: number }) {
  const [days, setDays] = useState(initial);
  return <Section title="Keeping CVs" description="CVs are personal data: keep them only as long as the hiring round needs them. Candidates, their CVs and assessments older than this are deleted automatically every day. 0 keeps them until you delete them.">
    <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
      e.preventDefault();
      try { await api("PUT", "/api/settings/retention", { days }); notify("Saved"); } catch (err) { notify(errorText(err), true); }
    }}>
      <Field label="Delete after (days)" className="w-48"><Input type="number" min={0} max={3650} value={days} onChange={(e) => setDays(Number(e.target.value))} required /></Field>
      <Button type="submit">Save</Button>
    </form>
  </Section>;
}

const COUNTRIES: [string, string][] = [["nl", "Netherlands"], ["be", "Belgium"], ["de", "Germany"], ["fr", "France"], ["es", "Spain"], ["it", "Italy"], ["at", "Austria"], ["ch", "Switzerland"],
  ["pl", "Poland"], ["gb", "United Kingdom"], ["us", "United States"], ["ca", "Canada"], ["au", "Australia"], ["nz", "New Zealand"], ["br", "Brazil"], ["mx", "Mexico"], ["in", "India"], ["sg", "Singapore"], ["za", "South Africa"]];
const SOURCE_HINT: Record<string, string> = { adzuna: "Large aggregator, many countries. Free app ID and key from developer.adzuna.com.", jooble: "Large aggregator, many countries. Free key from jooble.org/api/about.",
  arbeitnow: "Free, no key. Mostly Europe, many tech jobs.", remotive: "Free, no key. Remote jobs only." };

function JobFeedSettings() {
  const [s, setS] = useState<JobSettings | null>(null);
  const [adzunaKey, setAdzunaKey] = useState(""), [joobleKey, setJoobleKey] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { api<{ settings: JobSettings }>("GET", "/api/jobfeed").then((r) => setS(r.settings), (e) => setError(errorText(e))); }, []);
  if (!s) return error ? <Section title="Job feed"><ErrorText msg={error} /></Section> : null;
  const save = async (e: FormEvent) => {
    e.preventDefault(); setError("");
    try {
      const { adzunaKeySet: _a, joobleKeySet: _j, ...rest } = s;
      let r = await api<{ settings: JobSettings }>("PUT", "/api/jobfeed/settings", rest);
      if (adzunaKey || joobleKey) r = await api<{ settings: JobSettings }>("PUT", "/api/jobfeed/keys", { ...(adzunaKey ? { adzunaAppKey: adzunaKey } : {}), ...(joobleKey ? { joobleKey } : {}) });
      setS(r.settings); setAdzunaKey(""); setJoobleKey(""); notify("Job feed settings saved");
    } catch (err) { setError(errorText(err)); }
  };
  const removeKey = async (k: "adzunaAppKey" | "joobleKey") => {
    try { const r = await api<{ settings: JobSettings }>("PUT", "/api/jobfeed/keys", { [k]: null }); setS(r.settings); notify("Key removed"); } catch (err) { notify(errorText(err), true); }
  };
  return <Section title={<><Radar className="size-4" />Job feed</>} description="Where to look for new jobs for your CVs, and how much AI to spend on scoring them. Searches use your jobs' titles plus the words below.">
    <form className="flex flex-col gap-5" onSubmit={save}>
      <div className="grid gap-2"><div className="text-sm font-medium">Job sites</div>
        <div className="grid gap-2 sm:grid-cols-2">{(Object.keys(SOURCE_NAMES) as (keyof JobSettings["sources"])[]).map((k) =>
          <CheckRow key={k} className="rounded-lg border p-3" label={<span><span className="font-medium">{SOURCE_NAMES[k]}</span><span className="block text-xs text-muted-foreground">{SOURCE_HINT[k]}</span></span>}>
            <Checkbox checked={s.sources[k]} onCheckedChange={(v) => setS({ ...s, sources: { ...s.sources, [k]: v === true } })} /></CheckRow>)}</div>
      </div>
      <FormGrid>
        <Field label="Extra search words" hint="Comma-separated, e.g. backend developer, platform engineer."><Input value={s.keywords} onChange={(e) => setS({ ...s, keywords: e.target.value })} maxLength={300} /></Field>
        <Field label="Location (Adzuna, Jooble)" hint="A city or region; empty for the whole country."><Input value={s.location} onChange={(e) => setS({ ...s, location: e.target.value })} maxLength={100} placeholder="e.g. Amsterdam" /></Field>
        <Field label="Country (Adzuna)"><NativeSelect value={s.country} onChange={(e) => setS({ ...s, country: e.target.value })}>{COUNTRIES.map(([v, l]) => <NativeSelectOption key={v} value={v}>{l}</NativeSelectOption>)}</NativeSelect></Field>
        <Field label="AI calls per day (at most)" hint="One call scores one posting against one CV."><Input type="number" min={0} max={200} value={s.dailyBudget} onChange={(e) => setS({ ...s, dailyBudget: Number(e.target.value) })} /></Field>
        <Field label="Postings scored per CV per run"><Input type="number" min={1} max={20} value={s.perCv} onChange={(e) => setS({ ...s, perCv: Number(e.target.value) })} /></Field>
      </FormGrid>
      {(s.sources.adzuna || s.sources.jooble) && <FormGrid>
        {s.sources.adzuna && <Field label="Adzuna app ID"><Input value={s.adzunaAppId} onChange={(e) => setS({ ...s, adzunaAppId: e.target.value })} maxLength={40} autoComplete="off" /></Field>}
        {s.sources.adzuna && <Field label={`Adzuna app key ${s.adzunaKeySet ? "(saved)" : ""}`}><Input type="password" value={adzunaKey} onChange={(e) => setAdzunaKey(e.target.value)} autoComplete="off" placeholder={s.adzunaKeySet ? "Saved. Leave empty to keep it." : ""} /></Field>}
        {s.sources.jooble && <Field label={`Jooble key ${s.joobleKeySet ? "(saved)" : ""}`}><Input type="password" value={joobleKey} onChange={(e) => setJoobleKey(e.target.value)} autoComplete="off" placeholder={s.joobleKeySet ? "Saved. Leave empty to keep it." : ""} /></Field>}
      </FormGrid>}
      <CheckRow label="Look for new jobs automatically once a day"><Checkbox checked={s.auto} onCheckedChange={(v) => setS({ ...s, auto: v === true })} /></CheckRow>
      <ErrorText msg={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Save</Button>
        {s.adzunaKeySet && <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => void removeKey("adzunaAppKey")}>Remove Adzuna key</Button>}
        {s.joobleKeySet && <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => void removeKey("joobleKey")}>Remove Jooble key</Button>}
      </div>
    </form>
  </Section>;
}

function SecuritySettings() {
  const { refresh } = useAuth();
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [offset, setOffset] = useState(0);
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [codes, setCodes] = useState<string[] | null>(null);
  const load = () => {
    api<{ sessions: SessionRow[] }>("GET", "/api/auth/sessions").then((r) => setSessions(r.sessions), () => {});
    api<{ remaining: number }>("GET", "/api/auth/recovery-codes/status").then((r) => setLeft(r.remaining), () => {});
  };
  useEffect(load, []);
  useEffect(() => { api<{ events: EventRow[] }>("GET", `/api/security/events?limit=25&offset=${offset}`).then((r) => setEvents(r.events), () => {}); }, [offset]);

  return <Section title={<><ShieldCheck className="size-4" />Security</>} contentClassName="flex flex-col gap-6"
    description="Your own password protects the app, also when Umbrel's login is switched off or the app is opened over Tor or another device on your network.">
    <form className="change-password flex flex-col gap-3" onSubmit={async (e) => {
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
    </form>

    <div className="flex flex-col gap-3 border-t pt-5">
      <div className="text-sm font-medium">Recovery codes <span className="font-normal text-muted-foreground">· {left !== null ? `${left} left` : ""}</span></div>
      <p className="text-sm text-muted-foreground">If you forget your password, a recovery code lets you set a new one. Making new codes cancels the old ones.</p>
      {codes ? <div className="max-w-md"><RecoveryCodes codes={codes} doneLabel="Done" onDone={() => { setCodes(null); load(); }} /></div>
        : <div><Button variant="secondary" onClick={async () => {
          try { const r = await api<{ recoveryCodes: string[] }>("POST", "/api/auth/recovery-codes"); setCodes(r.recoveryCodes); } catch (err) { notify(errorText(err), true); }
        }}>Make new codes</Button></div>}
    </div>

    <div className="flex flex-col gap-3 border-t pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="text-sm font-medium">Signed-in devices</div>
        {sessions && sessions.length > 1 && <Button size="sm" variant="outline" onClick={async () => {
          try { const r = await api<{ signedOut: number }>("POST", "/api/auth/logout-others"); notify(`Signed out ${r.signedOut} other device${r.signedOut === 1 ? "" : "s"}`); load(); } catch (err) { notify(errorText(err), true); }
        }}><LogOut />Sign out other devices</Button>}</div>
      <div className="flex flex-col divide-y rounded-lg border">{sessions?.map((s, i) => <div key={i} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <MonitorSmartphone className="size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1"><div className="font-medium">{device(s.userAgent)} {browser(s.userAgent) && `· ${browser(s.userAgent)}`} {s.current && <span className="ml-1 rounded-full bg-positive/10 px-2 py-0.5 text-xs text-positive">this device</span>}</div>
          <div className="text-xs text-muted-foreground">Signed in {fmtDate(s.createdAt)} · last active {fmtDate(s.lastSeenAt)}{s.ip ? ` · ${s.ip}` : ""}</div></div>
      </div>)}</div>
    </div>

    <div className="flex flex-col gap-3 border-t pt-5">
      <div className="text-sm font-medium">Activity</div>
      <div className="activity-log max-h-80 overflow-auto rounded-lg border [&_[data-slot=table-container]]:overflow-visible"><Table>
        <TableHeader className={`sticky top-0 ${tableHead} [&_th]:bg-container-inset`}><TableRow><TableHead>When</TableHead><TableHead>What</TableHead><TableHead>From</TableHead></TableRow></TableHeader>
        <TableBody>{events.length ? events.map((e) => <TableRow key={e.requestId + e.ts + e.event}>
          <TableCell className="text-muted-foreground">{fmtDate(e.ts)}</TableCell>
          <TableCell className={/failed|lockout|refused|throttled|injection/.test(e.event) ? "text-negative" : ""}>{EVENT_TEXT[e.event] || e.event}</TableCell>
          <TableCell className="text-muted-foreground">{e.ip}</TableCell></TableRow>)
          : <TableRow><TableCell colSpan={3} className="h-14 text-center text-muted-foreground">Nothing yet.</TableCell></TableRow>}</TableBody>
      </Table></div>
      {(offset > 0 || events.length === 25) && <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 25))}>Newer</Button>
        <Button size="sm" variant="outline" disabled={events.length < 25} onClick={() => setOffset(offset + 25)}>Older</Button></div>}
    </div>
  </Section>;
}

function YourData() {
  const [confirm, setConfirm] = useState("");
  return <Section title="Your data" contentClassName="flex flex-col gap-4"
    description="Export gives you everything stored about candidates as one JSON file, for example to answer a candidate's request for their data. Everything is stored in a SQLite database on your Umbrel, included in Umbrel backups.">
    <div><Button onClick={() => void download("/api/export/all", "cv-matcher-export.json").catch((e) => notify(errorText(e), true))}><Download />Everything as JSON</Button></div>
    <form className="flex flex-wrap items-end gap-2 border-t pt-4" onSubmit={async (e) => {
      e.preventDefault();
      try { await api("POST", "/api/data/delete-all", { confirm }); setConfirm(""); jobsChanged(); notify("All jobs, CVs and assessments were deleted"); } catch (err) { notify(errorText(err), true); }
    }}>
      <Field label="Type DELETE to remove all jobs, CVs and assessments. This can't be undone." className="w-full sm:w-96"><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></Field>
      <Button type="submit" variant="destructive" disabled={confirm !== "DELETE"}><Trash2 />Delete all data</Button>
    </form>
  </Section>;
}
