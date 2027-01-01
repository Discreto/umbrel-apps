/** A song's chords on its page: for which instrument, the capo, how to play them, and a sheet to take away. */
import { Download, Guitar, Pencil } from "lucide-react";
import { useMemo, useState } from "react";
import type { Item } from "@shared/lyrics";
import { ChordShapes } from "@/components/chord-shapes";
import { InstrumentChips, InstrumentSelect } from "@/components/instrument-select";
import { FormPanel, Section } from "@/components/kit/blocks";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { errorText } from "@/lib/api";
import { chordSheet } from "@/lib/chord-sheet";
import { t } from "@/lib/i18n";
import { easyCapo, forInstrument, INSTRUMENTS, LABEL, namesIn, type Instrument } from "@/lib/instruments";
import { saveText } from "@/lib/save-text";
import { useNav } from "@/lib/router";
import { inputOf, saveSong, type Song } from "@/lib/songs";
import { notify } from "@/lib/toast";

export function ChordsSection({ song, items, instrument, onInstrument, onChange }: { song: Song; items: Item[]; instrument: Instrument; onInstrument: (i: Instrument) => void; onChange: (s: Song) => void }) {
  const { go } = useNav();
  const [taking, setTaking] = useState(false), [which, setWhich] = useState<Instrument[]>([...INSTRUMENTS]);
  const names = useMemo(() => namesIn(items), [items]), own = useMemo(() => namesIn(forInstrument(items, instrument, song.capo)), [items, instrument, song.capo]), easy = useMemo(() => easyCapo([...new Set(names)]), [names]);
  const capo = async (n: number) => { try { onChange(await saveSong(song.id, { ...inputOf(song), capo: n })); } catch (e) { notify(errorText(e), true); } };
  return <Section title={<><Guitar className="size-4" />{t("Chords")}</>} contentClassName="flex flex-col items-start gap-4">
    {!names.length ? <><p className="text-sm text-muted-foreground">{song.audio ? t("MySongs can listen to the song file and write the chords over the lyrics. You then correct what it got wrong.") : t("Add a song file to have its chords found, or put them in yourself.")}</p>
        <Button variant={song.audio ? "default" : "outline"} onClick={() => go(`chords/${song.id}`)}><Guitar />{song.audio ? t("Find the chords") : t("Add chords")}</Button></>
      : <>
        <div className="flex w-full flex-wrap items-center gap-3"><InstrumentSelect value={instrument} onChange={onInstrument} />
          {instrument === "guitar" && <label className="flex items-center gap-2 text-sm">{t("Capo")}<NativeSelect size="sm" value={song.capo} onChange={(e) => void capo(Number(e.target.value))}>{Array.from({ length: 12 }, (_, n) => <NativeSelectOption key={n} value={n}>{n || t("None")}</NativeSelectOption>)}</NativeSelect></label>}</div>
        {instrument === "guitar" && easy > 0 && easy !== song.capo && <p className="text-sm text-muted-foreground">{t("With a capo on fret {n} most chords are easy open ones.", { n: easy })} <button type="button" className="font-medium text-foreground underline underline-offset-4" onClick={() => void capo(easy)}>{t("Use it")}</button></p>}
        <ChordShapes names={own} instrument={instrument} />
        {instrument === "bass" && <p className="text-sm text-muted-foreground">{t("The note to play under each chord: {x}", { x: [...new Set(own)].join(", ") })}</p>}
        <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => go(`chords/${song.id}`)}><Pencil />{t("Correct")}</Button><Button variant="outline" onClick={() => setTaking(true)}><Download />{t("Download chords")}</Button></div></>}
    {taking && <FormPanel title={t("Download chords")} description={t("A text file with the words and the chords above them, to print or send.")} onClose={() => setTaking(false)}
      footer={<><Button variant="ghost" onClick={() => setTaking(false)}>{t("Cancel")}</Button><Button disabled={!which.length} onClick={() => { saveText(chordSheet(song, items, which, (i) => t(LABEL[i]) + (i === "guitar" && song.capo ? `, ${t("capo {n}", { n: song.capo })}` : "")), `${song.title}.txt`); setTaking(false); }}><Download />{t("Download")}</Button></>}>
      <div className="flex items-center justify-between gap-3"><span className="text-sm font-medium">{t("Chords for")}</span><Button size="sm" variant="ghost" onClick={() => setWhich(which.length === INSTRUMENTS.length ? [] : [...INSTRUMENTS])}>{which.length === INSTRUMENTS.length ? t("None") : t("All")}</Button></div>
      <InstrumentChips value={which} onChange={setWhich} /></FormPanel>}
  </Section>;
}
