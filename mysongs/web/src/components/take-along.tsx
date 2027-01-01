/** What a download holds: the lyrics always, the song files and the chords for the instruments wanted. */
import { CheckRow } from "@/components/kit/blocks";
import { InstrumentChips } from "@/components/instrument-select";
import { Checkbox } from "@/components/ui/checkbox";
import type { Parts } from "@/lib/downloads";
import { plural, t } from "@/lib/i18n";
import { INSTRUMENTS } from "@/lib/instruments";
import { megabytes } from "@/lib/song-file";
import type { SongSummary } from "@/lib/songs";

export function TakeAlong({ parts, onChange, songs, disabled }: { parts: Parts; onChange: (p: Parts) => void; songs: SongSummary[]; disabled?: boolean }) {
  const files = [...new Map(songs.flatMap((s) => (s.audio ? [[s.audio.id, s.audio.bytes] as const] : []))).values()], every = parts.audio && parts.instruments.length === INSTRUMENTS.length;
  return <fieldset disabled={disabled} className="flex w-full min-w-0 flex-col gap-3 disabled:opacity-60"><legend className="mb-3 text-sm font-medium">{t("What to keep here")}</legend>
    <CheckRow label={t("Everything")}><Checkbox checked={every} onCheckedChange={(v) => onChange(v === true ? { audio: true, instruments: [...INSTRUMENTS] } : { audio: false, instruments: [] })} /></CheckRow>
    <CheckRow className="pl-6 text-muted-foreground" label={t("Lyrics (always)")}><Checkbox checked disabled /></CheckRow>
    <CheckRow className="pl-6" label={<>{t("Song files")} <span className="text-muted-foreground">({files.length ? `${plural(files.length, "{n} file", "{n} files")}, ${megabytes(files.reduce((a, b) => a + b, 0))}` : t("none added yet")})</span></>}><Checkbox checked={parts.audio} onCheckedChange={(v) => onChange({ ...parts, audio: v === true })} /></CheckRow>
    <div className="flex flex-col gap-2 pl-6"><CheckRow label={t("Chords for")}><Checkbox checked={parts.instruments.length > 0} onCheckedChange={(v) => onChange({ ...parts, instruments: v === true ? [...INSTRUMENTS] : [] })} /></CheckRow>
      <InstrumentChips value={parts.instruments} onChange={(instruments) => onChange({ ...parts, instruments })} /></div>
  </fieldset>;
}
