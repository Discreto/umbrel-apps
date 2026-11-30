/** Settings → Public address: the https address the app is published at (e.g. a Cloudflare tunnel), and
 *  whether opening it from Umbrel (the local link) goes there. "?local" after the address always stays local. */
import { Globe } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { CheckRow, ErrorText, Field, FormGrid, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { notify } from "@/lib/toast";

export function PublicAddressSettings() {
  const { withReauth } = useAuth();
  const [saved, setSaved] = useState<{ url: string; redirect: boolean } | null>(null);
  const [url, setUrl] = useState("");
  const [redirect, setRedirect] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ url: string; redirect: boolean }>("api/settings/public-address").then((r) => { setSaved(r); setUrl(r.url); setRedirect(r.url ? r.redirect : true); }, () => {});
  }, []);
  if (!saved) return null;
  const here = location.origin;
  const save = async (e: FormEvent) => {
    e.preventDefault(); setError("");
    try {
      const r = await withReauth(() => api<{ url: string; redirect: boolean }>("api/settings/public-address", { method: "PUT", body: { url, redirect } })); // asks for the password if needed (A06-4)
      setSaved(r); setUrl(r.url);
      notify(!r.url ? "Public address removed" : r.redirect ? "Saved. Opening the app from Umbrel now goes to this address." : "Saved");
    } catch (err) { if (!(err instanceof ApiError && err.code === "cancelled")) setError((err as Error).message); }
  };
  return <Section title={<><Globe className="size-4" />Public address</>}
    description={<>If you publish this app on your own domain (for example with a Cloudflare tunnel), enter that address. With the option on, opening the app from Umbrel or another local link takes you there. If the tunnel is ever down, add <span className="font-mono">?local</span> to the local address to stay on your network, e.g. <span className="font-mono">{here}/?local</span>.</>}>
    <form className="flex flex-col gap-4" onSubmit={save}>
      <FormGrid><Field label="Address"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://app.example.com" maxLength={300} autoComplete="off" /></Field></FormGrid>
      <CheckRow label="Open the app through this address when it's opened from Umbrel"><Checkbox checked={redirect} onCheckedChange={(v) => setRedirect(v === true)} /></CheckRow>
      <ErrorText msg={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="secondary" disabled={url.trim() === saved.url && redirect === saved.redirect}>Save</Button>
        {saved.url && <a href={saved.url} target="_blank" rel="noopener noreferrer" className="text-sm underline">Open {saved.url.replace("https://", "")}</a>}
      </div>
    </form>
  </Section>;
}
