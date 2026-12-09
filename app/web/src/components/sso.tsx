/** Settings → Pocket ID. Everyone: link or unlink your own Pocket ID. Admins: connect MyFinances to Pocket ID
 *  (address, client ID and secret, switched on or off). The server enforces all of it (server/src/security/sso.ts).
 *  Ported from the Express apps' components/sso.tsx to MyFinances' api helper and withReauth (A06-4). */
import { Copy, Fingerprint, Link2, Unlink } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { CheckRow, ErrorText, Field, FormGrid, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { beginSso, useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { notify } from "@/lib/toast";

interface SsoView { enabled: boolean; issuer: string; internalUrl: string; clientId: string; hasSecret: boolean; redirectUri: string; linked: number }
const cancelled = (e: unknown) => (e as Error).message === "Cancelled";
const errorText = (e: unknown) => (e as Error).message;

export function PocketIdSettings() {
  const { isAdmin, sso } = useAuth();
  const [view, setView] = useState<SsoView | null>(null);
  useEffect(() => { if (isAdmin) api<SsoView>("/admin/sso").then(setView, () => setView(null)); }, [isAdmin]);
  // admins: once the server answers (it doesn't in the browser preview); everyone else: once it's switched on
  if (!(isAdmin && view) && !sso) return null;
  return <Section title={<><Fingerprint className="size-4" />Pocket ID</>} contentClassName="flex flex-col gap-6"
    description="Sign in with a passkey (Face ID, fingerprint or your phone) through Pocket ID, your own sign-in server. Your account, role and data here stay as they are.">
    {sso && <YourPocketId />}
    {isAdmin && view && <Connection initial={view} />}
  </Section>;
}

function YourPocketId() {
  const { user, refresh, withReauth } = useAuth();
  const [busy, setBusy] = useState(false);
  if (user?.ssoLinked) return <div className="flex flex-wrap items-center justify-between gap-3">
    <p className="text-sm">{t("Your account is linked. You can sign in with Pocket ID.")}</p>
    {user.hasPassword !== false && <Button variant="outline" size="sm" disabled={busy} onClick={async () => {
      setBusy(true);
      try { await withReauth(() => api("/auth/oidc/link", { method: "DELETE" })); notify(t("Pocket ID unlinked")); await refresh(); } catch (e) { if (!cancelled(e)) notify(errorText(e), true); } finally { setBusy(false); }
    }}><Unlink />Unlink</Button>}
  </div>;
  return <div className="flex flex-wrap items-center justify-between gap-3">
    <p className="text-sm text-muted-foreground">{t("Link your Pocket ID once; after that, Sign in with Pocket ID opens this account.")}</p>
    <Button size="sm" disabled={busy} onClick={async () => {
      setBusy(true);
      try { await withReauth(() => beginSso("link")); } catch (e) { if (!cancelled(e)) notify(errorText(e), true); setBusy(false); }
    }}><Link2 />Link Pocket ID</Button>
  </div>;
}

function Connection({ initial }: { initial: SsoView }) {
  const { refresh, withReauth } = useAuth();
  const [saved, setSaved] = useState<SsoView | null>(null);
  const [f, setF] = useState({ enabled: false, issuer: "", internalUrl: "", clientId: "", clientSecret: "" });
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const fill = (v: SsoView) => { setSaved(v); setF({ enabled: v.enabled || !v.issuer, issuer: v.issuer, internalUrl: v.internalUrl, clientId: v.clientId, clientSecret: "" }); };
  useEffect(() => fill(initial), [initial]);
  if (!saved) return null;
  const save = async (e: FormEvent) => {
    e.preventDefault(); setError(""); setBusy(true);
    try {
      const v = await withReauth(() => api<SsoView>("/admin/sso", { method: "PUT", json: { ...f, clientSecret: f.clientSecret || undefined } }));
      fill(v); await refresh();
      notify(t(v.enabled ? "Saved. Sign in with Pocket ID is on." : "Saved. Sign in with Pocket ID is off."));
    } catch (err) { if (!cancelled(err)) setError(errorText(err)); } finally { setBusy(false); }
  };
  return <form className="sso-connection flex flex-col gap-4 border-t pt-5" onSubmit={save}>
    <div className="text-sm font-medium">{t("Connect to Pocket ID (admins)")}</div>
    <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
      <li>{t("In Pocket ID, open Settings → OIDC Clients → Add OIDC client.")}</li>
      <li>{t("Give it this app's name and paste the callback address below. Leave “Public client” off.")}</li>
      <li>{t("Copy the client ID and client secret it shows into the fields here.")}</li>
    </ol>
    <Field label="Callback address">
      <div className="flex items-center gap-2">
        <Input readOnly value={saved.redirectUri} className="font-mono" translate="no" onFocus={(e) => e.currentTarget.select()} />
        <Button type="button" variant="ghost" size="sm" onClick={() => navigator.clipboard?.writeText(saved.redirectUri).then(() => notify(t("Copied")), () => {})}><Copy />Copy</Button>
      </div>
    </Field>
    <FormGrid className="lg:grid-cols-2">
      <Field label="Pocket ID address" hint="The address you open Pocket ID at.">
        <Input value={f.issuer} onChange={(e) => setF({ ...f, issuer: e.target.value })} placeholder="https://id.example.com" maxLength={300} autoComplete="off" /></Field>
      <Field label="Address inside your server (optional)" hint="How this app reaches Pocket ID directly, without going through the internet.">
        <Input value={f.internalUrl} onChange={(e) => setF({ ...f, internalUrl: e.target.value })} placeholder="http://pocket-id:1411" maxLength={300} autoComplete="off" /></Field>
      <Field label="Client ID"><Input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} maxLength={200} autoComplete="off" translate="no" /></Field>
      <Field label="Client secret"><Input type="password" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} maxLength={500} autoComplete="new-password"
        placeholder={saved.hasSecret ? t("Saved. Leave empty to keep it.") : ""} /></Field>
    </FormGrid>
    <CheckRow label="Show “Sign in with Pocket ID” on the sign-in page"><Checkbox checked={f.enabled} onCheckedChange={(v) => setF({ ...f, enabled: v === true })} /></CheckRow>
    <ErrorText msg={error} />
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" variant="secondary" disabled={busy}>Save</Button>
      {saved.linked > 0 && <span className="text-sm text-muted-foreground">{t(saved.linked === 1 ? "{n} person linked" : "{n} people linked", { n: saved.linked })}</span>}
    </div>
  </form>;
}
