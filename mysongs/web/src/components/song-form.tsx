/** Add or edit a song. A new one can start from a file (text, LRC, ChordPro). */
import { FileUp, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MAX_LYRICS, sungLines } from "@shared/lyrics";
import { FindLyrics } from "@/components/find-lyrics";
import { ConfirmButton, ErrorText, Field, FormGrid, FormPanel } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api, errorText } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { plural, t } from "@/lib/i18n";
import { FILE_TYPES, importFile, type Imported } from "@/lib/import";
import { addSong, deleteSong, saveSong, type Song } from "@/lib/songs";
import { clock, parseClock, type Mode } from "@/lib/timing";

const num = (s: string) => (s.trim() ? Number(s.replace(",", ".")) : null);

export function SongForm({ song, onClose, onSaved, onDeleted }: { song?: Song; onClose: () => void; onSaved: (s: Song) => void; onDeleted?: () => void }) {
  const [f, setF] = useState({ title: song?.title ?? "", artist: song?.artist ?? "", lyrics: song?.lyrics ?? "", key: song?.key ?? "", bpm: song?.bpm ? String(song.bpm) : "", length: song?.durationMs ? clock(song.durationMs) : "",
    lpm: song?.lpm ? String(song.lpm) : "", tags: song?.tags.join(", ") ?? "", note: song?.note ?? "", mode: (song?.mode ?? "steady") as Mode });
  const [timings, setTimings] = useState<{ lyrics: string; at: (number | null)[] } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const { isAdmin } = useAuth();
  // null until known, so the hint doesn't flash
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => { if (!song) api<{ ready: boolean }>("GET", "/api/lyrics").then((r) => setOnline(r.ready), () => undefined); }, [song]);
  const file = useRef<HTMLInputElement>(null);
  const set = (p: Partial<typeof f>) => setF((o) => ({ ...o, ...p }));
  const lines = sungLines(f.lyrics).length;

  const fill = (s: Imported) => {
    setTimings(s.timings.length ? { lyrics: s.lyrics, at: s.timings } : null);
    set({ title: s.title, artist: s.artist, lyrics: s.lyrics, key: s.key, bpm: s.bpm ? String(s.bpm) : "", length: s.durationMs ? clock(s.durationMs) : "", mode: s.mode });
  };
  const read = async (x: File | undefined) => {
    if (!x) return;
    setError("");
    try { fill(await importFile(x)); } catch { setError(t("That file can't be read as lyrics (at most 200 KB of text).")); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); setError("");
    const length = f.length.trim() ? parseClock(f.length) : null, bpm = num(f.bpm), lpm = num(f.lpm);
    if (!f.title.trim()) return setError(t("Enter the title."));
    if (f.length.trim() && (!length || length < 1000 || length > 3_600_000)) return setError(t("Write the length as minutes and seconds, like 3:45."));
    if (bpm !== null && !(Number.isInteger(bpm) && bpm >= 20 && bpm <= 400)) return setError(t("The tempo is a whole number from 20 to 400."));
    if (lpm !== null && !(Number.isInteger(lpm) && lpm >= 2 && lpm <= 120)) return setError(t("Lines per minute is a whole number from 2 to 120."));
    // the field shows whole seconds: an untouched length keeps the exact one that was taught
    const durationMs = song?.durationMs && f.length.trim() === clock(song.durationMs) ? song.durationMs : length;
    const input = { title: f.title, artist: f.artist, lyrics: f.lyrics, key: f.key, bpm, capo: song?.capo ?? 0, lpm, durationMs, mode: f.mode, note: f.note, tags: [...new Set(f.tags.split(",").map((x) => x.trim()).filter(Boolean))] };
    setBusy(true);
    try {
      // an imported timing only fits the words it came with
      const kept = !song && timings && sungLines(timings.lyrics).length === lines;
      onSaved(song ? await saveSong(song.id, input) : await addSong({ ...input, mode: input.mode === "learned" && !kept ? "steady" : input.mode, ...(kept ? { timings: timings.at } : {}) }));
    } catch (err) { setError(errorText(err)); setBusy(false); }
  };

  return <FormPanel wide title={song ? t("Edit song") : t("Add a song")} onClose={onClose}
    footer={<>
      {song && <ConfirmButton size="default" className="mr-auto" disabled={busy} onConfirm={async () => { setBusy(true); try { await deleteSong(song.id); onDeleted?.(); } catch (err) { setError(errorText(err)); setBusy(false); } }}>{t("Delete song")}</ConfirmButton>}
      <Button type="button" variant="ghost" onClick={onClose}>{t("Cancel")}</Button>
      <Button type="submit" form="song-form" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t("Save")}</Button></>}>
    <form id="song-form" className="flex flex-col gap-4" onSubmit={(e) => void save(e)}>
      {!song && <div className="flex flex-col gap-3 rounded-xl border border-dashed p-3">
        {online && <FindLyrics onFound={fill} />}
        <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => file.current?.click()}><FileUp />{t("Open a file")}</Button>
        <span className="text-sm text-muted-foreground">{t("Text, LRC (with its timing) or ChordPro. Or type and paste below.")}</span>
        <input ref={file} type="file" accept={FILE_TYPES} className="hidden" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} /></div>
        {online === false && isAdmin && <p className="text-sm text-muted-foreground">{t("To find lyrics online, add your Spotify81 key in Settings → APIs.")}</p>}</div>}
      <FormGrid>
        <Field label={t("Title")}><Input value={f.title} onChange={(e) => set({ title: e.target.value })} maxLength={150} autoFocus={!song} /></Field>
        <Field label={t("Artist")}><Input value={f.artist} onChange={(e) => set({ artist: e.target.value })} maxLength={150} /></Field>
      </FormGrid>
      <Field label={t("Lyrics")} hint={`${plural(lines, "{n} sung line", "{n} sung lines")} · ${t("Write [Chorus] for a section and [Solo 0:24] for a break without singing.")}`}>
        <Textarea value={f.lyrics} onChange={(e) => set({ lyrics: e.target.value })} maxLength={MAX_LYRICS} className="min-h-64 text-base leading-relaxed" spellCheck={false} /></Field>
      <div className="grid grid-cols-2 items-start gap-4 sm:grid-cols-4">
        <Field label={t("Length")}><Input value={f.length} onChange={(e) => set({ length: e.target.value })} placeholder="3:45" inputMode="text" maxLength={8} /></Field>
        <Field label={t("Key")}><Input value={f.key} onChange={(e) => set({ key: e.target.value })} placeholder="G" maxLength={12} /></Field>
        <Field label={t("Tempo (bpm)")}><Input value={f.bpm} onChange={(e) => set({ bpm: e.target.value })} inputMode="numeric" maxLength={3} /></Field>
        <Field label={t("Lines per minute")}><Input value={f.lpm} onChange={(e) => set({ lpm: e.target.value })} inputMode="numeric" maxLength={3} placeholder={t("Automatic")} /></Field>
      </div>
      <FormGrid>
        <Field label={t("Lyrics follow")} hint={f.mode === "learned" ? t("Your own timing, taught by tapping.") : f.mode === "hand" ? t("You tap or press the pedal for each line.") : t("From the length, or the lines per minute if you fill them in.")}>
          <NativeSelect value={f.mode} onChange={(e) => set({ mode: e.target.value as Mode })}>
            {(song?.timed || (timings && f.mode === "learned")) && <NativeSelectOption value="learned">{t("My timing")}</NativeSelectOption>}
            <NativeSelectOption value="steady">{t("Steady scroll")}</NativeSelectOption><NativeSelectOption value="hand">{t("By hand")}</NativeSelectOption></NativeSelect></Field>
        <Field label={t("Tags")} hint={t("Separated by commas, like slow, wedding.")}><Input value={f.tags} onChange={(e) => set({ tags: e.target.value })} maxLength={300} /></Field>
      </FormGrid>
      <Field label={t("Notes to yourself")} hint={t("Shown on stage before the song starts.")}><Textarea value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={2000} rows={2} /></Field>
      <ErrorText msg={error} />
    </form>
  </FormPanel>;
}
