/** Settings: flight data, calendar, notifications, public address, security (in the kit's Settings order) and your data. */
import { Bell, Download, KeyRound, LogOut, MonitorSmartphone, Plane, Send, ShieldCheck, Trash2, HardDrive } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiMenu, type ApiDef, type ApiStatus, type MyKeysInfo } from "@/components/kit/apis";
import { RecoveryCodes } from "@/components/kit/auth";
import { Field, FormGrid, Section, tableHead } from "@/components/kit/blocks";
import { ACTIVITY_PAGE, ActivitySection, SettingsPage, SignedInDevices } from "@/components/kit/settings";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { currentLang, t } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, download, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { flightsChanged } from "@/lib/flights";
import { notify } from "@/lib/toast";
import { CalendarSettings } from "@/components/calendar";
import { GoogleCalendarSettings } from "@/components/google-calendar";
import { EmailImportSettings } from "@/components/email-import";
import { MapSettings } from "@/components/map-settings";
import { OfflineSettings } from "@/components/offline-settings";
import { PeopleSettings } from "@/components/people";
import { PublicAddressSettings } from "@/components/public-address";
import { PocketIdSettings } from "@/components/sso";

interface SessionRow { current: boolean; createdAt: number; lastSeenAt: number; ip: string; userAgent: string }
interface EventRow { ts: number; event: string; ip: string; requestId: string }

const EVENT_TEXT: Record<string, string> = {
  setup: "Account created", login_ok: "Signed in", login_failed: "Wrong password", login_throttled: "Sign-in slowed down after wrong passwords", lockout: "Sign-in paused after wrong passwords",
  logout: "Signed out", logout_others: "Other devices signed out", password_change: "Password changed", recovery_used: "Password reset with a recovery code",
  recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made", reauth_ok: "Password confirmed", reauth_failed: "Password confirmation failed",
  settings_change: "Settings changed", export: "Data exported", delete: "Something deleted", delete_all: "All data deleted",
  flight_added: "Flight added", flight_edited: "Flight edited", flights_checked: "Flights checked", flight_file_read: "Booking file read", notification_sent: "Notification sent", notification_failed: "Notification failed",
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
  calendar_feed_created: "Calendar address made",
  calendar_feed_removed: "Calendar address turned off",
  google_connected: "Google connected",
  google_disconnected: "Google disconnected",
  google_failed: "Google sign-in refused",
  email_sender_added: "E-mail address added for import",
  email_sender_removed: "E-mail address removed from import",
  email_received: "Booking e-mail received",
  email_refused: "E-mail from an unknown sender refused",
  email_import: "Booking e-mail read",
};
const device = (ua: string) => /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
const browser = (ua: string) => /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";

export default function Settings() {
  const { isAdmin } = useAuth();
  const fs = useFlightSettings();
  return <SettingsPage
    app={<>{isAdmin && fs.s && <FlightData fs={{ ...fs, s: fs.s }} />}<OfflineSettings /><MapSettings /><EmailImportSettings /><GoogleCalendarSettings /><CalendarSettings /></>}
    notifications={fs.s && <FlightNotifications fs={{ ...fs, s: fs.s }} />}
    apis={isAdmin && <ApiSettings onChange={() => void fs.load()} />}
    people={<PeopleSettings />}
    pocketId={<PocketIdSettings />}
    publicAddress={isAdmin && <PublicAddressSettings />}
    security={<SecuritySettings />}
    activity={<ActivitySettings />}
    data={<YourData />} />;
}

interface FS { keySet: boolean; keyHint: string | null; autoCheck: boolean; ntfyServer: string; ntfyTopic: string; ntfyTokenSet: boolean; delayMinutes: number; notifyGate: boolean; notifyReminder: boolean; lang: "en" | "pt"; callsThisMonth: number }

/** How flights are checked (admins: the same for everyone) and your own ntfy notifications: one settings record,
 *  saved together, shown as Flight data (the app's own settings) and Notifications in the kit's Settings order. */
function useFlightSettings() {
  const [s, setS] = useState<FS | null>(null);
  const [f, setF] = useState({ key: "", autoCheck: true, ntfyServer: "", ntfyTopic: "", ntfyToken: "", delayMinutes: "15", notifyGate: true, notifyReminder: true });
  const [busy, setBusy] = useState(false);
  const load = () => api<FS>("GET", "/api/settings/flights").then((x) => { setS(x); setF({ key: "", autoCheck: x.autoCheck, ntfyServer: x.ntfyServer, ntfyTopic: x.ntfyTopic, ntfyToken: "", delayMinutes: String(x.delayMinutes), notifyGate: x.notifyGate, notifyReminder: x.notifyReminder }); });
  useEffect(() => { void load(); }, []);
  const save = async (extra: { key?: string | null; ntfyToken?: string | null } = {}) => {
    setBusy(true);
    try {
      await api("PUT", "/api/settings/flights", { autoCheck: f.autoCheck, ntfyServer: f.ntfyServer.trim(), ntfyTopic: f.ntfyTopic.trim(), delayMinutes: Number(f.delayMinutes) || 15,
        notifyGate: f.notifyGate, notifyReminder: f.notifyReminder, lang: currentLang() === "pt-PT" ? "pt" : "en",
        ...(f.key.trim() ? { key: f.key.trim() } : {}), ...(f.ntfyToken.trim() ? { ntfyToken: f.ntfyToken.trim() } : {}), ...extra });
      await load(); notify(t("Saved"));
    } catch (e) { notify(errorText(e), true); } finally { setBusy(false); }
  };
  const test = async () => { try { await api("POST", "/api/settings/ntfy/test"); notify(t("Test notification sent")); } catch (e) { notify(errorText(e), true); } };
  const randomTopic = () => setF({ ...f, ntfyTopic: `mytrips-${crypto.getRandomValues(new Uint32Array(2)).reduce((a, n) => a + n.toString(36), "")}` });
  return { s, f, setF, busy, load, save, test, randomTopic };
}
type FlightState = ReturnType<typeof useFlightSettings> & { s: FS };

function FlightData({ fs: { s, f, setF, busy, save } }: { fs: FlightState }) {
  return <Section title={<><Plane className="size-4" />Flight data</>} contentClassName="flex flex-col gap-4"
    description={s.keySet ? "Flights are looked up and checked at AeroDataBox, through RapidAPI." : "Flights are looked up and checked at AeroDataBox, through RapidAPI. Add its key in Connections → APIs."}>
    <FormGrid className="lg:grid-cols-2">
      <Field label="Checks this month" hint="Each look-up or check counts for your plan."><div className="flex h-9 items-center text-lg font-medium tabular-nums">{s.callsThisMonth}</div></Field>
    </FormGrid>
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.autoCheck} onCheckedChange={(v) => setF({ ...f, autoCheck: v === true })} />{t("Check flights automatically: daily, every 3 hours in the last 2 days, every 20 minutes from 6 hours before departure until landing")}</label>
    <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void save()}>Save</Button></div>
  </Section>;
}

function FlightNotifications({ fs: { s, f, setF, busy, save, test, randomTopic } }: { fs: FlightState }) {
  return <Section title={<><Bell className="size-4" />Notifications</>} contentClassName="flex flex-col gap-4"
    description="Delays, cancellations, gate changes and a reminder the day before, sent with ntfy. Install the ntfy app on your phone and subscribe to the same topic. Anyone who knows the topic on ntfy.sh can read it: use a long random one, or your own ntfy server.">
    <FormGrid className="lg:grid-cols-2">
      <Field label="ntfy server" hint="https://ntfy.sh, or your own (e.g. the ntfy app on Umbrel)"><Input value={f.ntfyServer} onChange={(e) => setF({ ...f, ntfyServer: e.target.value })} spellCheck={false} /></Field>
      <Field label="Topic" hint={<button type="button" className="underline underline-offset-2" onClick={randomTopic}>{t("Make a random topic")}</button>}>
        <Input value={f.ntfyTopic} onChange={(e) => setF({ ...f, ntfyTopic: e.target.value })} spellCheck={false} maxLength={64} placeholder="mytrips-…" translate="no" /></Field>
      <Field label={s.ntfyTokenSet ? `${t("Access token (optional)")} (${t("saved")})` : t("Access token (optional)")} hint="Only for protected topics on your own server (tk_…).">
        <Input type="password" value={f.ntfyToken} onChange={(e) => setF({ ...f, ntfyToken: e.target.value })} placeholder={s.ntfyTokenSet ? t("Leave empty to keep it") : "tk_…"} autoComplete="off" /></Field>
      <Field label="Tell me about delays from (minutes)" hint="Between 5 and 240"><Input inputMode="numeric" value={f.delayMinutes} onChange={(e) => setF({ ...f, delayMinutes: e.target.value })} maxLength={3} /></Field>
    </FormGrid>
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.notifyGate} onCheckedChange={(v) => setF({ ...f, notifyGate: v === true })} />{t("Gate and terminal changes")}</label>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.notifyReminder} onCheckedChange={(v) => setF({ ...f, notifyReminder: v === true })} />{t("A reminder the day before")}</label>
    </div>
    <p className="text-xs text-muted-foreground">{t("Notifications are written in the language this app shows now.")}</p>
    <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void save()}>Save</Button>
      <Button variant="outline" disabled={!s.ntfyTopic} onClick={() => void test()}><Send />{t("Send a test")}</Button>
      {s.ntfyTokenSet && <Button variant="ghost" disabled={busy} onClick={() => void save({ ntfyToken: null })}>Remove token</Button>}</div>
  </Section>;
}

const CATALOG: ApiDef[] = [
  { id: "aerodatabox", name: "AeroDataBox (RapidAPI)", group: "Flight data", required: true, placeholder: "X-RapidAPI-Key", link: "https://rapidapi.com/aedbx-aedbx/api/aerodatabox",
    what: "Looks up flights and checks them for delays, cancellations and gate changes.",
    how: "Subscribe to AeroDataBox's free Basic plan on rapidapi.com, then copy your X-RapidAPI-Key." },
];

/** The kit's APIs menu with MyTrips' one API. */
function ApiSettings({ onChange }: { onChange: () => void }) {
  const [apis, setApis] = useState<Record<string, ApiStatus> | null>(null), [myKeys, setMyKeys] = useState<MyKeysInfo | null>(null);
  useEffect(() => { api<{ apis: Record<string, ApiStatus>; myKeys: MyKeysInfo }>("GET", "/api/settings/apis").then((r) => { setMyKeys(r.myKeys); setApis(r.apis); if (r.myKeys.managed) onChange(); }, () => {}); }, []);
  if (!apis) return null;
  const call = async (method: "PUT" | "DELETE", id: string, body?: unknown) => {
    try { const r = await api<{ apis: typeof apis }>(method, `/api/settings/apis/${encodeURIComponent(id)}`, body); setApis(r.apis); onChange(); notify(t(method === "PUT" ? "Key saved" : "Key removed")); }
    catch (e) { throw new Error(errorText(e)); }
  };
  return <ApiMenu catalog={CATALOG} status={apis} myKeys={myKeys} checks={["aerodatabox"]} onCheck={async (id) => { try { await api("POST", `/api/settings/apis/${encodeURIComponent(id)}/check`, {}); } catch (e) { throw new Error(errorText(e)); } }} onSave={(id, key) => call("PUT", id, { key })} onRemove={(id) => call("DELETE", id)}
    description="The outside services MyTrips can use. Keys are stored encrypted on your Umbrel and never shown again." />;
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
    description="Export gives you all flights and their changes as one JSON file. They are stored in a SQLite database in the app’s data folder on your Umbrel, included in Umbrel backups.">
    <div><Button onClick={() => void download("/api/export/all", "mytrips-export.json").catch((e) => notify(errorText(e), true))}><Download />Everything as JSON</Button></div>
    <form className="flex flex-wrap items-end gap-2 border-t pt-4" onSubmit={async (e) => {
      e.preventDefault();
      try { await api("POST", "/api/data/delete-all", { confirm }); setConfirm(""); notify("All flights were deleted"); flightsChanged(); } catch (err) { notify(errorText(err), true); }
    }}>
      <Field label="Type DELETE to confirm" hint="This removes all flights. It can't be undone." className="w-full sm:w-96"><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></Field>
      <Button type="submit" variant="destructive" disabled={confirm !== "DELETE"}><Trash2 />Delete all data</Button>
    </form>
  </Section>;
}
