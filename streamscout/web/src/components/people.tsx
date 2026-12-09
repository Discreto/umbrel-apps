/**
 * Settings → People, for admins: account requests to approve or turn down, everyone on the app with their
 * role, and per person: make admin or user, turn off or on, set a new password, remove. Also whether people
 * can ask for an account on the sign-in page. The server enforces all of it (server/security/auth.js, /api/admin).
 * Ported from MyFinances' People screen (app/web/src/components/people.tsx) to StreamScout's api helper: changes
 * that need the password again go through withReauth (A06-4). Each person's lists and preferences are their own.
 */
import { Ban, Check, CircleCheck, Fingerprint, KeyRound, MoreHorizontal, ShieldCheck, ShieldOff, Trash2, UserPlus, Users, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Field, FormGrid, FormPanel, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { locale, t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

const errorText = (e: unknown) => (e as Error).message;
const cancelled = (e: unknown) => e instanceof ApiError && e.code === "cancelled";
const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });

interface Person { id: number; username: string; role: "admin" | "user"; status: "pending" | "active" | "disabled"; locked: boolean; createdAt: number; lastSeenAt: number | null; sso?: boolean }

const pill = "shrink-0 rounded-full px-2 py-0.5 text-xs whitespace-nowrap";

export function PeopleSettings({ description }: { description?: string }) {
  const { isAdmin, withReauth } = useAuth();
  const [data, setData] = useState<{ users: Person[]; signupOpen: boolean; me: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const [pwFor, setPwFor] = useState<Person | null>(null);
  const [removeFor, setRemoveFor] = useState<Person | null>(null);
  const load = () => { api<{ users: Person[]; signupOpen: boolean; me: number }>("api/admin/users").then(setData, (e) => notify(errorText(e), true)); };
  useEffect(() => { if (isAdmin) load(); }, [isAdmin]);
  if (!isAdmin || !data) return null;

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try { await withReauth(fn); notify(t(done)); load(); } catch (e) { if (!cancelled(e)) notify(errorText(e), true); }
  };
  const change = (p: Person, body: { role?: Person["role"]; status?: "active" | "disabled" }, done: string) =>
    act(() => api(`api/admin/users/${p.id}`, { method: "PATCH", body }), done);
  const remove = (p: Person) => act(() => api(`api/admin/users/${p.id}`, { method: "DELETE" }), p.status === "pending" ? "Request turned down" : "Removed");
  const pending = data.users.filter((u) => u.status === "pending");
  const others = data.users.filter((u) => u.status !== "pending");

  return <Section title={<><Users className="size-4" />People</>} contentClassName="flex flex-col gap-4"
    description={description ?? t("Everyone has their own data and sees only that. Admins approve account requests and manage people.")}
    action={<Button variant="outline" size="sm" onClick={() => setAdding(true)}><UserPlus />Add person</Button>}>
    {pending.length > 0 && <div className="flex flex-col gap-2">
      <div className="text-sm font-medium">{t("Waiting for approval")}</div>
      <div className="flex flex-col divide-y rounded-lg border border-amber-500/30 bg-amber-500/[0.06]">{pending.map((p) => <div key={p.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <div className="min-w-0 flex-1"><div className="flex min-w-0 items-center gap-2"><span className="truncate font-medium" translate="no">{p.username}</span>
          {p.sso && <span className={`${pill} bg-muted`}>{t("Pocket ID")}</span>}</div>
          <div className="text-xs text-muted-foreground">{t("Asked on {x}", { x: fmtDate(p.createdAt) })}</div></div>
        <Button size="sm" onClick={() => void change(p, { status: "active" }, "Approved")}><Check />Approve</Button>
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => void remove(p)}><X />Turn down</Button>
      </div>)}</div>
    </div>}

    <div className="flex flex-col divide-y rounded-lg border">{others.map((p) => {
      const me = p.id === data.me;
      return <div key={p.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2"><span className="truncate font-medium" translate="no">{p.username}</span>
            {p.role === "admin" && <span className={`${pill} bg-muted`}>{t("admin")}</span>}
            {me && <span className={`${pill} bg-positive/10 text-positive`}>{t("you")}</span>}
            {p.status === "disabled" && <span className={`${pill} bg-destructive/10 text-destructive`}>{t("turned off")}</span>}
            {p.locked && <span className={`${pill} bg-amber-500/10 text-amber-700 dark:text-amber-400`}>{t("locked")}</span>}
            {p.sso && <span className={`${pill} bg-muted`} title={t("Signs in with Pocket ID")}>{t("Pocket ID")}</span>}
          </div>
          <div className="truncate text-xs text-muted-foreground">{p.lastSeenAt ? t("Last seen {x}", { x: fmtDate(p.lastSeenAt) }) : t("Since {x}", { x: fmtDate(p.createdAt) })}</div>
        </div>
        {!me && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={t("Actions")} title={t("Actions")}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {p.role === "user"
              ? <DropdownMenuItem onSelect={() => void change(p, { role: "admin" }, "Now an admin")}><ShieldCheck />{t("Make admin")}</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => void change(p, { role: "user" }, "Now a regular user")}><ShieldOff />{t("Make regular user")}</DropdownMenuItem>}
            {p.status === "active"
              ? <DropdownMenuItem onSelect={() => void change(p, { status: "disabled" }, "Turned off")}><Ban />{t("Turn off")}</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => void change(p, { status: "active" }, "Turned on")}><CircleCheck />{t("Turn on")}</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => setPwFor(p)}><KeyRound />{t("Set a new password")}</DropdownMenuItem>
            {p.sso && <DropdownMenuItem onSelect={() => void act(() => api(`api/admin/users/${p.id}/sso`, { method: "DELETE" }), "Pocket ID unlinked")}><Fingerprint />{t("Unlink Pocket ID")}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setRemoveFor(p)}><Trash2 />{t("Remove")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>;
    })}</div>

    <label className="flex items-start gap-2 text-sm">
      <Checkbox className="mt-0.5" checked={data.signupOpen} onCheckedChange={(v) => void act(() => api("api/admin/signup", { method: "PUT", body: { open: v === true } }), v === true ? "Account requests are on" : "Account requests are off")} />
      <span>{t("People can ask for an account on the sign-in page")}<span className="block text-xs text-muted-foreground">{t("Requests wait here until an admin approves them.")}</span></span>
    </label>

    {adding && <AddPerson onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
    {pwFor && <NewPassword person={pwFor} onClose={() => setPwFor(null)} />}
    {removeFor && <FormPanel title={t("Remove {x}?", { x: removeFor.username })} description="Their watched list, watch list and preferences in this app are deleted too. This can't be undone." onClose={() => setRemoveFor(null)}
      footer={<><Button variant="ghost" onClick={() => setRemoveFor(null)}>Cancel</Button><Button variant="destructive" onClick={() => { const p = removeFor; setRemoveFor(null); void remove(p); }}><Trash2 />Remove</Button></>}>
      <span className="sr-only">{removeFor.username}</span>
    </FormPanel>}
  </Section>;
}

function AddPerson({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const { withReauth } = useAuth();
  const [f, setF] = useState({ username: "", password: "", admin: false });
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault(); setBusy(true);
    try { await withReauth(() => api("api/admin/users", { method: "POST", body: { username: f.username, password: f.password, role: f.admin ? "admin" : "user" } })); notify(t("Person added")); onAdded(); }
    catch (err) { if (!cancelled(err)) notify(errorText(err), true); } finally { setBusy(false); }
  };
  return <FormPanel title="Add a person" description="Give them the username and password. At their first sign-in they get their own recovery codes." onClose={onClose}
    footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={busy || f.username.trim().length < 3 || f.password.length < 12} onClick={() => void submit()}><UserPlus />Add person</Button></>}>
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
      <FormGrid className="lg:grid-cols-2">
        <Field label="Username"><Input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="off" minLength={3} maxLength={32} autoFocus /></Field>
        <Field label="Password"><Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" maxLength={128} /></Field>
      </FormGrid>
      <p className="text-xs text-muted-foreground">{t("At least 12 characters. They can change it later in Settings.")}</p>
      <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.admin} onCheckedChange={(v) => setF({ ...f, admin: v === true })} />{t("Admin (approves requests and manages people)")}</label>
      <button type="submit" hidden />
    </form>
  </FormPanel>;
}

function NewPassword({ person, onClose }: { person: Person; onClose: () => void }) {
  const { withReauth } = useAuth();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault(); setBusy(true);
    try { await withReauth(() => api(`api/admin/users/${person.id}/password`, { method: "POST", body: { newPassword: pw } })); notify(t("New password set. They're signed out everywhere.")); onClose(); }
    catch (err) { if (!cancelled(err)) notify(errorText(err), true); } finally { setBusy(false); }
  };
  return <FormPanel title={t("New password for {x}", { x: person.username })} description="For someone who lost their password and recovery codes. It also unlocks the account." onClose={onClose}
    footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={busy || pw.length < 12} onClick={() => void submit()}><KeyRound />Set password</Button></>}>
    <form onSubmit={(e) => void submit(e)}>
      <Field label="New password"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" maxLength={128} autoFocus /></Field>
      <button type="submit" hidden />
    </form>
  </FormPanel>;
}
