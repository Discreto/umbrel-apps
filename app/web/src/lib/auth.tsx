/**
 * The app's own login in the browser (CLAUDE.md U-06, A07): first-run account creation with
 * recovery codes, sign-in, asking for an account (an admin approves it), recovery, the owner reset,
 * and a password prompt before destructive actions (A06-4).
 */
import { ArrowLeft, Copy, FolderPlus, KeyRound, Loader2, LockKeyhole, Send, ShieldCheck, UserPlus } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AuthShell, PasswordField, RecoveryCodes, ReauthDialog, TextField } from "@/components/kit/auth";
import { ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ReauthError } from "./api";

export interface SignedInUser { id: number; username: string; role: "admin" | "user" }
type Status = { hasAccount: boolean; signedIn: boolean; needsUsername?: boolean; user?: SignedInUser | null; signupOpen?: boolean; ownerReset?: boolean };
const AuthCtx = createContext<{ signOut: () => Promise<void>; withReauth: <T>(fn: () => Promise<T>) => Promise<T>; user: SignedInUser | null; isAdmin: boolean }>({ signOut: async () => {}, withReauth: (fn) => fn(), user: null, isAdmin: false });
export const useAuth = () => useContext(AuthCtx);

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

function Login({ onDone, needsUsername, signupOpen, ownerReset }: { onDone: () => void; needsUsername: boolean; signupOpen: boolean; ownerReset: boolean }) {
  const [mode, setMode] = useState<"login" | "recover" | "owner" | "signup">("login");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState(""), [code, setCode] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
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
  if (!status.signedIn) return <Login onDone={check} needsUsername={!!status.needsUsername} signupOpen={!!status.signupOpen} ownerReset={status.ownerReset !== false} />;
  const close = (ok: boolean) => { reauth?.resolve(ok); setReauth(null); };
  const user = status.user ?? null;
  return <AuthCtx.Provider value={{ signOut, withReauth, user, isAdmin: user?.role === "admin" }}>
    {children}
    {reauth && <ReauthDialog confirm={async (password) => { await api("/auth/confirm", { method: "POST", json: { password } }); }} onClose={close} />}
  </AuthCtx.Provider>;
}
