/** Settings: people, public address (admin), security (same layout as MyFinances) and your data. */
import { Download, KeyRound, LogOut, MonitorSmartphone, ShieldCheck, Trash2, UserMinus, UserPlus, Users } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { RecoveryCodes } from "@/components/kit/auth";
import { ConfirmButton, Field, FormGrid, PageHeader, Section, tableHead } from "@/components/kit/blocks";
import { plural, t } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, download, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { notify } from "@/lib/toast";
import { PublicAddressSettings } from "@/components/public-address";

interface SessionRow { current: boolean; createdAt: number; lastSeenAt: number; ip: string; userAgent: string }
interface EventRow { ts: number; event: string; ip: string; requestId: string }

const EVENT_TEXT: Record<string, string> = {
  setup: "Account created", login_ok: "Signed in", login_failed: "Wrong password", login_throttled: "Sign-in slowed down after wrong passwords", lockout: "Sign-in paused after wrong passwords",
  logout: "Signed out", logout_others: "Other devices signed out", password_change: "Password changed", recovery_used: "Password reset with a recovery code",
  recovery_failed: "Invalid recovery code", recovery_codes_regenerated: "New recovery codes made", reauth_ok: "Password confirmed", reauth_failed: "Password confirmation failed",
  settings_change: "Settings changed", export: "Data exported", delete: "Something deleted", delete_all: "All data deleted",
  photo_added: "Photo added", photo_rejected: "Photo refused (not an image)", photos_shared: "Photos shared with someone", link_created: "Share link made",
  link_revoked: "Share link stopped", link_opened: "Share link opened", link_unlock_failed: "Wrong share link password", user_created: "Person added",
  user_deleted: "Person removed", permission_denied: "Access to someone else's photo refused",
  csrf_refused: "Request from another site refused", auth_refused: "Request without sign-in refused",
};
const device = (ua: string) => /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Browser";
const browser = (ua: string) => /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";

export default function Settings() {
  const [people, setPeople] = useState<{ isAdmin: boolean; users: UserRow[] } | null>(null);
  const load = () => { api<{ isAdmin: boolean; users: UserRow[] }>("GET", "/api/users").then(setPeople, () => {}); };
  useEffect(load, []);
  return <>
    <PageHeader title="Settings" />
    <div className="flex flex-col gap-4">
      {people && <People users={people.users} isAdmin={people.isAdmin} reload={load} />}
      {people?.isAdmin && <PublicAddressSettings />}
      <SecuritySettings isAdmin={!!people?.isAdmin} />
      <YourData />
    </div>
  </>;
}

interface UserRow { id: string; name: string; admin: boolean; me: boolean; createdAt: number; photos: number }

/** Who uses this app. The admin (who set it up) adds and removes people; everyone else sees the list. */
function People({ users, isAdmin, reload }: { users: UserRow[]; isAdmin: boolean; reload: () => void }) {
  const [f, setF] = useState({ username: "", password: "" });
  const [codes, setCodes] = useState<{ name: string; codes: string[] } | null>(null);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    try { const r = await api<{ recoveryCodes: string[] }>("POST", "/api/users", f); setCodes({ name: f.username, codes: r.recoveryCodes }); setF({ username: "", password: "" }); reload(); }
    catch (err) { notify(errorText(err), true); }
  };
  return <Section title={<><Users className="size-4" />People</>} contentClassName="flex flex-col gap-4"
    description={isAdmin ? "Everyone has their own photos. They see someone else's only when it's shared with them." : "The people on this app. The person who set it up adds and removes them."}>
    <div className="flex flex-col divide-y rounded-lg border">{users.map((u) => <div key={u.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
      <div className="min-w-0 flex-1"><span className="font-medium" translate="no">{u.name}</span>
        {u.admin && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs">admin</span>}{u.me && <span className="ml-2 rounded-full bg-positive/10 px-2 py-0.5 text-xs text-positive">you</span>}
        <div className="text-xs text-muted-foreground">{plural(u.photos, "{n} photo", "{n} photos")} · {t("since {x}", { x: fmtDate(u.createdAt) })}</div></div>
      {isAdmin && !u.me && <ConfirmButton confirmText="Remove this person and all their photos?" onConfirm={async () => {
        try { await api("DELETE", `/api/users/${encodeURIComponent(u.id)}`); notify("Removed"); reload(); } catch (err) { notify(errorText(err), true); }
      }}><UserMinus />Remove</ConfirmButton>}
    </div>)}</div>
    {isAdmin && (codes ? <div className="flex max-w-md flex-col gap-2"><p className="text-sm">{t("Give {x} these recovery codes with the password. They are shown only once.", { x: codes.name })}</p>
      <RecoveryCodes codes={codes.codes} doneLabel="Done" onDone={() => setCodes(null)} /></div>
      : <form className="flex flex-col gap-3 border-t pt-4" onSubmit={(e) => void add(e)}>
        <div className="text-sm font-medium">Add a person</div>
        <FormGrid className="lg:grid-cols-2">
          <Field label="Username"><Input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="off" minLength={3} maxLength={64} /></Field>
          <Field label="Password"><Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" maxLength={128} /></Field>
        </FormGrid>
        <p className="text-xs text-muted-foreground">At least 12 characters. They can change it later in Settings.</p>
        <div><Button type="submit" variant="secondary" disabled={f.username.length < 3 || f.password.length < 12}><UserPlus />Add person</Button></div>
      </form>)}
  </Section>;
}

function SecuritySettings({ isAdmin }: { isAdmin: boolean }) {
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
  useEffect(() => { if (isAdmin) api<{ events: EventRow[] }>("GET", `/api/security/events?limit=25&offset=${offset}`).then((r) => setEvents(r.events), () => {}); }, [offset, isAdmin]);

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

    {isAdmin && <div className="flex flex-col gap-3 border-t pt-5">
      <div className="text-sm font-medium">Activity</div>
      <div className="activity-log max-h-80 overflow-auto rounded-lg border [&_[data-slot=table-container]]:overflow-visible"><Table>
        <TableHeader className={`sticky top-0 ${tableHead} [&_th]:bg-container-inset`}><TableRow><TableHead>When</TableHead><TableHead>What</TableHead><TableHead>From</TableHead></TableRow></TableHeader>
        <TableBody>{events.length ? events.map((e) => <TableRow key={e.requestId + e.ts + e.event}>
          <TableCell className="text-muted-foreground">{fmtDate(e.ts)}</TableCell>
          <TableCell className={/failed|lockout|refused|throttled|denied|injection/.test(e.event) ? "text-negative" : ""}>{EVENT_TEXT[e.event] || e.event}</TableCell>
          <TableCell className="text-muted-foreground">{e.ip}</TableCell></TableRow>)
          : <TableRow><TableCell colSpan={3} className="h-14 text-center text-muted-foreground">Nothing yet.</TableCell></TableRow>}</TableBody>
      </Table></div>
      {(offset > 0 || events.length === 25) && <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 25))}>Newer</Button>
        <Button size="sm" variant="outline" disabled={events.length < 25} onClick={() => setOffset(offset + 25)}>Older</Button></div>}
    </div>}
  </Section>;
}

function YourData() {
  const [confirm, setConfirm] = useState("");
  return <Section title="Your data" contentClassName="flex flex-col gap-4"
    description="Export gives you the details of your photos, videos, folders and links as one JSON file. The photos themselves are in the app’s data folder on your Umbrel, included in Umbrel backups.">
    <div><Button onClick={() => void download("/api/export/all", "mypictures-export.json").catch((e) => notify(errorText(e), true))}><Download />Everything as JSON</Button></div>
    <form className="flex flex-wrap items-end gap-2 border-t pt-4" onSubmit={async (e) => {
      e.preventDefault();
      try { await api("POST", "/api/data/delete-all", { confirm }); setConfirm(""); notify("All your photos were deleted"); } catch (err) { notify(errorText(err), true); }
    }}>
      <Field label="Type DELETE to confirm" hint="This removes all your photos, videos, folders and links. It can't be undone." className="w-full sm:w-96"><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></Field>
      <Button type="submit" variant="destructive" disabled={confirm !== "DELETE"}><Trash2 />Delete all my photos</Button>
    </form>
  </Section>;
}
