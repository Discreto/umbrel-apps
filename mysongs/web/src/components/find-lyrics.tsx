/** Finding a song's words online (Spotify81, with the key from Settings → APIs), at the top of "Add a song". */
import { Loader2, Search } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorText } from "@/lib/api";
import { t } from "@/lib/i18n";
import { fromOnline, type Imported, type OnlineLine } from "@/lib/import";
import { clock } from "@/lib/timing";

interface Found { id: string; title: string; artist: string; durationMs: number | null }

export function FindLyrics({ onFound }: { onFound: (s: Imported) => void }) {
  const [q, setQ] = useState(""), [songs, setSongs] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [done, setDone] = useState("");
  const run = async (what: string, fn: () => Promise<void>) => { setBusy(what); setError(""); setDone(""); try { await fn(); } catch (e) { setError(errorText(e)); } setBusy(""); };
  const search = () => { if (q.trim().length > 1 && !busy) void run("search", async () => setSongs((await api<{ songs: Found[] }>("POST", "/api/lyrics/search", { q: q.trim() })).songs)); };
  const pick = (s: Found) => void run(s.id, async () => {
    const r = await api<{ synced: boolean; lines: OnlineLine[] }>("POST", "/api/lyrics/get", { id: s.id });
    const song = fromOnline(s, r.lines);
    onFound(song); setSongs(null);
    setDone(song.mode === "learned" ? t("The words and their timing are filled in below. Check them, then save.") : t("The words are filled in below, without timing. Save, then teach the timing by tapping."));
  });
  return <div className="flex flex-col gap-3">
    <div className="flex gap-2">
      <Input value={q} onChange={(e) => setQ(e.target.value)} maxLength={150} placeholder={t("Song title and artist")} aria-label={t("Find lyrics online")} enterKeyHint="search"
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }} />
      <Button type="button" variant="outline" disabled={q.trim().length < 2 || !!busy} onClick={search}>{busy === "search" ? <Loader2 className="animate-spin" /> : <Search />}{t("Find lyrics")}</Button></div>
    {songs && (songs.length ? <div className="flex max-h-64 flex-col divide-y overflow-y-auto rounded-xl border" translate="no">
      {songs.map((s) => <button key={s.id} type="button" disabled={!!busy} onClick={() => pick(s)} className="flex items-center gap-3 px-3 py-2 text-left hover:bg-accent disabled:opacity-60">
        <span className="min-w-0 flex-1"><span className="line-clamp-2 text-sm font-medium wrap-anywhere">{s.title}</span><span className="line-clamp-1 text-xs text-muted-foreground wrap-anywhere">{s.artist}</span></span>
        {busy === s.id ? <Loader2 className="size-4 animate-spin" /> : <span className="text-sm text-muted-foreground tabular-nums">{s.durationMs ? clock(s.durationMs) : ""}</span>}</button>)}
    </div> : <p className="text-sm text-muted-foreground">{t("No songs found. Try the title with the artist's name.")}</p>)}
    {done && <p className="text-sm text-positive" role="status">{done}</p>}
    <ErrorText msg={error} />
  </div>;
}
