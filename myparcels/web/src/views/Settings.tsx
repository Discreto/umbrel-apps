/** Settings: the tracking service (pkge.net or 17TRACK), how often packages are checked, security (same layout as MyFinances) and your data. */
import { Bell, Download, KeyRound, LogOut, MonitorSmartphone, RefreshCw, Send, ShieldCheck, Trash2, Truck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { RecoveryCodes } from "@/components/kit/auth";
import { CheckRow, ErrorText, Field, FormGrid, PageHeader, Section, tableHead } from "@/components/kit/blocks";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, download, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { currentLang, t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { PeopleSettings } from "@/components/people";
import { PublicAddressSettings } from "@/components/public-address";
import { PocketIdSettings } from "@/components/sso";

type Provider = "pkge" | "17track";
interface SettingsData { provider: Provider; keys: Record<Provider, { set: boolean; hint: string | null }>; trackKeySet: boolean; checkEveryHours: number; autoCheck: boolean }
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

interface NS { ntfyServer: string; ntfyTopic: string; ntfyTokenSet: boolean; haWebhookSet: boolean; haWebhookHint: string | null; lang: "en" | "pt" }

/** Phone notifications: ntfy and/or a Home Assistant webhook. */
function NotificationSettings() {
  const [s, setS] = useState<NS | null>(null);
  const [f, setF] = useState({ ntfyServer: "", ntfyTopic: "", ntfyToken: "", haWebhook: "" });
  const [busy, setBusy] = useState(false);
  const load = () => api<NS>("GET", "/api/settings/notifications").then((x) => { setS(x); setF({ ntfyServer: x.ntfyServer, ntfyTopic: x.ntfyTopic, ntfyToken: "", haWebhook: "" }); }, () => {});
  useEffect(() => { void load(); }, []);
  if (!s) return null;
  const save = async (extra: { ntfyToken?: string | null; haWebhook?: string | null } = {}) => {
    setBusy(true);
    try {
      await api("PUT", "/api/settings/notifications", { ntfyServer: f.ntfyServer.trim(), ntfyTopic: f.ntfyTopic.trim(), lang: currentLang() === "pt-PT" ? "pt" : "en",
        ...(f.ntfyToken.trim() ? { ntfyToken: f.ntfyToken.trim() } : {}), ...(f.haWebhook.trim() ? { haWebhook: f.haWebhook.trim() } : {}), ...extra });
      await load(); notify("Saved");
    } catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  const test = async () => { try { const r = await api<{ sent: number }>("POST", "/api/settings/notifications/test"); notify(t("Test sent ({n})", { n: r.sent })); } catch (e) { notify(errorText(e), true); } };
  const randomTopic = () => setF({ ...f, ntfyTopic: `myparcels-${crypto.getRandomValues(new Uint32Array(2)).reduce((a, n) => a + n.toString(36), "")}` });
  return <Section title={<><Bell className="size-4" />Notifications</>} contentClassName="flex flex-col gap-5"
    description="Hear on your phone when a package is on its way, out for delivery, ready to pick up, delivered or has a problem.">
    <div className="flex flex-col gap-3">
      <div className="text-sm font-medium">ntfy <span className="font-normal text-muted-foreground">· {t("the ntfy app on your phone; anyone who knows a topic on ntfy.sh can read it, so use a random one")}</span></div>
      <FormGrid className="lg:grid-cols-3">
        <Field label="ntfy server"><Input value={f.ntfyServer} onChange={(e) => setF({ ...f, ntfyServer: e.target.value })} spellCheck={false} /></Field>
        <Field label="Topic"><Input value={f.ntfyTopic} onChange={(e) => setF({ ...f, ntfyTopic: e.target.value })} spellCheck={false} maxLength={64} placeholder="myparcels-…" translate="no" /></Field>
        <Field label={s.ntfyTokenSet ? `${t("Access token (optional)")} (${t("saved")})` : t("Access token (optional)")}>
          <Input type="password" value={f.ntfyToken} onChange={(e) => setF({ ...f, ntfyToken: e.target.value })} placeholder={s.ntfyTokenSet ? t("Leave empty to keep it") : "tk_…"} autoComplete="off" /></Field>
      </FormGrid>
      <div><Button size="sm" variant="ghost" onClick={randomTopic}>{t("Make a random topic")}</Button></div>
    </div>
    <div className="flex flex-col gap-3 border-t pt-4">
      <div className="text-sm font-medium">Home Assistant <span className="font-normal text-muted-foreground">· {t("for the Home Assistant app on your phone")}</span></div>
      <p className="text-sm text-muted-foreground">{t("In Home Assistant, make an automation with a Webhook trigger and the action “Notifications: send a notification via mobile_app_…” using {{ trigger.json.title }} and {{ trigger.json.message }}. Paste the webhook address here.")}</p>
      <Field label={s.haWebhookSet ? `${t("Webhook address")} (${t("saved for {x}", { x: s.haWebhookHint ?? "" })})` : t("Webhook address")}>
        <Input type="password" value={f.haWebhook} onChange={(e) => setF({ ...f, haWebhook: e.target.value })} placeholder={s.haWebhookSet ? t("Leave empty to keep it") : "http://umbrel.local:8123/api/webhook/…"} autoComplete="off" spellCheck={false} /></Field>
    </div>
    <p className="text-xs text-muted-foreground">{t("Notifications are written in the language this app shows now.")}</p>
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} onClick={() => void save()}>Save</Button>
      <Button variant="outline" disabled={!s.ntfyTopic && !s.haWebhookSet} onClick={() => void test()}><Send />{t("Send a test")}</Button>
      {s.ntfyTokenSet && <Button variant="ghost" disabled={busy} onClick={() => void save({ ntfyToken: null })}>{t("Remove token")}</Button>}
      {s.haWebhookSet && <Button variant="ghost" disabled={busy} onClick={() => void save({ haWebhook: null })}>{t("Remove webhook")}</Button>}
    </div>
  </Section>;
}

export default function Settings() {
  const { isAdmin } = useAuth();
  const [s, setS] = useState<SettingsData | null>(null);
  const load = async () => { try { setS(await api<SettingsData>("GET", "/api/settings")); } catch (e) { notify(errorText(e), true); } };
  useEffect(() => { void load(); }, []);
  return <>
    <PageHeader title="Settings" />
    <div className="flex flex-col gap-4">
      <PeopleSettings />
      {s && isAdmin && <TrackSettings s={s} reload={load} />}
      {s && isAdmin && <CheckingSettings s={s} reload={load} />}
      <NotificationSettings />
      <PocketIdSettings />
      {isAdmin && <PublicAddressSettings />}
      <SecuritySettings />
      <YourData />
    </div>
  </>;
}

const SERVICES: Record<Provider, { name: string; how: React.ReactNode }> = {
  pkge: { name: "pkge.net", how: <>Free plan: 50 packages a month (letting pkge.net recognise the carrier costs 1/5 extra, so about 41). Make an account at business.pkge.net, open Developers and copy your API key.</> },
  "17track": { name: "17TRACK", how: <>Make a developer account at api.17track.net (separate from the normal 17track.net account) and copy the key from its settings.</> },
};

function TrackSettings({ s, reload }: { s: SettingsData; reload: () => Promise<void> }) {
  const [provider, setProvider] = useState<Provider>(s.provider);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [quota, setQuota] = useState<Quota | null>(null);
  const k = s.keys[provider];
  useEffect(() => { setKey(""); setError(""); setQuota(null); }, [provider]);
  useEffect(() => { if (s.trackKeySet) api<{ quota: Quota | null }>("GET", "/api/settings/track-quota").then((r) => setQuota(r.quota), () => {}); }, [s.trackKeySet, s.provider]);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (key.trim()) {
        const t = await api<{ quota: Quota }>("POST", `/api/settings/keys/${provider}/test`, { key });
        await api("PUT", `/api/settings/keys/${provider}`, { key });
        setQuota(t.quota); setKey("");
      }
      if (provider !== s.provider) await api("PUT", "/api/settings/provider", { provider });
      notify(key.trim() ? `Key checked and saved; ${SERVICES[provider].name} is in use` : `${SERVICES[provider].name} is in use`); await reload();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  return <Section title={<><Truck className="size-4" />Tracking service</>}
    description="Where tracking updates come from. Only tracking numbers (and the postcode you enter) are sent to it. Keys are stored encrypted.">
    <form className="flex flex-col gap-4" onSubmit={save}>
      <div className="segmented self-start" role="tablist">
        {(["pkge", "17track"] as Provider[]).map((p) => <button key={p} type="button" aria-pressed={provider === p} onClick={() => setProvider(p)}>
          {SERVICES[p].name}{s.provider === p ? " · in use" : ""}</button>)}
      </div>
      <p className="text-sm text-muted-foreground">{SERVICES[provider].how}</p>
      {k.set && <p className="text-sm">Key saved <span className="font-mono">{k.hint}</span>
        {s.provider === provider && quota ? quota.total !== null ? <> · {quota.used ?? 0} of {quota.total} used ({quota.remaining ?? "?"} left)</> : quota.carriers ? <> · connected ({quota.carriers} carriers enabled)</> : <> · connected</> : null}.</p>}
      <FormGrid>
        <Field label={k.set ? `Replace ${SERVICES[provider].name} key (empty keeps it)` : `${SERVICES[provider].name} API key`}><Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} maxLength={200} placeholder="Paste your API key" /></Field>
      </FormGrid>
      <ErrorText msg={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || (!key.trim() && (provider === s.provider || !k.set))}>{busy ? "Checking…" : key.trim() ? "Check and save" : `Use ${SERVICES[provider].name}`}</Button>
        {k.set && <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={async () => {
          try { await api("DELETE", `/api/settings/keys/${provider}`); notify("Key removed"); await reload(); } catch (err) { setError(errorText(err)); }
        }}>Remove key</Button>}
      </div>
      {provider !== s.provider && k.set && <p className="text-xs text-muted-foreground">Switching adds your packages on the way to {SERVICES[provider].name} at the next check (each counts towards its plan).</p>}
    </form>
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
  return <Section title="Your data" contentClassName="flex flex-col gap-4"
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
