/** Settings: where you are and your VPN, your subscriptions, the TMDB key, result options, security
 *  and your data, in the kit's Settings order (SettingsPage). */
import { KeyRound, ListFilter, LogOut, MonitorSmartphone, ShieldCheck, Sparkles, Trash2, HardDrive, Tv } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ApiMenu, type ApiDef, type ApiStatus, type MyKeysInfo } from "@/components/kit/apis";
import { RecoveryCodes } from "@/components/kit/auth";
import { CheckRow, ConfirmButton, ErrorText, Field, FormGrid, Section } from "@/components/kit/blocks";
import { ACTIVITY_PAGE, ActivitySection, SettingsPage, SignedInDevices } from "@/components/kit/settings";
import { SearchSelect, type Option } from "@/components/kit/multi-select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ServiceLogo, TmdbCredit } from "@/components/stream";
import { TastesForm } from "@/components/tastes";
import { api, ApiError, safeSrc, TEST_PAGE } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/countries";
import { useData } from "@/lib/data";
import { notify } from "@/lib/toast";
import { PublicAddressSettings } from "@/components/public-address";
import { PocketIdSettings } from "@/components/sso";
import { PeopleSettings } from "@/components/people";
import { AlertList, NotificationSettings } from "@/components/alerts";

interface ProviderInfo { name: string; logo: string | null; channel: boolean; regions: number }

export default function Settings() {
  return <SettingsPage
    app={<>
      <Preferences />
      <Recommendations />
      {!TEST_PAGE && <AlertList />}
    </>}
    notifications={!TEST_PAGE && <NotificationSettings />}
    apis={<ApiSettings />}
    people={!TEST_PAGE && <PeopleSettings description="Everyone has their own services, tastes and lists, and sees only those. Admins approve account requests, manage people and look after the keys." />}
    pocketId={!TEST_PAGE && <PocketIdSettings />}
    publicAddress={!TEST_PAGE && <AdminOnly><PublicAddressSettings /></AdminOnly>}
    security={!TEST_PAGE && <SecuritySettings />}
    activity={!TEST_PAGE && <ActivitySettings />}
    data={!TEST_PAGE && <YourData />}
    footer={<TmdbCredit />} />;
}

function AdminOnly({ children }: { children: ReactNode }) { return useAuth().isAdmin ? <>{children}</> : null; }

function Preferences() {
  const { settings: s, save } = useData();
  const { isAdmin } = useAuth();
  const [services, setServices] = useState(s.myServices);
  const [hideChannels, setHideChannels] = useState(s.hideChannels);
  const [includeSpecials, setIncludeSpecials] = useState(s.includeSpecials);
  const [all, setAll] = useState<ProviderInfo[] | null>(null);
  const [showChannels, setShowChannels] = useState(false);
  const [note, setNote] = useState("Loading the service list…");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ providers: ProviderInfo[] }>("api/providers").then((r) => { setAll(r.providers); setNote(`${r.providers.length} services known to TMDB.`); })
      .catch((e) => setNote(`Couldn't load the service list (${(e as Error).message}). Your current selection is kept.`));
  }, []);
  const serviceOptions: Option[] = useMemo(() => {
    const known = new Set((all ?? []).map((p) => p.name));
    const extra = services.filter((n) => !known.has(n)).map((n) => ({ name: n, logo: null, channel: false, regions: 0 }));
    return [...(all ?? []), ...extra].filter((p) => services.includes(p.name) || showChannels || !p.channel).map((p) => {
      const src = safeSrc(p.logo);
      return { value: p.name, label: p.name, hint: p.regions ? `${p.regions} countr${p.regions === 1 ? "y" : "ies"}` : "", icon: src ? <img src={src} alt="" className="size-5 rounded" loading="lazy" /> : undefined };
    });
  }, [all, services, showChannels]);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(""); setBusy(true);
    const payload: Record<string, unknown> = { myServices: services, hideChannels, includeSpecials };
    try { await save(payload); notify("Settings saved"); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return <form onSubmit={submit} className="flex flex-col gap-4">
    <Section title={<><Tv className="size-4" />My subscriptions</>} description="They're outlined in the results and listed first, so you can see when a VPN hop is all you need." contentClassName="flex flex-col gap-3">
      <Field label="Streaming services"><SearchSelect id="st-services" multiple options={serviceOptions} value={services} onChange={setServices} searchPlaceholder="Find a service…"
        summary={(x) => (x.length ? `${x.length} selected: ${x.slice(0, 3).join(", ")}${x.length > 3 ? " …" : ""}` : "No subscriptions picked")} /></Field>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <CheckRow label="Show add-on channels"><Checkbox checked={showChannels} onCheckedChange={(c) => setShowChannels(c === true)} /></CheckRow>
        <span className="text-muted-foreground">{note}</span>
      </div>
      {services.length > 0 && <div className="flex flex-wrap gap-2">{services.map((n) => <span key={n} className="inline-flex items-center gap-2 rounded-lg border py-1 pr-2.5 pl-1 text-sm"><ServiceLogo name={n} size="sm" />{n}</span>)}</div>}
      <p className="text-xs text-muted-foreground">Where you are and your VPN are set on Home and in Search → Where to watch.</p>
    </Section>

    <Section title={<><ListFilter className="size-4" />Results</>} contentClassName="flex flex-col gap-3">
      <CheckRow label="Hide add-on channels (Amazon and Apple TV channels)"><Checkbox checked={hideChannels} onCheckedChange={(c) => setHideChannels(c === true)} /></CheckRow>
      <CheckRow label={'Include "Specials" (season 0)'}><Checkbox checked={includeSpecials} onCheckedChange={(c) => setIncludeSpecials(c === true)} /></CheckRow>
    </Section>

    <div className="flex flex-wrap items-center justify-end gap-3"><ErrorText msg={error} /><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button></div>
  </form>;
}

/** The data sources (the kit's APIs menu): TMDB is required, the others add ratings and audio. One key each, for
 *  everyone on this app; only admins see the key fields. Keys are stored encrypted and never shown again. */
const API_FIELD: Record<string, "tmdbKey" | "mdblistKey" | "omdbKey" | "saKey"> = { tmdb: "tmdbKey", mdblist: "mdblistKey", omdb: "omdbKey", rapidapi: "saKey" };
const CATALOG: ApiDef[] = [
  { id: "tmdb", name: "TMDB", group: "Streaming data", required: true, link: "https://www.themoviedb.org/settings/api",
    what: "Streaming data per country (powered by JustWatch), posters and cinema releases. Required.",
    how: "themoviedb.org → Settings → API: the API Read Access Token or the API key." },
  { id: "mdblist", name: "MDBList", group: "Ratings", link: "https://mdblist.com/preferences/",
    what: "Best for Rotten Tomatoes: critics and audience scores, plus IMDb, for movies and series.",
    how: "Sign in at mdblist.com, then Preferences → API key (free: 1,000 lookups a day)." },
  { id: "omdb", name: "OMDb", group: "Ratings", link: "https://www.omdbapi.com/apikey.aspx",
    what: "Rotten Tomatoes (mostly movies) and IMDb scores. With MDBList too, MDBList comes first.",
    how: "Get a free key at omdbapi.com (1,000 lookups a day)." },
  { id: "rapidapi", name: "Streaming Availability (RapidAPI)", group: "Audio and subtitles", link: "https://rapidapi.com/movie-of-the-night-movie-of-the-night-default/api/streaming-availability",
    what: "English audio and subtitles per service and country.",
    how: "Your RapidAPI key, subscribed to the Streaming Availability API (free plan, limited calls a day)." },
];

function ApiSettings() {
  const { settings: s, save, reload } = useData();
  const { isAdmin } = useAuth();
  const [from, setFrom] = useState<{ apis: Record<string, ApiStatus>; myKeys: MyKeysInfo } | null>(null);
  useEffect(() => { if (isAdmin && !TEST_PAGE) api<{ apis: Record<string, ApiStatus>; myKeys: MyKeysInfo }>("api/settings/apis").then((r) => { setFrom(r); if (r.myKeys.managed) void reload(); }, () => {}); }, [isAdmin, reload]);
  const status: Record<string, ApiStatus> = from?.myKeys.managed ? from.apis : { tmdb: { keySet: s.hasTmdbKey }, mdblist: { keySet: s.hasMdblistKey }, omdb: { keySet: s.hasOmdbKey }, rapidapi: { keySet: s.hasSaKey } };
  const change = async (patch: Record<string, unknown>, done: string) => { await save(patch); notify(done); };
  return <ApiMenu catalog={CATALOG} status={status} canEdit={isAdmin} myKeys={isAdmin ? from?.myKeys : undefined}
    checks={["rapidapi"]} onCheck={async () => { await api("api/settings/apis/rapidapi/check", { method: "POST", body: {} }); }}
    readOnlyText="The keys for TMDB, ratings and audio are the same for everyone on this app. An admin looks after them."
    description="Where StreamScout gets its data, for everyone on this app. Keys are stored encrypted and never shown again."
    onSave={(id, key) => change({ [API_FIELD[id]!]: key }, "Key saved")} onRemove={(id) => change({ clear: [API_FIELD[id]] }, "Key removed")} />;
}

interface Feedback { type: "tv" | "movie"; id: string; kind: "watched" | "dislike" | "like"; name: string; ts: number }
const KIND_TEXT: Record<Feedback["kind"], string> = { watched: "Watched", dislike: "Not for me", like: "More like this" };

function Recommendations() {
  const [list, setList] = useState<Feedback[] | null>(null);
  const load = () => api<{ feedback: Feedback[] }>("api/feedback").then((r) => setList(r.feedback), () => setList([]));
  useEffect(() => { if (!TEST_PAGE) void load(); else setList([]); }, []);
  return <Section title={<><Sparkles className="size-4" />Recommendations</>} description="What Home suggests: a movie and a series per subscription each day, matching these tastes." contentClassName="flex flex-col gap-6">
    <TastesForm />
    <div className="flex flex-col gap-3 border-t pt-5">
      <div className="text-sm font-medium">Your marks <span className="font-normal text-muted-foreground">· titles you marked on Home; remove one to undo it</span></div>
      {list && list.length ? <div className="flex max-h-80 flex-col divide-y overflow-auto rounded-lg border">{list.map((f) => <div key={f.type + f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
        <span className="min-w-0 flex-1 truncate font-medium">{f.name || `${f.type} ${f.id}`}</span>
        <span className="text-xs text-muted-foreground">{f.type === "movie" ? "Movie" : "Series"} · {KIND_TEXT[f.kind]}</span>
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={async () => {
          try { await api(`api/feedback/${f.type}/${f.id}`, { method: "DELETE" }); await load(); } catch (e) { notify((e as Error).message, true); }
        }}>Undo</Button></div>)}</div>
        : <p className="text-sm text-muted-foreground">Nothing marked yet.</p>}
    </div>
  </Section>;
}

interface SessionRow { id: number; current: boolean; device?: string; ip?: string; lastSeenAt: number; createdAt?: number }
interface SecEvent { id: number; ts: number; event: string; ip?: string; username?: string }
const EVENT_TEXT: Record<string, string> = {
  setup: "Account created", login: "Signed in", login_ok: "Signed in", login_failed: "Wrong password", lockout: "Sign-in paused after wrong passwords", logout: "Signed out",
  password_changed: "Password changed", recovery_used: "Password reset with a recovery code", recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made",
  reauth: "Password confirmed", reauth_ok: "Password confirmed", reauth_failed: "Password confirmation failed", session_revoked: "Device signed out", sessions_revoked: "Other devices signed out",
  password_change: "Password changed", recovery_code_used: "Password reset with a recovery code", settings_change: "Settings changed",
  startup: "StreamScout started", shutdown: "StreamScout stopped", degraded: "Storage unavailable",
  signup_requested: "Account requested", sso_login_ok: "Signed in with Pocket ID", sso_failed: "Pocket ID sign-in refused", sso_linked: "Pocket ID linked", sso_unlinked: "Pocket ID unlinked", user_created: "Person added", user_approved: "Account request approved", user_rejected: "Account request turned down",
  user_changed: "Person's rights changed", user_deleted: "Person removed", password_reset_by_admin: "Password set by an admin", permission_denied: "Admin-only action refused",
  owner_reset_started: "Owner reset started", password_reset_by_owner: "Password reset by the Umbrel's owner",
  settings_changed: "Settings changed", delete_all: "All my data deleted", csrf_refused: "Request from another site refused", auth_refused: "Request without sign-in refused", rate_limited: "Too many requests",
};

const device = (ua = "") => /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
const browser = (ua = "") => /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";

function SecuritySettings() {
  const { withReauth, signOut } = useAuth();
  const { me, reload } = useData();
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [pw, setPw] = useState({ next: "", again: "" });
  const [codes, setCodes] = useState<string[] | null>(null);
  const load = () => {
    api<{ sessions: SessionRow[] }>("api/sessions").then((r) => setSessions(r.sessions), () => {});
  };
  useEffect(load, []);
  const fail = (e: unknown) => { if (!(e instanceof ApiError && e.code === "cancelled")) notify((e as Error).message, true); };

  return <Section title={<><ShieldCheck className="size-4" />Security</>} contentClassName="flex flex-col gap-6"
    description="Your own password protects the app, also when Umbrel's login is switched off or the app is opened over Tor or another device on your network.">
    <form className="change-password flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault();
      if (pw.next !== pw.again) return notify("The two new passwords don't match", true);
      try { await withReauth(() => api("api/auth/password", { method: "POST", body: { newPassword: pw.next } })); setPw({ next: "", again: "" }); notify("Password changed. Other devices are signed out."); load(); }
      catch (err) { fail(err); }
    }}>
      <div className="text-sm font-medium">Change password <span className="font-normal text-muted-foreground">· signs out every other device</span></div>
      <FormGrid>
        <Field label="New password"><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} maxLength={128} /></Field>
        <Field label="New password again"><Input type="password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} maxLength={128} /></Field>
      </FormGrid>
      <div><Button type="submit" variant="secondary" disabled={!pw.next}><KeyRound />Change password</Button></div>
    </form>

    <div className="flex flex-col gap-3 border-t pt-5">
      <div className="text-sm font-medium">Recovery codes <span className="font-normal text-muted-foreground">· {me.codesLeft} of 10 left</span></div>
      <p className="text-sm text-muted-foreground">If you forget your password, a recovery code lets you set a new one. Making new codes cancels the old ones.</p>
      {codes ? <div className="max-w-md"><RecoveryCodes codes={codes} doneLabel="Done" onDone={() => { setCodes(null); void reload(); }} /></div>
        : <div><Button variant="secondary" onClick={async () => {
          try { const r = await withReauth(() => api<{ recoveryCodes: string[] }>("api/auth/recovery-codes", { method: "POST", body: {} })); setCodes(r.recoveryCodes); } catch (err) { fail(err); }
        }}>Make new codes</Button></div>}
    </div>

    <SignedInDevices className="border-t pt-5" count={sessions ? sessions.length : null}
      action={sessions && sessions.length > 1 && <Button size="sm" variant="outline" onClick={async () => {
          try { const r = await api<{ signedOut: number }>("api/sessions/revoke-others", { method: "POST", body: {} }); notify(`Signed out ${r.signedOut} other device${r.signedOut === 1 ? "" : "s"}`); load(); } catch (err) { fail(err); }
        }}><LogOut />Sign out other devices</Button>}>
      <div className="flex flex-col divide-y rounded-lg border">{sessions?.map((x) => <div key={x.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <MonitorSmartphone className="size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1"><div className="font-medium">{device(x.device)} {browser(x.device) && `· ${browser(x.device)}`} {x.current && <span className="ml-1 rounded-full bg-positive/10 px-2 py-0.5 text-xs text-positive">this device</span>}</div>
          <div className="text-xs text-muted-foreground">{x.createdAt ? `Signed in ${fmtDate(x.createdAt)} · ` : ""}last active {fmtDate(x.lastSeenAt)}{x.ip ? ` · ${x.ip}` : ""}</div></div>
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={async () => {
          try { await api(`api/sessions/${x.id}`, { method: "DELETE" }); if (x.current) await signOut(); else load(); } catch (err) { fail(err); }
        }}>{x.current ? "Sign out" : "Revoke"}</Button>
      </div>)}</div>
    </SignedInDevices>
  </Section>;
}

/** Settings → Activity: the security log, newest first, a page at a time (admins see everyone's). */
function ActivitySettings() {
  const { isAdmin } = useAuth();
  const [events, setEvents] = useState<SecEvent[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  useEffect(() => { api<{ events: SecEvent[]; hasMore: boolean }>(`api/security/events?limit=${ACTIVITY_PAGE}`).then((r) => { setEvents(r.events); setMore(r.hasMore); setPage(0); }, () => {}); }, []);
  return <ActivitySection everyone={isAdmin}>
      <div className="activity-log overflow-x-auto rounded-lg border">
        {events.length ? <ul className="divide-y">{events.map((e) => <li key={e.id} className="flex items-center gap-3 px-3 py-2 text-sm">
          <span className="w-40 shrink-0 text-muted-foreground">{fmtDate(e.ts)}</span>
          {isAdmin && <span className="w-24 shrink-0 truncate" translate="no">{e.username || "—"}</span>}
          <span className={/failed|lockout|refused|limited/.test(e.event) ? "flex-1 text-negative" : "flex-1"}>{EVENT_TEXT[e.event] || e.event.replace(/_/g, " ")}</span>
          <span className="text-muted-foreground">{e.ip || "–"}</span></li>)}</ul>
          : <p className="py-4 text-center text-sm text-muted-foreground">Nothing yet.</p>}
      </div>
      {more && <div><Button size="sm" variant="outline" onClick={async () => {
        try { const r = await api<{ events: SecEvent[]; hasMore: boolean }>(`api/security/events?limit=${ACTIVITY_PAGE}&page=${page + 1}`); setEvents([...events, ...r.events]); setMore(r.hasMore); setPage(page + 1); } catch (err) { notify((err as Error).message, true); }
      }}>Older events</Button></div>}
  </ActivitySection>;
}

function YourData() {
  const { withReauth } = useAuth();
  const { reload } = useData();
  return <Section title={<><HardDrive className="size-4" />Your data</>} contentClassName="flex flex-col gap-3"
    description="Your services, tastes, watched list and watch list are stored in a SQLite database on your Umbrel, included in Umbrel backups. Deleting removes yours; your account, the app's keys, other people's lists and the security log stay.">
    <div><ConfirmButton variant="outline" size="default" confirmText="Click again to delete" onConfirm={async () => {
      try { await withReauth(() => api("api/data/delete-all", { method: "POST", body: {} })); await reload(); notify("All your data deleted"); }
      catch (err) { if (!(err instanceof ApiError && err.code === "cancelled")) notify((err as Error).message, true); }
    }}><Trash2 />Delete all my data</ConfirmButton></div>
  </Section>;
}
