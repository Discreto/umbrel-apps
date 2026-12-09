/**
 * The app's own login in the browser (CLAUDE.md U-06, A07): first-run account creation with
 * recovery codes, sign-in, asking for an account (an admin approves it), recovery, the owner reset,
 * and a password prompt before destructive actions (A06-4).
 * With Pocket ID set up (server/src/security/sso.ts): "Sign in with Pocket ID", linking a Pocket ID sign-in to an
 * existing account, and confirming with Pocket ID (the same screens as the other apps' lib/auth.tsx).
 */
import { ArrowLeft, Copy, Fingerprint, FolderPlus, KeyRound, Link2, Loader2, LockKeyhole, Send, ShieldCheck, UserPlus } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AuthShell, PasswordField, RecoveryCodes, ReauthDialog, TextField } from "@/components/kit/auth";
import { ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";
import { api, ReauthError } from "./api";

export interface SignedInUser { id: number; username: string; role: "admin" | "user"; hasPassword?: boolean; ssoLinked?: boolean }
type Status = { hasAccount: boolean; signedIn: boolean; needsUsername?: boolean; user?: SignedInUser | null; signupOpen?: boolean; ownerReset?: boolean; sso?: boolean };
const AuthCtx = createContext<{ signOut: () => Promise<void>; withReauth: <T>(fn: () => Promise<T>) => Promise<T>; user: SignedInUser | null; isAdmin: boolean; sso: boolean; refresh: () => Promise<void> }>({
  signOut: async () => {}, withReauth: (fn) => fn(), user: null, isAdmin: false, sso: false, refresh: async () => {} });
export const useAuth = () => useContext(AuthCtx);

/** Starts a Pocket ID sign-in: the server answers the address to open (server/src/security/sso.ts). */
export async function beginSso(purpose: "login" | "link" | "reauth", returnTo = location.pathname + location.search + location.hash): Promise<void> {
  const r = await api<{ url: string }>("/auth/oidc/begin", { method: "POST", json: { purpose, returnTo } });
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
  useEffect(() => { api<{ pending: boolean; displayName?: string }>("/auth/oidc/pending").then(setWho, () => setWho({ pending: false })); }, []);
  const backButton = <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft />Back to sign in</Button>;
  if (!who) return null;
  if (!who.pending) return <AuthShell title="Sign in again" subtitle="That Pocket ID sign-in has expired. Sign in with Pocket ID again.">{backButton}</AuthShell>;
  if (mode === "sent") return <AuthShell title="Request sent" subtitle="An admin of this app needs to approve your account. Once they have, sign in with Pocket ID.">{backButton}</AuthShell>;
  if (mode === "link") return <AuthShell title="Link Pocket ID to your account" subtitle={t("Sign in with your {app} password once. After that, Pocket ID is enough.", { app: "MyFinances" })}>
    <form className="sso-link flex flex-col gap-4" onSubmit={async (e: FormEvent) => {
      e.preventDefault(); setErr(""); setBusy(true);
      try {
        await api("/auth/login", { method: "POST", json: { username, password: pw } });
        await api("/auth/oidc/claim", { method: "POST", json: {} });
        notify(t("Pocket ID linked. Next time you can sign in with Pocket ID."));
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
  return <AuthShell title="Pocket ID isn't linked yet" subtitle={t("{name}, your Pocket ID isn't linked to an account on {app}.", { name: who.displayName ?? "", app: "MyFinances" })}>
    <div className="sso-unknown flex flex-col gap-3">
      <Button type="button" onClick={() => setMode("link")}><Link2 />I already have an account here</Button>
      {signupOpen && <Button type="button" variant="outline" disabled={busy} onClick={async () => {
        setErr(""); setBusy(true);
        try { await api("/auth/oidc/request", { method: "POST", json: {} }); setMode("sent"); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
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

const Shell = AuthShell;
const Err = ErrorText;
export { RecoveryCodes };

function Setup({ onDone }: { onDone: () => void }) {
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes) return <Shell title="Save your recovery codes" subtitle="If you forget your password, one of these codes lets you set a new one. There's no email reset.">
    <RecoveryCodes codes={codes} onDone={onDone} doneLabel="Open MyFinances" />
  </Shell>;
  return <Shell title="Create your account" subtitle="This account protects your finances, even when someone reaches the app without your Umbrel login. You'll be this app's admin: you approve the accounts other people ask for.">
    <form className="setup flex flex-col gap-4" onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { const r = await api<{ recoveryCodes: string[] }>("/auth/setup", { method: "POST", json: { username, password: pw } }); setCodes(r.recoveryCodes); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus minLength={3} maxLength={32} />
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">At least 8 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.</p>
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Create account</Button>
    </form>
  </Shell>;
}

/** Lost the password and the recovery codes: prove you own the server by creating a folder in the app's data. */
function OwnerReset({ onDone, onBack, askUsername }: { onDone: () => void; onBack: () => void; askUsername: boolean }) {
  const [start, setStart] = useState<{ folder: string; ticket: string; expiresInMinutes: number } | null>(null);
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ username: string; recoveryCodes: string[] } | null>(null);
  const begin = async () => {
    setErr(""); setBusy(true);
    try { setStart(await api("/auth/owner-reset/start", { method: "POST", json: askUsername ? { username } : {} })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (done) return <Shell title="Password changed" subtitle={`Your username is "${done.username}". Every other device is signed out. Save these new recovery codes: the old ones no longer work.`}>
    <RecoveryCodes codes={done.recoveryCodes} onDone={onDone} doneLabel="Open MyFinances" />
  </Shell>;
  if (!start) return <Shell title="Reset as the server's owner" subtitle="Lost your password and your recovery codes? You can still get in, by showing you control the Umbrel this app runs on.">
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">MyFinances gives you a folder name. You create that folder in MyFinances' data folder with Umbrel's Files app, then choose a new password here. Your finances stay as they are.</p>
      {askUsername && <TextField label="Username of the account" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus maxLength={32} />}
      {askUsername && <p className="-mt-2 text-xs text-muted-foreground">Not the Umbrel's owner? Ask an admin of this app to set a new password for you.</p>}
      <Err msg={err} />
      <Button type="button" disabled={busy || (askUsername && username.trim().length < 3)} onClick={begin}>{busy ? <Loader2 className="animate-spin" /> : <FolderPlus />}Start</Button>
      <Button type="button" variant="ghost" onClick={onBack}>Back to sign in</Button>
    </div>
  </Shell>;
  return <Shell title="Create this folder" subtitle={`Do this within ${start.expiresInMinutes} minutes, and keep this page open.`}>
    <form className="owner-reset flex flex-col gap-4" onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { setDone(await api("/auth/owner-reset/finish", { method: "POST", json: { ticket: start.ticket, newPassword: pw } })); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-3">
        <code className="flex-1 select-all font-mono text-base">{start.folder}</code>
        <Button type="button" variant="ghost" size="sm" onClick={() => navigator.clipboard?.writeText(start.folder).catch(() => {})}><Copy />Copy</Button>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>On your Umbrel, open <b>Files</b>.</li>
        <li>Go to <b>Apps</b> → <b>umbrel-apps-myfinances</b> → <b>data</b> (the folder with <span className="font-mono">finances.db</span>).</li>
        <li>Make a new folder with exactly the name above.</li>
        <li>Come back here and choose your new password.</li>
      </ol>
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}I made the folder: set new password</Button>
      <Button type="button" variant="ghost" onClick={onBack}>Back to sign in</Button>
    </form>
  </Shell>;
}

/** Ask for an account: it waits until an admin approves it. */
function Signup({ onBack }: { onBack: () => void }) {
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [sent, setSent] = useState(false);
  if (sent) return <Shell title="Request sent" subtitle="An admin of this app needs to approve your account. Once they have, sign in with the username and password you chose.">
    <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft />Back to sign in</Button>
  </Shell>;
  return <Shell title="Request an account" subtitle="Ask for your own account on MyFinances. Your finances are yours: other people on the app don't see them.">
    <form className="signup flex flex-col gap-4" onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { await api("/auth/signup", { method: "POST", json: { username, password: pw } }); setSent(true); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus minLength={3} maxLength={32} />
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">At least 8 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.</p>
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Send request</Button>
      <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft />Back to sign in</Button>
    </form>
  </Shell>;
}

function Login({ onDone, needsUsername, signupOpen, ownerReset, sso, notice }: { onDone: () => void; needsUsername: boolean; signupOpen: boolean; ownerReset: boolean; sso: boolean; notice: string }) {
  const [mode, setMode] = useState<"login" | "recover" | "owner" | "signup" | "sso">(notice === "unknown" && sso ? "sso" : "login");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState(""), [code, setCode] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(SSO_NOTICE[notice] && !SSO_NOTICE[notice].good ? t(SSO_NOTICE[notice].text) : ""), [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      if (mode === "login") {
        const r = await api<{ recoveryCodes?: string[] }>("/auth/login", { method: "POST", json: { username, password: pw } });
        // the first sign-in of someone an admin added or approved: their own recovery codes
        if (r.recoveryCodes?.length) { setCodes(r.recoveryCodes); return; }
      } else {
        if (pw !== pw2) { setErr("The two passwords don't match."); return; }
        await api("/auth/recover", { method: "POST", json: { username, code, newPassword: pw } });
      }
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (codes) return <Shell title="Save your recovery codes" subtitle="If you forget your password, one of these codes lets you set a new one. There's no email reset.">
    <RecoveryCodes codes={codes} onDone={onDone} doneLabel="Open MyFinances" />
  </Shell>;
  if (mode === "owner") return <OwnerReset onDone={onDone} askUsername={!needsUsername} onBack={() => { setMode("login"); setErr(""); }} />;
  if (mode === "sso") return <SsoUnknown signupOpen={signupOpen} onDone={onDone} onBack={() => { setMode("login"); setErr(""); }} />;
  if (mode === "signup") return <Signup onBack={() => { setMode("login"); setErr(""); }} />;
  if (mode === "recover") return <Shell title="Reset your password" subtitle="Use one of the recovery codes you saved when you created your account. Each code works once.">
    <form className="recover flex flex-col gap-4" onSubmit={submit}>
      {!needsUsername && <TextField label="Username" name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus />}
      <label className="grid gap-2 text-sm font-medium">Recovery code<Input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" placeholder="xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx" className="font-mono" maxLength={100} autoFocus={needsUsername} required /></label>
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Set new password</Button>
      {ownerReset && <Button type="button" variant="ghost" onClick={() => { setMode("owner"); setErr(""); setPw(""); setPw2(""); }}>Lost your recovery codes too?</Button>}
      <Button type="button" variant="ghost" onClick={() => { setMode("login"); setErr(""); }}>Back to sign in</Button>
    </form>
  </Shell>;
  return <Shell title="Welcome back" subtitle={needsUsername ? "MyFinances now signs in with a username and password, like your other apps. Choose your username once, and enter your password." : "Sign in to open MyFinances."}>
    <form className="login flex flex-col gap-4" onSubmit={submit}>
      <TextField label={needsUsername ? "Choose a username" : "Username"} name="username" value={username} onChange={setUsername} autoComplete="username" autoFocus maxLength={32} />
      {needsUsername && <p className="-mt-2 text-xs text-muted-foreground">3-32 characters: a-z, 0-9, dot, dash or underscore.</p>}
      <PasswordField label="Password" name="password" value={pw} onChange={setPw} autoComplete="current-password" />
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}Sign in</Button>
      {sso && !needsUsername && <SsoButton onError={setErr} />}
      <Button type="button" variant="ghost" onClick={() => { setMode("recover"); setErr(""); setPw(""); }}>Forgot your password?</Button>
      {signupOpen && <div className="flex flex-col gap-2 border-t pt-4">
        <p className="text-center text-sm text-muted-foreground">New here?</p>
        <Button type="button" variant="outline" onClick={() => { setMode("signup"); setErr(""); setPw(""); }}><UserPlus />Request an account</Button>
      </div>}
    </form>
  </Shell>;
}

/** Wraps the app: shows setup or sign-in until there's a session, and offers withReauth() to screens. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [reauth, setReauth] = useState<{ resolve: (ok: boolean) => void } | null>(null);
  const check = useCallback(() => api<Status>("/auth/status").then(setStatus).catch(() => setStatus({ hasAccount: true, signedIn: false })), []);
  useEffect(() => { check(); const on = () => check(); window.addEventListener("auth-required", on); return () => window.removeEventListener("auth-required", on); }, [check]);
  const pending = useRef<{ resolve: (ok: boolean) => void } | null>(null);
  const [notice] = useState(takeSsoNotice);
  const refresh = useCallback(async () => { await check(); }, [check]);
  useEffect(() => {
    const n = SSO_NOTICE[notice];
    if (n?.good) notify(t(n.text));
    else if (n && status?.signedIn) notify(t(n.text), true);
  }, [notice, !!status?.signedIn]); // once per page load, and again once signed in
  // sent here from the local address to sign in with Pocket ID on the public one
  useEffect(() => { if (notice === "start" && status?.sso && !status.signedIn) void beginSso("login", "/").catch(() => {}); }, [notice, status]);

  const withReauth = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof ReauthError)) throw e;
      const ok = await new Promise<boolean>((resolve) => { pending.current = { resolve }; setReauth({ resolve }); });
      if (!ok) throw new Error("Cancelled");
      return fn();
    }
  }, []);
  const signOut = useCallback(async () => { try { await api("/auth/logout", { method: "POST" }); } finally { setStatus({ hasAccount: true, signedIn: false }); } }, []);

  if (!status) return null;
  if (!status.hasAccount) return <Setup onDone={check} />;
  if (!status.signedIn) return <Login onDone={check} needsUsername={!!status.needsUsername} signupOpen={!!status.signupOpen} ownerReset={status.ownerReset !== false} sso={!!status.sso} notice={notice} />;
  const close = (ok: boolean) => { reauth?.resolve(ok); setReauth(null); };
  const user = status.user ?? null;
  const ssoOnly = !!status.sso && user?.hasPassword === false;
  return <AuthCtx.Provider value={{ signOut, withReauth, user, isAdmin: user?.role === "admin", sso: !!status.sso, refresh }}>
    {children}
    {reauth && ssoOnly && <SsoReauthDialog onClose={close} />}
    {reauth && !ssoOnly && <ReauthDialog confirm={async (password) => { await api("/auth/confirm", { method: "POST", json: { password } }); }} onClose={close} />}
  </AuthCtx.Provider>;
}
