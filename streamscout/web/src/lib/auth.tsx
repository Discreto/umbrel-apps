/**
 * The app's own login (CLAUDE.md U-06, A07): first-run account, sign-in, asking for an account (an admin
 * approves it), recovery with a code, the owner reset (a folder in the data folder, A07-7), and a password
 * prompt before critical actions (A06-4). Screens come from the shared kit (components/kit/auth).
 * With Pocket ID set up (server/security/sso.js): "Sign in with Pocket ID", linking a Pocket ID sign-in to an
 * existing account, and confirming with Pocket ID (the same screens as the Express apps' lib/auth.tsx).
 */
import { ArrowLeft, Copy, Fingerprint, FolderPlus, KeyRound, Link2, Loader2, LockKeyhole, RefreshCw, Send, ShieldCheck, UserPlus } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AuthShell, PasswordField, ReauthDialog, RecoveryCodes, TextField } from "@/components/kit/auth";
import { ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { api, ApiError, TEST_PAGE } from "./api";

export interface SignedInUser { id: number; username: string; role: "admin" | "user"; hasPassword?: boolean; ssoLinked?: boolean }
type Status = { setupDone: boolean; signedIn: boolean; user?: SignedInUser | null; signupOpen?: boolean; ownerReset?: boolean; sso?: boolean };
const AuthCtx = createContext<{ signOut: () => Promise<void>; withReauth: <T>(fn: () => Promise<T>) => Promise<T>; user: SignedInUser | null; isAdmin: boolean; sso: boolean; refresh: () => Promise<void> }>({
  signOut: async () => {}, withReauth: (fn) => fn(), user: null, isAdmin: TEST_PAGE, sso: false, refresh: async () => {} });
export const useAuth = () => useContext(AuthCtx);

/** Starts a Pocket ID sign-in: the server answers the address to open (server/security/sso.js). */
export async function beginSso(purpose: "login" | "link" | "reauth", returnTo = location.pathname + location.search + location.hash): Promise<void> {
  const r = await api<{ url: string }>("api/auth/oidc/begin", { method: "POST", body: { purpose, returnTo } });
  location.assign(r.url);
}

/** What came back from Pocket ID (?sso=… in the address), shown once. */
const SSO_NOTICE: Record<string, { text: string; good?: boolean }> = {
  cancelled: { text: "Pocket ID sign-in was cancelled." },
  failed: { text: "Pocket ID sign-in didn't work. Try again, or sign in with your password." },
  expired: { text: "That sign-in took too long or was opened in another browser. Try again." },
  pending: { text: "Your account request is waiting for an admin to approve it. Try again later." },
  disabled: { text: "This account is turned off. Ask an admin to turn it back on." },
  off: { text: "Sign-in with Pocket ID isn't set up in this app." },
  taken: { text: "This Pocket ID account is already linked to another account here." },
  linked: { text: "Pocket ID linked. Next time you can sign in with Pocket ID.", good: true },
  confirmed: { text: "Confirmed. You can carry on.", good: true },
};
function takeSsoNotice(): string {
  const u = new URL(location.href);
  const v = u.searchParams.get("sso") ?? "";
  if (!v) return "";
  u.searchParams.delete("sso");
  history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  return v;
}

function SsoButton({ onError }: { onError: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  return <Button type="button" variant="outline" disabled={busy} onClick={async () => {
    setBusy(true); onError("");
    try { await beginSso("login", "/"); } catch (e) { onError((e as Error).message); setBusy(false); }
  }}>{busy ? <Loader2 className="animate-spin" /> : <Fingerprint />}Sign in with Pocket ID</Button>;
}

/** Back from Pocket ID with a person this app doesn't know: link it to an account (password) or ask for one. */
function SsoUnknown({ signupOpen, onDone, onBack }: { signupOpen: boolean; onDone: () => void; onBack: () => void }) {
  const [who, setWho] = useState<{ pending: boolean; displayName?: string } | null>(null);
  const [mode, setMode] = useState<"choose" | "link" | "sent">("choose");
  const [username, setUsername] = useState(""), [pw, setPw] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { api<{ pending: boolean; displayName?: string }>("api/auth/oidc/pending").then(setWho, () => setWho({ pending: false })); }, []);
  const backButton = <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft />Back to sign in</Button>;
  if (!who) return null;
  if (!who.pending) return <AuthShell title="Sign in again" subtitle="That Pocket ID sign-in has expired. Sign in with Pocket ID again.">{backButton}</AuthShell>;
  if (mode === "sent") return <AuthShell title="Request sent" subtitle="An admin of this app needs to approve your account. Once they have, sign in with Pocket ID.">{backButton}</AuthShell>;
  if (mode === "link") return <AuthShell title="Link Pocket ID to your account" subtitle={t("Sign in with your {app} password once. After that, Pocket ID is enough.", { app: "StreamScout" })}>
    <form className="sso-link flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr(""); setBusy(true);
      try {
        await api("api/auth/login", { method: "POST", body: { username, password: pw } });
        await api("api/auth/oidc/claim", { method: "POST", body: {} });
        notify("Pocket ID linked. Next time you can sign in with Pocket ID.");
        onDone();
      } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <PasswordField label="Password" name="password" value={pw} onChange={setPw} autoComplete="current-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Link2 />}Sign in and link</Button>
      {backButton}
    </form>
  </AuthShell>;
  return <AuthShell title="Pocket ID isn't linked yet" subtitle={t("{name}, your Pocket ID isn't linked to an account on {app}.", { name: who.displayName ?? "", app: "StreamScout" })}>
    <div className="sso-unknown flex flex-col gap-3">
      <Button type="button" onClick={() => setMode("link")}><Link2 />I already have an account here</Button>
      {signupOpen && <Button type="button" variant="outline" disabled={busy} onClick={async () => {
        setErr(""); setBusy(true);
        try { await api("api/auth/oidc/request", { method: "POST", body: {} }); setMode("sent"); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}><UserPlus />Request an account</Button>}
      <ErrorText msg={err} />
      {backButton}
    </div>
  </AuthShell>;
}

/** For someone who signs in only with Pocket ID: confirming it's them means a fresh passkey at Pocket ID. */
function SsoReauthDialog({ onClose }: { onClose: (ok: boolean) => void }) {
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return <Dialog open onOpenChange={(o) => !o && onClose(false)}>
    <DialogContent className="reauth-dialog sm:max-w-sm">
      <DialogHeader><DialogTitle>{t("Confirm it's you")}</DialogTitle>
        <DialogDescription>{t("Use your passkey at Pocket ID. You come back to this page; then do it again within 5 minutes.")}</DialogDescription></DialogHeader>
      <ErrorText msg={err} />
      <DialogFooter className="flex-row justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => onClose(false)}>{t("Cancel")}</Button>
        <Button type="button" disabled={busy} onClick={async () => { setBusy(true); setErr(""); try { await beginSso("reauth"); } catch (e) { setErr((e as Error).message); setBusy(false); } }}>
          {busy ? <Loader2 className="animate-spin" /> : <Fingerprint />}{t("Confirm with Pocket ID")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function Setup({ onDone }: { onDone: (codes: string[]) => void }) {
  const [username, setUsername] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return <AuthShell title="Create your account" subtitle="This account protects StreamScout, even when someone reaches the app without your Umbrel login. You'll be this app's admin: you approve the accounts other people ask for.">
    <form className="setup flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { const r = await api<{ recoveryCodes: string[] }>("api/auth/setup", { method: "POST", body: { username, password: pw } }); onDone(r.recoveryCodes); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">At least 12 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.</p>
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Create account</Button>
    </form>
  </AuthShell>;
}

/** Ask for an account: it waits until an admin approves it. */
function Signup({ onBack }: { onBack: () => void }) {
  const [username, setUsername] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [sent, setSent] = useState(false);
  if (sent) return <AuthShell title="Request sent" subtitle="An admin of this app needs to approve your account. Once they have, sign in with the username and password you chose.">
    <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft />Back to sign in</Button>
  </AuthShell>;
  return <AuthShell title="Request an account" subtitle="Ask for your own account on StreamScout, with your own services, tastes and lists.">
    <form className="signup flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { await api("api/auth/signup", { method: "POST", body: { username, password: pw } }); setSent(true); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">At least 12 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.</p>
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Send request</Button>
      <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft />Back to sign in</Button>
    </form>
  </AuthShell>;
}

/** Lost the password and the recovery codes: whoever can make a folder in the app's data folder (Umbrel's
 *  Files app) owns the server, and may set a new password for an account. */
function OwnerReset({ onDone, onBack }: { onDone: (codes: string[]) => void; onBack: () => void }) {
  const [username, setUsername] = useState("");
  const [start, setStart] = useState<{ folder: string; ticket: string; expiresInMinutes: number } | null>(null);
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!start) return <AuthShell title="Reset as the server's owner" subtitle="Lost your password and your recovery codes? You can still get in, by showing you control the Umbrel this app runs on.">
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("{app} gives you a folder name. You create that folder in {app}'s data folder with Umbrel's Files app, then choose a new password here. Your data stays as it is.", { app: "StreamScout" })}</p>
      <TextField label="Username of the account" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <p className="-mt-2 text-xs text-muted-foreground">Not the Umbrel's owner? Ask an admin of this app to set a new password for you.</p>
      <ErrorText msg={err} />
      <Button type="button" disabled={busy || username.trim().length < 3} onClick={async () => {
        setErr(""); setBusy(true);
        try { setStart(await api("api/auth/owner-reset/start", { method: "POST", body: { username } })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>{busy ? <Loader2 className="animate-spin" /> : <FolderPlus />}Get the folder name</Button>
      <Button type="button" variant="ghost" onClick={onBack}>Back to sign in</Button>
    </div>
  </AuthShell>;
  return <AuthShell title="Create this folder" subtitle={t("Do this within {n} minutes, and keep this page open.", { n: start.expiresInMinutes })}>
    <form className="flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { const r = await api<{ recoveryCodes: string[] }>("api/auth/owner-reset/finish", { method: "POST", body: { ticket: start.ticket, newPassword: pw } }); onDone(r.recoveryCodes); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2">
        <code className="font-mono text-base" translate="no">{start.folder}</code>
        <Button type="button" size="sm" variant="ghost" onClick={() => { void navigator.clipboard?.writeText(start.folder); notify("Copied"); }}><Copy />Copy</Button>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>{t("On your Umbrel, open Files.")}</li>
        <li>{t("Go to Apps → {folder} → data.", { folder: "umbrel-apps-streamscout" })}</li>
        <li>{t("Make a new folder with exactly the name above.")}</li>
        <li>{t("Come back here and choose the new password.")}</li>
      </ol>
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy || !pw}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}I made the folder: set new password</Button>
      <Button type="button" variant="ghost" onClick={onBack}>Back to sign in</Button>
    </form>
  </AuthShell>;
}

function Login({ onDone, onCodes, signupOpen, ownerReset, sso, notice }: { onDone: () => void; onCodes: (codes: string[]) => void; signupOpen: boolean; ownerReset: boolean; sso: boolean; notice: string }) {
  const [mode, setMode] = useState<"login" | "recover" | "owner" | "signup" | "sso">(notice === "unknown" && sso ? "sso" : "login");
  const [username, setUsername] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState(""), [code, setCode] = useState("");
  const [err, setErr] = useState(SSO_NOTICE[notice] && !SSO_NOTICE[notice].good ? t(SSO_NOTICE[notice].text) : ""), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr("");
    if (mode === "recover" && pw !== pw2) return setErr("The two passwords don't match.");
    setBusy(true);
    try {
      if (mode === "login") {
        const r = await api<{ recoveryCodes?: string[] }>("api/auth/login", { method: "POST", body: { username, password: pw } });
        // the first sign-in of someone an admin added or approved: their own recovery codes
        if (r.recoveryCodes?.length) { onCodes(r.recoveryCodes); return; }
      } else {
        const r = await api<{ codesLeft: number }>("api/auth/recover", { method: "POST", body: { username, code, newPassword: pw } });
        if (r.codesLeft <= 3) notify(`You have ${r.codesLeft} recovery codes left. Make new ones in Settings.`);
      }
      onDone();
    } catch (e) { setErr((e as Error).message); setPw(""); } finally { setBusy(false); }
  };
  if (mode === "owner") return <OwnerReset onDone={onCodes} onBack={() => { setMode("login"); setErr(""); }} />;
  if (mode === "signup") return <Signup onBack={() => { setMode("login"); setErr(""); }} />;
  if (mode === "sso") return <SsoUnknown signupOpen={signupOpen} onDone={onDone} onBack={() => { setMode("login"); setErr(""); }} />;
  if (mode === "recover") return <AuthShell title="Reset your password" subtitle="Use one of the recovery codes you saved when you created your account. This also unlocks the account and signs out every device.">
    <form className="recover flex flex-col gap-4" onSubmit={submit}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <TextField label="Recovery code" name="code" value={code} onChange={setCode} autoComplete="one-time-code" className="font-mono" maxLength={100} />
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Set new password</Button>
      {ownerReset && <Button type="button" variant="ghost" onClick={() => { setMode("owner"); setErr(""); setPw(""); setPw2(""); }}>Lost your recovery codes too?</Button>}
      <Button type="button" variant="ghost" onClick={() => { setMode("login"); setErr(""); }}>Back to sign in</Button>
    </form>
  </AuthShell>;
  return <AuthShell title="Welcome back" subtitle="Sign in to open StreamScout.">
    <form className="login flex flex-col gap-4" onSubmit={submit}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />
      <PasswordField label="Password" name="password" value={pw} onChange={setPw} autoComplete="current-password" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}Sign in</Button>
      {sso && <SsoButton onError={setErr} />}
      <Button type="button" variant="ghost" onClick={() => { setMode("recover"); setErr(""); setPw(""); }}>Forgot your password?</Button>
      {signupOpen && <div className="flex flex-col gap-2 border-t pt-4">
        <p className="text-center text-sm text-muted-foreground">New here?</p>
        <Button type="button" variant="outline" onClick={() => { setMode("signup"); setErr(""); setPw(""); }}><UserPlus />Request an account</Button>
      </div>}
    </form>
  </AuthShell>;
}

/** Wraps the app: setup or sign-in until there's a session; withReauth() retries a critical action
 *  once after asking for the password. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [reauth, setReauth] = useState<((ok: boolean) => void) | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const [notice] = useState(takeSsoNotice);
  const check = useCallback(async () => {
    try { setStatus(await api<Status>("api/auth/status")); setFailed(""); }
    catch (e) { setFailed((e as Error).message); }
  }, []);
  useEffect(() => { void check(); const on = () => void check(); window.addEventListener("auth-required", on); return () => window.removeEventListener("auth-required", on); }, [check]);
  const withReauth = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof ApiError) || e.code !== "reauth") throw e;
      const ok = await new Promise<boolean>((resolve) => { resolver.current = resolve; setReauth(() => resolve); });
      if (!ok) throw new ApiError("Cancelled.", 0, "cancelled");
      return fn();
    }
  }, []);
  useEffect(() => {
    const n = SSO_NOTICE[notice];
    if (n?.good) notify(n.text);
    else if (n && status?.signedIn) notify(n.text, true);
  }, [notice, !!status?.signedIn]); // once per page load, and again once signed in
  // sent here from the local address to sign in with Pocket ID on the public one
  useEffect(() => { if (notice === "start" && status?.sso && !status.signedIn) void beginSso("login", "/").catch(() => {}); }, [notice, status]);
  const signOut = useCallback(async () => { try { await api("api/auth/logout", { method: "POST", body: {} }); } catch { /* signed out anyway */ } await check(); }, [check]);

  if (failed) return <AuthShell title="Can't reach StreamScout" subtitle={failed}><Button onClick={() => void check()}><RefreshCw />Try again</Button></AuthShell>;
  if (!status) return null;
  if (codes) return <AuthShell title="Save your recovery codes" subtitle="If you forget your password, one of these codes lets you set a new one. There's no email reset.">
    <RecoveryCodes codes={codes} onDone={() => { setCodes(null); void check(); }} doneLabel="Open StreamScout" />
  </AuthShell>;
  if (!status.setupDone && !TEST_PAGE) return <Setup onDone={setCodes} />;
  if (!status.signedIn && !TEST_PAGE) return <Login onDone={() => void check()} onCodes={setCodes} signupOpen={!!status.signupOpen} ownerReset={status.ownerReset !== false} sso={!!status.sso} notice={notice} />;
  const user = status.user ?? null;
  const ssoOnly = !!status.sso && user?.hasPassword === false;
  return <AuthCtx.Provider value={{ signOut, withReauth, user, isAdmin: TEST_PAGE || user?.role === "admin", sso: !!status.sso, refresh: check }}>
    {children}
    {reauth && ssoOnly && <SsoReauthDialog onClose={(ok) => { reauth(ok); setReauth(null); }} />}
    {reauth && !ssoOnly && <ReauthDialog confirm={async (password) => { await api("api/auth/reauth", { method: "POST", body: { password } }); }}
      onClose={(ok) => { reauth(ok); setReauth(null); }} />}
  </AuthCtx.Provider>;
}
