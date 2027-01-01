/** What to hold down for each chord of a song, for one instrument. Chord names and notes are never translated. */
import { partsOf, notesOf, usesFlats } from "@/lib/chords";
import { t } from "@/lib/i18n";
import { fingering, noteNames, type Instrument } from "@/lib/instruments";

/** Strings as on the neck, nut on top; a number beside it says at which fret the picture starts. */
function Frets({ at }: { at: number[] }) {
  const held = at.filter((f) => f > 0), top = Math.max(0, ...held) <= 4 ? 1 : Math.min(...held), n = at.length, W = (n - 1) * 10, x = (i: number) => 12 + i * 10;
  // several strings down at the lowest fret, none open: one finger across
  const low = Math.min(...held), bar = !at.includes(0) && at.filter((f) => f === low).length > 1 ? [at.indexOf(low), at.lastIndexOf(low)] as const : null;
  return <svg viewBox={`0 0 ${W + 24} 72`} className="h-[72px]" aria-hidden="true">
    {at.map((f, i) => <text key={i} x={x(i)} y="8" textAnchor="middle" className="fill-muted-foreground text-[8px]">{f < 0 ? "×" : f === 0 ? "○" : ""}</text>)}
    <g className="stroke-current" strokeWidth="1" opacity="0.45">{at.map((_, i) => <line key={i} x1={x(i)} x2={x(i)} y1="12" y2="68" />)}{[0, 1, 2, 3, 4].map((k) => <line key={k} x1="12" x2={12 + W} y1={12 + k * 14} y2={12 + k * 14} />)}</g>
    {top === 1 ? <line x1="11" x2={13 + W} y1="12" y2="12" className="stroke-current" strokeWidth="3" /> : <text x="1" y="22" className="fill-muted-foreground text-[8px]">{top}</text>}
    {bar && <rect x={x(bar[0]) - 3.5} width={(bar[1] - bar[0]) * 10 + 7} y={12 + (low - top) * 14 + 3.5} height="7" rx="3.5" className="fill-current" />}
    {at.map((f, i) => f > 0 && <circle key={i} cx={x(i)} cy={12 + (f - top) * 14 + 7} r="3.8" className="fill-current" />)}
  </svg>;
}
const WHITE = [0, 2, 4, 5, 7, 9, 11], BLACK: [number, number][] = [[1, 1], [3, 2], [6, 4], [8, 5], [10, 6]];
function Keys({ name }: { name: string }) {
  const p = partsOf(name)!, on = new Set(notesOf(p).map((n) => (n < p.root ? n + 12 : n)));
  const white = [...WHITE, ...WHITE.map((n) => n + 12)], black = [...BLACK, ...BLACK.map(([n, k]) => [n + 12, k + 7] as [number, number])];
  return <svg viewBox="0 0 114 44" className="h-[52px]" aria-hidden="true">
    {white.map((n, i) => <rect key={n} x={1 + i * 8} y="1" width="8" height="42" rx="1" strokeWidth="0.8" className={on.has(n) ? "fill-primary stroke-muted-foreground" : "fill-card stroke-muted-foreground"} />)}
    {black.map(([n, k]) => <rect key={n} x={1 + k * 8 - 2.5} y="1" width="5" height="26" rx="0.8" strokeWidth="0.8" className={on.has(n) ? "fill-primary stroke-background" : "fill-muted-foreground stroke-background"} />)}
  </svg>;
}

export function ChordShapes({ names, instrument }: { names: string[]; instrument: Instrument }) {
  const all = [...new Set(names)].filter(partsOf), flats = usesFlats(names);
  // the bass reads single notes: there is no shape to show
  if (!all.length || instrument === "bass") return null;
  return <ul className="flex flex-wrap gap-2" aria-label={t("How to play them")} translate="no">{all.map((n) => {
    const at = instrument === "guitar" || instrument === "ukulele" ? fingering(n, instrument) : null, notes = noteNames(n, flats).join(" ");
    return <li key={n} className="flex min-w-16 flex-col items-center gap-1 rounded-xl border px-2 py-2" title={notes}>
      <span className="text-sm font-semibold">{n}</span>
      {at && at.some((f) => f >= 0) ? <><Frets at={at} /><span className="sr-only">{at.map((f) => (f < 0 ? "x" : f)).join(" ")}</span></> : instrument === "piano" ? <Keys name={n} /> : null}
      {!at && <span className="text-xs text-muted-foreground">{notes}</span>}</li>;
  })}</ul>;
}
