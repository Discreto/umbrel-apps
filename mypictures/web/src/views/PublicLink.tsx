/** What someone with a share link sees (#s/<token>): no sign-in, only the photos in that link. */
import { ImageOff, Loader2, Lock } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { LanguageMenu } from "@/components/kit/app-shell";
import { ErrorText } from "@/components/kit/blocks";
import { photoDate, PhotoGrid, Viewer } from "@/components/photo-bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { APP } from "@/app.config";
import { api, errorText } from "@/lib/api";
import { plural, t } from "@/lib/i18n";

interface Shared { title: string; owner: string; locked: boolean; allowDownload?: boolean; expiresAt?: number | null; photos?: { id: string; takenAt: number; caption: string; kind: "photo" | "video"; duration: number | null; hasThumb: boolean }[] }

export default function PublicLink({ token }: { token: string }) {
  const [data, setData] = useState<Shared | null>(null);
  const [gone, setGone] = useState(false);
  const [access, setAccess] = useState(() => { try { return sessionStorage.getItem(`link-${token.slice(0, 12)}`) ?? ""; } catch { return ""; } });
  const [open, setOpen] = useState<number | null>(null);
  const base = `/api/public/links/${encodeURIComponent(token)}`;
  const q = access ? `a=${encodeURIComponent(access)}` : "";

  useEffect(() => {
    api<Shared>("GET", q ? `${base}?${q}` : base).then(setData, () => setGone(true));
  }, [access]); // eslint-disable-line react-hooks/exhaustive-deps

  const src = (p: { id: string }, size: "thumb" | "full") => `${base}/photos/${encodeURIComponent(p.id)}?${[size === "thumb" ? "size=thumb" : "", q].filter(Boolean).join("&")}`;
  const header = <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
    <div className="flex min-w-0 items-center gap-2.5"><img src={APP.icon} alt="" className="size-8 rounded-lg" /><span className="font-medium">{APP.name}</span></div>
    <LanguageMenu />
  </header>;

  if (gone) return <div className="min-h-svh bg-background">{header}
    <div className="mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-20 text-center"><ImageOff className="size-10 text-muted-foreground" />
      <h1 className="text-xl font-medium">{t("This link doesn't work")}</h1><p className="text-sm text-muted-foreground">{t("It may have expired or been stopped. Ask the person who sent it for a new one.")}</p></div></div>;
  if (!data) return <div className="min-h-svh bg-background">{header}<p className="py-20 text-center text-sm text-muted-foreground">{t("Loading…")}</p></div>;
  if (data.locked) return <div className="min-h-svh bg-background">{header}<Unlock base={base} data={data} onUnlocked={(a) => {
    try { sessionStorage.setItem(`link-${token.slice(0, 12)}`, a); } catch { /* private mode */ }
    setAccess(a);
  }} /></div>;

  const photos = data.photos ?? [];
  return <div className="min-h-svh bg-background">{header}
    <main className="mx-auto max-w-7xl px-4 py-6">
      <div className="mb-5"><h1 className="text-2xl font-medium" translate="no">{data.title || t("Shared photos")}</h1>
        <p className="text-sm text-muted-foreground">{[data.owner && t("Shared by {x}", { x: data.owner }), plural(photos.length, "{n} photo", "{n} photos"), data.expiresAt ? t("until {x}", { x: photoDate(data.expiresAt) }) : ""].filter(Boolean).join(" · ")}</p></div>
      <PhotoGrid photos={photos} src={(p) => src(p, "thumb")} onOpen={setOpen} />
    </main>
    {open !== null && <Viewer photos={photos} start={open} src={(p) => src(p, "full")} onClose={() => setOpen(null)}
      downloadHref={data.allowDownload ? (p) => `${src(p, "full")}&download=1` : undefined}>
      {(p) => <><div className="text-sm font-medium">{photoDate(p.takenAt)}</div>{p.caption && <p className="text-sm whitespace-pre-wrap" translate="no">{p.caption}</p>}</>}
    </Viewer>}
  </div>;
}

function Unlock({ base, data, onUnlocked }: { base: string; data: Shared; onUnlocked: (access: string) => void }) {
  const [pw, setPw] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { const r = await api<{ access: string }>("POST", `${base}/unlock`, { password: pw }); onUnlocked(r.access); }
    catch (e2) { setErr(errorText(e2)); } finally { setBusy(false); }
  };
  return <div className="mx-auto max-w-sm px-4 py-16">
    <div className="mb-5 flex flex-col items-center gap-2 text-center"><Lock className="size-8 text-muted-foreground" />
      <h1 className="text-xl font-medium" translate="no">{data.title || t("Shared photos")}</h1>
      <p className="text-sm text-muted-foreground">{data.owner ? t("{x} protected these photos with a password.", { x: data.owner }) : t("These photos are protected with a password.")}</p></div>
    <Card><CardContent><form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
      <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={t("Password")} autoFocus maxLength={128} autoComplete="off" />
      <ErrorText msg={err} />
      <Button type="submit" disabled={!pw || busy}>{busy && <Loader2 className="animate-spin" />}{t("Open")}</Button>
    </form></CardContent></Card>
  </div>;
}
