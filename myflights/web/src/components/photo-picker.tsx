/** Photos of a place to choose a trip's cover from: where the trip goes, or any place typed in the box. */
import { Loader2, Search } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { t } from "@/lib/i18n";

interface Found { id: number; title: string; author: string; license: string }

export function PhotoPicker({ tripId, place, busy, onPick }: { tripId: string; place: string; busy: boolean; onPick: (id: number) => void }) {
  const url = `/api/trips/${encodeURIComponent(tripId)}/cover/photos`;
  const [text, setText] = useState(""), [q, setQ] = useState("");
  const [photos, setPhotos] = useState<Found[] | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setPhotos(null); setError("");
    api<{ photos: Found[] }>("GET", q ? `${url}?q=${encodeURIComponent(q)}` : url).then((r) => { if (live) setPhotos(r.photos); }, (e) => { if (live) { setPhotos([]); setError(errorText(e)); } });
    return () => { live = false; };
  }, [url, q]);
  const search = (e: FormEvent) => { e.preventDefault(); setQ(text.trim()); };
  return <div className="flex flex-col gap-3 rounded-xl border p-3">
    <form onSubmit={search} className="flex gap-2">
      <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder={place} aria-label={t("Search another place")} />
      <Button type="submit" variant="outline" size="icon" className="shrink-0" aria-label={t("Search")} title={t("Search")}><Search /></Button>
    </form>
    {!photos ? <div className="flex h-24 items-center justify-center text-muted-foreground"><Loader2 className="size-5 animate-spin" /></div>
      : photos.length ? <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">{photos.map((p) =>
        <button key={p.id} type="button" disabled={busy} onClick={() => onPick(p.id)} title={`${p.title} · ${p.author}, ${p.license}`} aria-label={p.title}
          className="h-24 overflow-hidden rounded-lg bg-muted outline-none hover:opacity-85 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50">
          <img src={`${url}/${p.id}`} alt="" loading="lazy" className="size-full object-cover" onError={() => setPhotos((all) => all?.filter((x) => x.id !== p.id) ?? null)} /></button>)}</div>
      : <p className="py-6 text-center text-sm font-normal text-muted-foreground">{error || t("No photos found. Try another place.")}</p>}
    <span className="text-xs font-normal text-muted-foreground">{t("Photos from Wikimedia Commons.")}</span>
  </div>;
}
