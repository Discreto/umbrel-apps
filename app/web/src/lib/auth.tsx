/**
 * The app's own login in the browser (CLAUDE.md U-06, A07): first-run account creation with
 * recovery codes, sign-in, recovery, and a password prompt before destructive actions (A06-4).
 */
import { Check, Copy, Download, KeyRound, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import iconUrl from "../assets/icon.svg";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, ReauthError } from "./api";

type Status = { hasAccount: boolean; signedIn: boolean };
const AuthCtx = createContext<{ signOut: () => Promise<void>; withReauth: <T>(fn: () => Promise<T>) => Promise<T> }>({ signOut: async () => {}, withReauth: (fn) => fn() });
export const useAuth = () => useContext(AuthCtx);

function Shell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return <div className="flex min-h-svh items-center justify-center bg-background px-4 py-10">
    <div className="w-full max-w-md">
      <div className="mb-6 flex flex-col items-center text-center">
        <img src={iconUrl} alt="" className="mb-4 size-14 rounded-2xl" />
        <h1 className="text-2xl font-medium">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      <Card><CardContent className="flex flex-col gap-4">{children}</CardContent></Card>
      <p className="mt-4 text-center text-xs text-muted-foreground">Your data stays on your Umbrel.</p>
    </div>
  </div>;
}

function PasswordField({ label, value, onChange, autoComplete, autoFocus, name }: { label: string; value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean; name: string }) {
  return <label className="grid gap-2 text-sm font-medium">{label}
    <Input type="password" name={name} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} maxLength={128} required />
  </label>;
}
const Err = ({ msg }: { msg: string }) => msg ? <p role="alert" className="text-sm text-destructive">{msg}</p> : null;

/** Shows recovery codes once, with copy and download, and asks the user to confirm they saved them. */
export function RecoveryCodes({ codes, onDone, doneLabel = "Continue" }: { codes: string[]; onDone: () => void; doneLabel?: string }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = `My Finances recovery codes\nEach code works once. Keep them somewhere safe, away from this device.\n\n${codes.join("\n")}\n`;
  return <div className="recovery-codes flex flex-col gap-4">
    <div className="grid gap-1.5 rounded-xl bg-container-inset p-3 font-mono text-[13px] sm:grid-cols-1">{codes.map((c) => <span key={c} className="rounded-md bg-card px-2 py-1.5 text-center shadow-border-xs">{c}</span>)}</div>
    <div className="flex gap-2">
      <Button variant="outline" className="flex-1" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } }}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}</Button>
      <Button variant="outline" className="flex-1" onClick={() => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
        a.download = "my-finances-recovery-codes.txt";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }}><Download />Download</Button>
    </div>
    <label className="flex items-start gap-2 text-sm"><Checkbox checked={saved} onCheckedChange={(v) => setSaved(v === true)} className="mt-0.5" />I've saved these codes. I understand they're shown only once.</label>
    <Button disabled={!saved} onClick={onDone}>{doneLabel}</Button>
  </div>;
}

function Setup({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes) return <Shell title="Save your recovery codes" subtitle="If you forget your password, one of these codes lets you set a new one. There's no email reset.">
    <RecoveryCodes codes={codes} onDone={onDone} doneLabel="Open My Finances" />
  </Shell>;
  return <Shell title="Create your account" subtitle="This password protects your finances, even when someone reaches the app without your Umbrel login.">
    <form className="setup flex flex-col gap-4" onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) return setErr("The two passwords don't match.");
      setBusy(true);
      try { const r = await api<{ recoveryCodes: string[] }>("/auth/setup", { method: "POST", json: { password: pw } }); setCodes(r.recoveryCodes); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>
      <PasswordField label="Password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" autoFocus />
      <PasswordField label="Password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">At least 8 characters; a few words strung together is easy to remember and hard to guess. Any characters are fine.</p>
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Create account</Button>
    </form>
  </Shell>;
}

function Login({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"login" | "recover">("login");
  const [pw, setPw] = useState(""), [code, setCode] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      if (mode === "login") await api("/auth/login", { method: "POST", json: { password: pw } });
      else {
        if (pw !== pw2) { setErr("The two passwords don't match."); return; }
        await api("/auth/recover", { method: "POST", json: { code, newPassword: pw } });
      }
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (mode === "recover") return <Shell title="Reset your password" subtitle="Use one of the recovery codes you saved when you created your account. Each code works once.">
    <form className="recover flex flex-col gap-4" onSubmit={submit}>
      <label className="grid gap-2 text-sm font-medium">Recovery code<Input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" placeholder="xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx" className="font-mono" maxLength={100} autoFocus required /></label>
      <PasswordField label="New password" name="new-password" value={pw} onChange={setPw} autoComplete="new-password" />
      <PasswordField label="New password again" name="confirm-password" value={pw2} onChange={setPw2} autoComplete="new-password" />
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Set new password</Button>
      <Button type="button" variant="ghost" onClick={() => { setMode("login"); setErr(""); }}>Back to sign in</Button>
    </form>
  </Shell>;
  return <Shell title="Welcome back" subtitle="Enter your password to open My Finances.">
    <form className="login flex flex-col gap-4" onSubmit={submit}>
      <input type="text" name="username" autoComplete="username" value="My Finances" readOnly hidden />
      <PasswordField label="Password" name="password" value={pw} onChange={setPw} autoComplete="current-password" autoFocus />
      <Err msg={err} />
      <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}Sign in</Button>
      <Button type="button" variant="ghost" onClick={() => { setMode("recover"); setErr(""); setPw(""); }}>Forgot your password?</Button>
    </form>
  </Shell>;
}

/** Wraps the app: shows setup or sign-in until there's a session, and offers withReauth() to screens. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [reauth, setReauth] = useState<{ resolve: (ok: boolean) => void } | null>(null);
  const [pw, setPw] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const check = useCallback(() => api<Status>("/auth/status").then(setStatus).catch(() => setStatus({ hasAccount: true, signedIn: false })), []);
  useEffect(() => { check(); const on = () => check(); window.addEventListener("auth-required", on); return () => window.removeEventListener("auth-required", on); }, [check]);
  const pending = useRef<{ resolve: (ok: boolean) => void } | null>(null);

  const withReauth = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof ReauthError)) throw e;
      const ok = await new Promise<boolean>((resolve) => { pending.current = { resolve }; setPw(""); setErr(""); setReauth({ resolve }); });
      if (!ok) throw new Error("Cancelled");
      return fn();
    }
  }, []);
  const signOut = useCallback(async () => { try { await api("/auth/logout", { method: "POST" }); } finally { setStatus({ hasAccount: true, signedIn: false }); } }, []);

  if (!status) return null;
  if (!status.hasAccount) return <Setup onDone={check} />;
  if (!status.signedIn) return <Login onDone={check} />;
  const close = (ok: boolean) => { reauth?.resolve(ok); setReauth(null); };
  return <AuthCtx.Provider value={{ signOut, withReauth }}>
    {children}
    {reauth && <Dialog open onOpenChange={(o) => !o && close(false)}>
      <DialogContent className="reauth-dialog sm:max-w-sm">
        <DialogHeader><DialogTitle>Confirm it's you</DialogTitle><DialogDescription>Enter your password to continue. This keeps someone who finds your device unlocked from deleting your data.</DialogDescription></DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr("");
          try { await api("/auth/confirm", { method: "POST", json: { password: pw } }); close(true); }
          catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
        }}>
          <PasswordField label="Password" name="password" value={pw} onChange={setPw} autoComplete="current-password" autoFocus />
          <Err msg={err} />
          <DialogFooter className="flex-row justify-end gap-2"><Button type="button" variant="ghost" onClick={() => close(false)}>Cancel</Button><Button type="submit" disabled={busy}>Confirm</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>}
  </AuthCtx.Provider>;
}
