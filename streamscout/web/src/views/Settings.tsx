/** Settings: where you are and your VPN, your subscriptions, the TMDB key, result options, security
 *  (same layout as MyFinances) and your data. */
import { KeyRound, LogOut, MonitorSmartphone, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { RecoveryCodes } from "@/components/kit/auth";
import { CheckRow, ConfirmButton, ErrorText, Field, FormGrid, PageHeader, Section } from "@/components/kit/blocks";
import { SearchSelect, type Option } from "@/components/kit/multi-select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { TmdbCredit } from "@/components/stream";
import { TastesForm } from "@/components/tastes";
import { api, ApiError, safeSrc, TEST_PAGE } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { COUNTRIES, countryName, countryOptions, flag, fmtDate } from "@/lib/countries";
import { useData } from "@/lib/data";
import { notify } from "@/lib/toast";
import { PublicAddressSettings } from "@/components/public-address";

interface ProviderInfo { name: string; logo: string | null; channel: boolean; regions: number }

export default function Settings() {
  return <>
    <PageHeader title="Settings" description="Where you are, which VPN you use and what you pay for." />
    <div className="flex flex-col gap-4">
      <Preferences />
      <Recommendations />
      {!TEST_PAGE && <PublicAddressSettings />}
      {!TEST_PAGE && <SecuritySettings />}
      {!TEST_PAGE && <YourData />}
    </div>
    <TmdbCredit />
  </>;
}

function Preferences() {
  const { settings: s, vpns, save } = useData();
  const [home, setHome] = useState(s.homeCountry);
  const [vpnId, setVpnId] = useState(s.vpnProvider);
  const [custom, setCustom] = useState(s.customVpnCountries);
  const [services, setServices] = useState(s.myServices);
  const [hideChannels, setHideChannels] = useState(s.hideChannels);
  const [includeSpecials, setIncludeSpecials] = useState(s.includeSpecials);
  const [tmdb, setTmdb] = useState("");
  const [clearTmdb, setClearTmdb] = useState(false);
  const [omdb, setOmdb] = useState(""), [clearOmdb, setClearOmdb] = useState(false);
  const [saKey, setSaKey] = useState(""), [clearSa, setClearSa] = useState(false);
  const [mdb, setMdb] = useState(""), [clearMdb, setClearMdb] = useState(false);
  const [all, setAll] = useState<ProviderInfo[] | null>(null);
  const [showChannels, setShowChannels] = useState(false);
  const [note, setNote] = useState("Loading the service list…");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ providers: ProviderInfo[] }>("api/providers").then((r) => { setAll(r.providers); setNote(`${r.providers.length} services known to TMDB.`); })
      .catch((e) => setNote(`Couldn't load the service list (${(e as Error).message}). Your current selection is kept.`));
  }, []);
  const countries = useMemo(() => [...COUNTRIES].sort((a, b) => countryName(a).localeCompare(countryName(b), "en", { sensitivity: "base" })), []);
  const serviceOptions: Option[] = useMemo(() => {
    const known = new Set((all ?? []).map((p) => p.name));
    const extra = services.filter((n) => !known.has(n)).map((n) => ({ name: n, logo: null, channel: false, regions: 0 }));
    return [...(all ?? []), ...extra].filter((p) => services.includes(p.name) || showChannels || !p.channel).map((p) => {
      const src = safeSrc(p.logo);
      return { value: p.name, label: p.name, hint: p.regions ? `${p.regions} countr${p.regions === 1 ? "y" : "ies"}` : "", icon: src ? <img src={src} alt="" className="size-5 rounded" loading="lazy" /> : undefined };
    });
  }, [all, services, showChannels]);
  const v = vpns.vpns.find((x) => x.id === vpnId);
  const vpnInfo = vpnId === "none" ? "The VPN column and filter are turned off." : vpnId === "custom" ? "Tick every country your VPN offers."
    : v?.all ? `${v.name} offers (virtual) locations in nearly every country.` : v ? `${v.countries.length} countries. Lists change often; pick "Custom list" if yours differs. Updated ${vpns.updated}.` : "";

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(""); setBusy(true);
    const payload: Record<string, unknown> = { homeCountry: home, myServices: services, vpnProvider: vpnId, customVpnCountries: custom, hideChannels, includeSpecials };
    if (tmdb.trim()) payload.tmdbKey = tmdb.trim();
    if (omdb.trim()) payload.omdbKey = omdb.trim();
    if (saKey.trim()) payload.saKey = saKey.trim();
    if (mdb.trim()) payload.mdblistKey = mdb.trim();
    const clear = [clearTmdb && "tmdbKey", clearOmdb && "omdbKey", clearSa && "saKey", clearMdb && "mdblistKey"].filter(Boolean);
    if (clear.length) payload.clear = clear;
    try { await save(payload); setTmdb(""); setOmdb(""); setSaKey(""); setMdb(""); setClearTmdb(false); setClearOmdb(false); setClearSa(false); setClearMdb(false); notify("Settings saved"); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return <form onSubmit={submit} className="flex flex-col gap-4">
    <Section title="Where you are" description="Your home country is checked first; everything else is a VPN hop away." contentClassName="flex flex-col gap-4">
      <FormGrid className="lg:grid-cols-2">
        <Field label="Home country"><NativeSelect value={home} onChange={(e) => setHome(e.target.value)}>
          {countries.map((c) => <NativeSelectOption key={c} value={c}>{flag(c)} {countryName(c)}</NativeSelectOption>)}</NativeSelect></Field>
        <Field label="My VPN" hint={vpnInfo}><NativeSelect value={vpnId} onChange={(e) => setVpnId(e.target.value)}>
          {vpns.vpns.map((x) => <NativeSelectOption key={x.id} value={x.id}>{x.name}{x.all ? " · all countries" : ` · ${x.countries.length} countries`}</NativeSelectOption>)}
          {vpns.special.map((x) => <NativeSelectOption key={x.id} value={x.id}>{x.name}</NativeSelectOption>)}</NativeSelect></Field>
      </FormGrid>
      {vpnId === "custom" && <FormGrid className="lg:grid-cols-2">
        <Field label="Countries in my VPN"><SearchSelect id="st-vpn-custom" multiple options={countryOptions()} value={custom} onChange={setCustom} searchPlaceholder="Find a country…"
          summary={(c) => (c.length ? `${c.length} countr${c.length === 1 ? "y" : "ies"}: ${c.slice(0, 6).join(" ")}${c.length > 6 ? " …" : ""}` : "Pick the countries your VPN has servers in")} /></Field>
        <Field label="Start from a provider's list (replaces the ticks)"><NativeSelect value="" onChange={(e) => { const p = vpns.vpns.find((x) => x.id === e.target.value); if (p) setCustom(p.countries); }}>
          <NativeSelectOption value="">Copy a provider's list…</NativeSelectOption>
          {vpns.vpns.filter((x) => !x.all).map((x) => <NativeSelectOption key={x.id} value={x.id}>{x.name} · {x.countries.length} countries</NativeSelectOption>)}</NativeSelect></Field>
      </FormGrid>}
    </Section>

    <Section title="My subscriptions" description="They're outlined in the results and listed first, so you can see when a VPN hop is all you need." contentClassName="flex flex-col gap-3">
      <Field label="Streaming services"><SearchSelect id="st-services" multiple options={serviceOptions} value={services} onChange={setServices} searchPlaceholder="Find a service…"
        summary={(x) => (x.length ? `${x.length} selected: ${x.slice(0, 3).join(", ")}${x.length > 3 ? " …" : ""}` : "No subscriptions picked")} /></Field>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <CheckRow label="Show add-on channels"><Checkbox checked={showChannels} onCheckedChange={(c) => setShowChannels(c === true)} /></CheckRow>
        <span className="text-muted-foreground">{note}</span>
      </div>
    </Section>

    <Section title="TMDB" description="Where the streaming data comes from (powered by JustWatch)." contentClassName="flex flex-col gap-3">
      <Field label={`TMDB read access token or API key ${s.hasTmdbKey ? "(saved)" : "(required)"}`} hint="From themoviedb.org → Settings → API. Stored encrypted; it is never shown again." className="max-w-xl">
        <Input type="password" autoComplete="off" spellCheck={false} value={tmdb} onChange={(e) => setTmdb(e.target.value)} placeholder={s.hasTmdbKey ? "Saved. Leave empty to keep it." : "Required"} /></Field>
      {s.hasTmdbKey && <CheckRow label="Remove the saved TMDB key"><Checkbox checked={clearTmdb} onCheckedChange={(c) => setClearTmdb(c === true)} /></CheckRow>}
    </Section>

    <Section title="Scores and languages" description="Optional. All keys are free, stored encrypted and never shown again. For Rotten Tomatoes scores, MDBList finds far more titles (series too) than OMDb; with both, MDBList comes first." contentClassName="flex flex-col gap-4">
      <FormGrid className="lg:grid-cols-2">
        <Field label={`MDBList key ${s.hasMdblistKey ? "(saved)" : ""}`} hint="Best for Rotten Tomatoes: critics and audience scores, plus IMDb. Sign in at mdblist.com, then Preferences → API key (free: 1,000 lookups a day).">
          <Input type="password" autoComplete="off" spellCheck={false} value={mdb} onChange={(e) => setMdb(e.target.value)} placeholder={s.hasMdblistKey ? "Saved. Leave empty to keep it." : "Not set"} /></Field>
        <Field label={`OMDb key ${s.hasOmdbKey ? "(saved)" : ""}`} hint="Rotten Tomatoes (mostly movies) and IMDb scores. Get one at omdbapi.com (free: 1,000 lookups a day).">
          <Input type="password" autoComplete="off" spellCheck={false} value={omdb} onChange={(e) => setOmdb(e.target.value)} placeholder={s.hasOmdbKey ? "Saved. Leave empty to keep it." : "Not set"} /></Field>
        <Field label={`Streaming Availability key ${s.hasSaKey ? "(saved)" : ""}`} hint="For English audio and subtitles per service. A RapidAPI key for the Streaming Availability API (free plan, limited calls a day).">
          <Input type="password" autoComplete="off" spellCheck={false} value={saKey} onChange={(e) => setSaKey(e.target.value)} placeholder={s.hasSaKey ? "Saved. Leave empty to keep it." : "Not set"} /></Field>
      </FormGrid>
      {(s.hasOmdbKey || s.hasSaKey || s.hasMdblistKey) && <div className="flex flex-wrap gap-4">
        {s.hasMdblistKey && <CheckRow label="Remove the MDBList key"><Checkbox checked={clearMdb} onCheckedChange={(c) => setClearMdb(c === true)} /></CheckRow>}
        {s.hasOmdbKey && <CheckRow label="Remove the OMDb key"><Checkbox checked={clearOmdb} onCheckedChange={(c) => setClearOmdb(c === true)} /></CheckRow>}
        {s.hasSaKey && <CheckRow label="Remove the Streaming Availability key"><Checkbox checked={clearSa} onCheckedChange={(c) => setClearSa(c === true)} /></CheckRow>}
      </div>}
    </Section>

    <Section title="Results" contentClassName="flex flex-col gap-3">
      <CheckRow label="Hide add-on channels (Amazon and Apple TV channels)"><Checkbox checked={hideChannels} onCheckedChange={(c) => setHideChannels(c === true)} /></CheckRow>
      <CheckRow label={'Include "Specials" (season 0)'}><Checkbox checked={includeSpecials} onCheckedChange={(c) => setIncludeSpecials(c === true)} /></CheckRow>
    </Section>

    <div className="flex flex-wrap items-center justify-end gap-3"><ErrorText msg={error} /><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button></div>
  </form>;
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
interface SecEvent { id: number; ts: number; event: string; ip?: string }
const EVENT_TEXT: Record<string, string> = {
  setup: "Account created", login: "Signed in", login_ok: "Signed in", login_failed: "Wrong password", lockout: "Sign-in paused after wrong passwords", logout: "Signed out",
  password_changed: "Password changed", recovery_used: "Password reset with a recovery code", recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made",
  reauth: "Password confirmed", reauth_ok: "Password confirmed", reauth_failed: "Password confirmation failed", session_revoked: "Device signed out", sessions_revoked: "Other devices signed out",
  password_change: "Password changed", recovery_code_used: "Password reset with a recovery code", settings_change: "Settings changed",
  startup: "StreamScout started", shutdown: "StreamScout stopped", degraded: "Storage unavailable",
  settings_changed: "Settings changed", delete_all: "All data deleted", csrf_refused: "Request from another site refused", auth_refused: "Request without sign-in refused", rate_limited: "Too many requests",
};

const device = (ua = "") => /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
const browser = (ua = "") => /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";

function SecuritySettings() {
  const { withReauth, signOut } = useAuth();
  const { me, reload } = useData();
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [events, setEvents] = useState<SecEvent[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [pw, setPw] = useState({ next: "", again: "" });
  const [codes, setCodes] = useState<string[] | null>(null);
  const load = () => {
    api<{ sessions: SessionRow[] }>("api/sessions").then((r) => setSessions(r.sessions), () => {});
    api<{ events: SecEvent[]; hasMore: boolean }>("api/security/events?limit=20").then((r) => { setEvents(r.events); setMore(r.hasMore); setPage(0); }, () => {});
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

    <div className="flex flex-col gap-3 border-t pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="text-sm font-medium">Signed-in devices</div>
        {sessions.length > 1 && <Button size="sm" variant="outline" onClick={async () => {
          try { const r = await api<{ signedOut: number }>("api/sessions/revoke-others", { method: "POST", body: {} }); notify(`Signed out ${r.signedOut} other device${r.signedOut === 1 ? "" : "s"}`); load(); } catch (err) { fail(err); }
        }}><LogOut />Sign out other devices</Button>}</div>
      <div className="flex flex-col divide-y rounded-lg border">{sessions.map((x) => <div key={x.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <MonitorSmartphone className="size-4 text-muted-foreground" />
        <div className="min-w-0 flex-1"><div className="font-medium">{device(x.device)} {browser(x.device) && `· ${browser(x.device)}`} {x.current && <span className="ml-1 rounded-full bg-positive/10 px-2 py-0.5 text-xs text-positive">this device</span>}</div>
          <div className="text-xs text-muted-foreground">{x.createdAt ? `Signed in ${fmtDate(x.createdAt)} · ` : ""}last active {fmtDate(x.lastSeenAt)}{x.ip ? ` · ${x.ip}` : ""}</div></div>
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={async () => {
          try { await api(`api/sessions/${x.id}`, { method: "DELETE" }); if (x.current) await signOut(); else load(); } catch (err) { fail(err); }
        }}>{x.current ? "Sign out" : "Revoke"}</Button>
      </div>)}</div>
    </div>

    <div className="flex flex-col gap-3 border-t pt-5">
      <div className="text-sm font-medium">Activity</div>
      <div className="activity-log max-h-80 overflow-auto rounded-lg border">
        {events.length ? <ul className="divide-y">{events.map((e) => <li key={e.id} className="flex items-center gap-3 px-3 py-2 text-sm">
          <span className="w-40 shrink-0 text-muted-foreground">{fmtDate(e.ts)}</span>
          <span className={/failed|lockout|refused|limited/.test(e.event) ? "flex-1 text-negative" : "flex-1"}>{EVENT_TEXT[e.event] || e.event.replace(/_/g, " ")}</span>
          <span className="text-muted-foreground">{e.ip || "–"}</span></li>)}</ul>
          : <p className="py-4 text-center text-sm text-muted-foreground">Nothing yet.</p>}
      </div>
      {more && <div><Button size="sm" variant="outline" onClick={async () => {
        try { const r = await api<{ events: SecEvent[]; hasMore: boolean }>(`api/security/events?limit=20&page=${page + 1}`); setEvents([...events, ...r.events]); setMore(r.hasMore); setPage(page + 1); } catch (err) { fail(err); }
      }}>Older events</Button></div>}
    </div>
  </Section>;
}

function YourData() {
  const { withReauth } = useAuth();
  const { reload } = useData();
  return <Section title="Your data" contentClassName="flex flex-col gap-3"
    description="Your settings, the saved TMDB key and cached images are stored in a SQLite database on your Umbrel, included in Umbrel backups. Deleting removes them; your account and the security log stay.">
    <div><ConfirmButton variant="outline" size="default" confirmText="Click again to delete" onConfirm={async () => {
      try { await withReauth(() => api("api/data/delete-all", { method: "POST", body: {} })); await reload(); notify("All data deleted"); }
      catch (err) { if (!(err instanceof ApiError && err.code === "cancelled")) notify((err as Error).message, true); }
    }}><Trash2 />Delete all data</ConfirmButton></div>
  </Section>;
}
