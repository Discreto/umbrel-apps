/** Settings: the tracking service (pkge.net or 17TRACK), how often packages are checked, security (order and layout from the kit's SettingsPage) and your data. */
import { Download, KeyRound, LogOut, MonitorSmartphone, RefreshCw, ShieldCheck, Trash2, Truck, HardDrive } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ApiMenu, type ApiDef, type MyKeysInfo } from "@/components/kit/apis";
import { RecoveryCodes } from "@/components/kit/auth";
import { CheckRow, ErrorText, Field, FormGrid, Section, tableHead } from "@/components/kit/blocks";
import { ACTIVITY_PAGE, ActivitySection, SettingsPage, SignedInDevices } from "@/components/kit/settings";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, download, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { PeopleSettings } from "@/components/people";
import { PublicAddressSettings } from "@/components/public-address";
import { PocketIdSettings } from "@/components/sso";
import { NotificationSettings } from "@/components/notifications";

type Provider = "pkge" | "17track";
interface SettingsData { provider: Provider; keys: Record<Provider, { set: boolean; hint: string | null; shared?: boolean }>; myKeys: MyKeysInfo; trackKeySet: boolean; checkEveryHours: number; autoCheck: boolean }
interface Quota { total: number | null; used: number | null; remaining: number | null; carriers?: number }
interface SessionRow { current: boolean; createdAt: number; lastSeenAt: number; ip: string; userAgent: string }
interface EventRow { ts: number; event: string; ip: string; requestId: string }

const EVENT_TEXT: Record<string, string> = {
  setup: "Account created", login_ok: "Signed in", login_failed: "Wrong password", login_throttled: "Sign-in slowed down after wrong passwords", lockout: "Sign-in paused after wrong passwords",
  logout: "Signed out", logout_others: "Other devices signed out", password_change: "Password changed", recovery_used: "Password reset with a recovery code",
  recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made", reauth_ok: "Password confirmed", reauth_failed: "Password confirmation failed",
  settings_change: "Settings changed", export: "Data exported", delete: "Something deleted", delete_all: "All data deleted",
  parcel_added: "Package added", parcel_received: "Package received and archived", notification_sent: "Notification sent", notification_failed: "Notification failed", parcels_checked: "Packages checked automatically",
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
  return <SettingsPage
    app={s && isAdmin && <>
      <TrackSettings s={s} reload={load} />
      <CheckingSettings s={s} reload={load} />
    </>}
    notifications={<NotificationSettings description="Hear on your phone when a package is on its way, out for delivery, ready to pick up, delivered or has a problem." />}
    apis={s && isAdmin && <ApiSettings s={s} reload={load} />}
    people={<PeopleSettings />}
    pocketId={<PocketIdSettings />}
    publicAddress={isAdmin && <PublicAddressSettings />}
    security={<SecuritySettings />}
    activity={<ActivitySettings />}
    data={<YourData />}
  />;
}

const SERVICES: Record<Provider, { name: string }> = { pkge: { name: "pkge.net" }, "17track": { name: "17TRACK" } };
/** The tracking services MyParcels supports, for Settings → APIs. */
const CATALOG: ApiDef[] = [
  { id: "pkge", name: "pkge.net", group: "Parcel tracking", link: "https://business.pkge.net",
    what: "Tracking updates from hundreds of carriers, PostNL and DHL included.",
    how: "Free plan: 50 packages a month (letting pkge.net recognise the carrier costs 1/5 extra, so about 41). Make an account at business.pkge.net, open Developers and copy your API key." },
  { id: "17track", name: "17TRACK", group: "Parcel tracking", link: "https://api.17track.net",
    what: "Tracking updates from thousands of carriers worldwide.",
    how: "Make a developer account at api.17track.net (separate from the normal 17track.net account) and copy the key from its settings." },
];

/** Keys for the tracking services: the kit's APIs menu. A new key is checked with the service before it is saved. */
function ApiSettings({ s, reload }: { s: SettingsData; reload: () => Promise<void> }) {
  const status = Object.fromEntries((Object.keys(SERVICES) as Provider[]).map((p) => [p, { keySet: s.keys[p].set, keyHint: s.keys[p].hint ?? "", shared: s.keys[p].shared, use: s.provider === p && s.keys[p].set ? "In use for tracking." : undefined }]));
  const wrap = async (f: () => Promise<unknown>, done: string) => { try { await f(); notify(done); await reload(); } catch (e) { throw new Error(errorText(e)); } };
  return <ApiMenu catalog={CATALOG} status={status} myKeys={s.myKeys} description="The tracking services MyParcels can use. Only tracking numbers (and the postcode you enter) are sent to them. Keys are stored encrypted and never shown again."
    onSave={(id, key) => wrap(async () => { await api("POST", `/api/settings/keys/${id}/test`, { key }); await api("PUT", `/api/settings/keys/${id}`, { key }); }, "Key checked and saved")}
    onRemove={(id) => wrap(() => api("DELETE", `/api/settings/keys/${id}`), "Key removed")} />;
}

/** Which tracking service is used (one of those with a key), and how much of its plan is left. */
function TrackSettings({ s, reload }: { s: SettingsData; reload: () => Promise<void> }) {
  const [provider, setProvider] = useState<Provider>(s.provider);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [quota, setQuota] = useState<Quota | null>(null);
  useEffect(() => setProvider(s.provider), [s.provider]);
  useEffect(() => { if (s.trackKeySet) api<{ quota: Quota | null }>("GET", "/api/settings/track-quota").then((r) => setQuota(r.quota), () => {}); }, [s.trackKeySet, s.provider]);
  const ready = (Object.keys(SERVICES) as Provider[]).filter((p) => s.keys[p].set);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try { await api("PUT", "/api/settings/provider", { provider }); notify(t("{name} is in use", { name: SERVICES[provider].name })); await reload(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const k = s.keys[s.provider];
  return <Section title={<><Truck className="size-4" />Tracking service</>}
    description="Where tracking updates come from: one of the tracking APIs you added in Connections → APIs.">
    {!ready.length ? <p className="text-sm text-muted-foreground">{s.myKeys.managed ? t("Add a key for pkge.net or 17TRACK in MyKeys to start tracking.") : "Add pkge.net or 17TRACK in Connections → APIs to start tracking."}</p> :
    <form className="flex flex-col gap-4" onSubmit={save}>
      <div className="segmented self-start" role="group" aria-label="Tracking service">
        {ready.map((p) => <button key={p} type="button" aria-pressed={provider === p} onClick={() => setProvider(p)} translate="no">{SERVICES[p].name}</button>)}
      </div>
      {!k.set && s.myKeys.managed && <p className="text-sm text-destructive">{t("MyKeys has no key for {name} now. Choose the other service, or add the key in MyKeys.", { name: SERVICES[s.provider].name })}</p>}
      {k.set && quota && <p className="text-sm">{quota.total !== null ? t("{name}: {n1} of {n2} used ({x} left).", { name: SERVICES[s.provider].name, n1: quota.used ?? 0, n2: quota.total, x: quota.remaining ?? "?" })
        : quota.carriers ? t("{name}: connected ({n} carriers enabled).", { name: SERVICES[s.provider].name, n: quota.carriers }) : t("{name}: connected.", { name: SERVICES[s.provider].name })}</p>}
      <ErrorText msg={error} />
      <div><Button type="submit" disabled={busy || provider === s.provider}>{t("Use {name}", { name: SERVICES[provider].name })}</Button></div>
      {provider !== s.provider && <p className="text-xs text-muted-foreground">Switching adds your packages on the way to {SERVICES[provider].name} at the next check (each counts towards its plan).</p>}
    </form>}
  </Section>;
}

function CheckingSettings({ s, reload }: { s: SettingsData; reload: () => Promise<void> }) {
  const [hours, setHours] = useState(s.checkEveryHours);
  const [auto, setAuto] = useState(s.autoCheck);
  return <Section title={<><RefreshCw className="size-4" />Checking</>} description="How often packages on the way are checked. Delivered packages are checked once a day until you confirm you received them; archived ones never.">
    <form className="flex flex-col gap-4" onSubmit={async (e) => {
      e.preventDefault();
      try { await api("PUT", "/api/settings/checking", { checkEveryHours: hours, autoCheck: auto }); notify("Saved"); await reload(); } catch (err) { notify(errorText(err), true); }
    }}>
      <FormGrid><Field label="Check every (hours)" hint="2 to 48."><Input type="number" min={2} max={48} value={hours} onChange={(e) => setHours(Number(e.target.value))} /></Field></FormGrid>
      <CheckRow label="Check packages automatically"><Checkbox checked={auto} onCheckedChange={(v) => setAuto(v === true)} /></CheckRow>
      <div><Button type="submit" variant="secondary" disabled={hours === s.checkEveryHours && auto === s.autoCheck}>Save</Button></div>
    </form>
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
    description="Export gives you everything MyParcels holds about your packages as one JSON file. It is stored in a SQLite database on your Umbrel, included in Umbrel backups.">
    <div><Button onClick={() => void download("/api/export/all", "myparcels-export.json").catch((e) => notify(errorText(e), true))}><Download />Everything as JSON</Button></div>
    <form className="flex flex-wrap items-end gap-2 border-t pt-4" onSubmit={async (e) => {
      e.preventDefault();
      try { await api("POST", "/api/data/delete-all", { confirm }); setConfirm(""); notify("All packages were deleted"); } catch (err) { notify(errorText(err), true); }
    }}>
      <Field label="Type DELETE to confirm" hint="This removes all packages, also the archive. It can't be undone." className="w-full sm:w-96"><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></Field>
      <Button type="submit" variant="destructive" disabled={confirm !== "DELETE"}><Trash2 />Delete all data</Button>
    </form>
  </Section>;
}
