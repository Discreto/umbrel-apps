/** Settings: the AI that writes descriptions and web research, then the shared sections in the kit's order (SettingsPage). */
import { Download, Globe, HardDrive, KeyRound, LogOut, MonitorSmartphone, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState, type ComponentProps } from "react";
import { RecoveryCodes } from "@/components/kit/auth";
import { Field, FormGrid, Section, tableHead } from "@/components/kit/blocks";
import { SettingsPage } from "@/components/kit/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, download, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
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
  collection_added: "Collection added", item_added: "Item added", photo_added: "Photo added", photo_rejected: "Photo refused (not an image)", ai_description: "AI description suggested",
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
  const shared = { people: <PeopleSettings />, pocketId: <PocketIdSettings />, security: <SecuritySettings />, data: <YourData /> };
  return isAdmin ? <AdminSettings {...shared} publicAddress={<PublicAddressSettings />} /> : <SettingsPage {...shared} />;
}

/** AI descriptions, Web research and APIs share the keys' state, so a key added under APIs shows up at once. */
function AdminSettings(shared: ComponentProps<typeof SettingsPage>) {
  const { apis, setApis, reload } = useApis();
  const [use, setUse] = useState<{ ai: string; search: string }>({ ai: "", search: "" });
  const [tick, setTick] = useState(0);
  const uses: Record<string, string> = {};
  if (use.ai === "anthropic") uses.anthropic = "In use for AI descriptions.";
  if (use.search && use.search !== "none") uses[use.search] = "In use for web research.";
  return <SettingsPage {...shared}
    app={<>
      <AiSettings apis={apis} onProvider={(ai) => setUse((u) => ({ ...u, ai }))} />
      <WebSearchSettings apis={apis} tick={tick} onProvider={(search) => setUse((u) => ({ ...u, search }))} />
    </>}
    apis={<ApiSettings apis={apis} setApis={setApis} uses={uses} onChange={() => { void reload(); setTick((n) => n + 1); }} />} />;
}

interface Ai { provider: "ollama" | "anthropic"; queue?: boolean; ollamaUrl: string; ollamaModel: string; claudeModel: string; keySet: boolean; keyHint: string;
  visionModels: { name: string; size: string; note: string }[]; claudeModels: string[]; pulls: { model: string; status: string; percent: number | null; error: string }[] }

/** Who writes the suggested descriptions: Ollama on this Umbrel (private) or Claude (the photo goes to Anthropic). */
function AiSettings({ apis, onProvider }: { apis: ApiState | null; onProvider: (p: string) => void }) {
  const [ai, setAi] = useState<Ai | null>(null);
  const [f, setF] = useState({ provider: "ollama", ollamaUrl: "", ollamaModel: "", claudeModel: "", key: "" });
  const [have, setHave] = useState<string[] | null>(null), [haveErr, setHaveErr] = useState("");
  const [vision, setVision] = useState<Record<string, boolean | null>>({});
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const a = await api<Ai>("GET", "/api/settings/ai");
    setAi(a); onProvider(a.provider); setF((x) => (x.ollamaUrl ? x : { provider: a.provider, ollamaUrl: a.ollamaUrl, ollamaModel: a.ollamaModel, claudeModel: a.claudeModel, key: "" }));
    return a;
  };
  const check = () => api<{ models: string[]; vision?: Record<string, boolean | null> }>("GET", "/api/settings/ai/models").then((r) => { setHave(r.models); setVision(r.vision ?? {}); setHaveErr(""); }, (e) => { setHave(null); setHaveErr(errorText(e)); });
  useEffect(() => { void load().then((a) => { if (a.provider === "ollama") void check(); }); }, []);
  useEffect(() => { if (!ai?.pulls.some((p) => !p.error && p.status !== "success")) return; const h = setInterval(() => { void load(); void check(); }, 3000); return () => clearInterval(h); }, [ai?.pulls]);
  if (!ai) return null;
  const save = async () => {
    setBusy(true);
    try { await api("PUT", "/api/settings/ai", { provider: f.provider, ollamaUrl: f.ollamaUrl, ollamaModel: f.ollamaModel, claudeModel: f.claudeModel }); await load(); notify("Saved"); if (f.provider === "ollama") void check(); }
    catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  const pull = async (model: string) => { try { await api("POST", "/api/settings/ai/pull", { model }); notify("Downloading the model into Ollama"); await load(); } catch (e) { notify(errorText(e), true); } };
  const textOnly = (name: string) => vision[name] === false;
  const installed = !!have?.some((m) => m === f.ollamaModel || m.split(":")[0] === f.ollamaModel && !f.ollamaModel.includes(":"));
  const pulling = ai.pulls.find((p) => p.model === f.ollamaModel);
  return <Section title={<><Sparkles className="size-4" />AI descriptions</>} contentClassName="flex flex-col gap-4"
    description="“Suggest from the photo” asks an AI to describe an item. Ollama runs on your Umbrel, so photos stay home (slower); Claude is quicker but the photo goes to Anthropic.">
    <div className="segmented self-start" role="group" aria-label="AI provider">
      <button type="button" aria-pressed={f.provider === "ollama"} onClick={() => setF({ ...f, provider: "ollama" })}>Ollama (on your Umbrel)</button>
      <button type="button" aria-pressed={f.provider === "anthropic"} onClick={() => setF({ ...f, provider: "anthropic" })}>Claude (Anthropic, cloud)</button>
    </div>
    {f.provider === "ollama" ? <>
      <FormGrid className="lg:grid-cols-2">
        <Field label="Ollama address" hint={ai?.queue ? "Through AI Queue: your apps take turns with Ollama, and each shows who is ahead." : "On Umbrel, with Ollama from the App Store: http://ollama_ollama_1:11434"}><Input value={f.ollamaUrl} onChange={(e) => setF({ ...f, ollamaUrl: e.target.value })} spellCheck={false} /></Field>
        <Field label="Vision model" hint={have ? (!installed ? "Not in Ollama yet: download it below" : textOnly(f.ollamaModel) ? "Only reads text: it can't describe photos. Pick a model that reads photos." : "Downloaded in Ollama") : haveErr || " "}>
          <Input value={f.ollamaModel} onChange={(e) => setF({ ...f, ollamaModel: e.target.value })} spellCheck={false} list="vision-models" /></Field>
      </FormGrid>
      {/* every model in Ollama (also ones downloaded later, by any app), then the suggested vision models not downloaded yet */}
      <datalist id="vision-models">{[...new Set([...(have ?? []).filter((n) => !textOnly(n)), ...ai.visionModels.map((m) => m.name)])].map((n) => <option key={n} value={n} />)}</datalist>
      <div className="flex flex-col divide-y rounded-lg border text-sm">{[
        // models that read photos first; text-only ones (like mistral) last, marked as such
        ...[...(have ?? [])].sort((a, b) => Number(textOnly(a)) - Number(textOnly(b))).map((name) => { const known = ai.visionModels.find((m) => m.name === name);
          return { name, size: known?.size ?? "", note: known ? known.note : vision[name] === true ? "Installed in Ollama. Reads photos." : textOnly(name) ? "Only reads text: can't describe photos." : "Installed in Ollama. Only vision models can read photos." }; }),
        ...ai.visionModels.filter((m) => !have?.includes(m.name)),
      ].map((m) => {
        const p = ai.pulls.find((x) => x.model === m.name), here = !!have?.some((x) => x === m.name);
        return <div key={m.name} className="flex flex-wrap items-center gap-3 px-3 py-2">
          <span className="min-w-0 flex-1"><span className="font-medium" translate="no">{m.name}</span> <span className="text-muted-foreground">{[m.size, m.note].filter(Boolean).map((x) => `· ${x}`).join(" ")}</span></span>
          {here ? <span className="text-xs text-positive">Downloaded</span>
            : p && !p.error && p.status !== "success" ? <span className="text-xs text-muted-foreground tabular-nums">{p.percent !== null ? `${p.percent}%` : p.status}</span>
            : <Button size="sm" variant="outline" onClick={() => void pull(m.name)}><Download />Download</Button>}
          {!textOnly(m.name) && <Button size="sm" variant={f.ollamaModel === m.name ? "secondary" : "ghost"} onClick={() => setF({ ...f, ollamaModel: m.name })}>{f.ollamaModel === m.name ? "Chosen" : "Use"}</Button>}
        </div>;
      })}</div>
      {pulling?.error && <p className="text-sm text-destructive">{pulling.error}</p>}
    </> : <FormGrid className="lg:grid-cols-2">
      <Field label="Model" hint={apis?.anthropic?.keySet ? `Anthropic key saved (${apis.anthropic.keyHint}) under APIs.` : "Add your Anthropic key under APIs below."}>
        <select className="h-9 rounded-md border bg-transparent px-3 text-sm" value={f.claudeModel} onChange={(e) => setF({ ...f, claudeModel: e.target.value })}>{ai.claudeModels.map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
    </FormGrid>}
    <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void save()}>Save</Button></div>
  </Section>;
}

/** Which web search the research behind "Suggest from the photo" uses: one of the search APIs with a key saved. */
function WebSearchSettings({ apis, tick, onProvider }: { apis: ApiState | null; tick: number; onProvider: (p: string) => void }) {
  const [s, setS] = useState<{ provider: SearchProvider; ready: Exclude<SearchProvider, "none">[] } | null>(null);
  const [provider, setProvider] = useState<SearchProvider>("none"), [busy, setBusy] = useState(false);
  const load = () => api<{ provider: SearchProvider; ready: Exclude<SearchProvider, "none">[] }>("GET", "/api/settings/search").then((r) => { setS(r); setProvider(r.provider); onProvider(r.provider); });
  useEffect(() => { void load().catch(() => {}); }, [tick, apis]);
  if (!s) return null;
  const save = async () => {
    setBusy(true);
    try { await api("PUT", "/api/settings/search", { provider }); await load(); notify("Saved"); }
    catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  const choices = [...new Set([...s.ready, ...(s.provider !== "none" ? [s.provider] : [])])] as Exclude<SearchProvider, "none">[];
  return <Section title={<><Globe className="size-4" />Web research</>} contentClassName="flex flex-col gap-4"
    description="“Suggest from the photo” searches the web to check what the item represents, and lists its sources. Only the search words (never the photos) go to the search service.">
    {choices.length ? <div className="segmented self-start" role="group" aria-label="Web search">
      <button type="button" aria-pressed={provider === "none"} onClick={() => setProvider("none")}>Off</button>
      {choices.map((p) => <button key={p} type="button" aria-pressed={provider === p} onClick={() => setProvider(p)} translate="no">{SEARCH_NAME[p]}</button>)}
    </div> : <p className="text-sm text-muted-foreground">Add a web search API under APIs below (Tavily, RapidAPI, Brave Search or Serper), then choose it here.</p>}
    {choices.length > 0 && <div className="flex flex-wrap gap-2"><Button disabled={busy || provider === s.provider} onClick={() => void save()}>Save</Button></div>}
  </Section>;
}

function SecuritySettings() {
  const { refresh, user } = useAuth();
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
