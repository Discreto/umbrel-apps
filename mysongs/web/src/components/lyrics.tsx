/** Lyrics on a page: sections, breaks, and chords over the words when asked. Someone's own words: never translated. */
import type { Item, Line } from "@shared/lyrics";
import { t } from "@/lib/i18n";
import { clock, fine } from "@/lib/timing";
import { cn } from "@/lib/utils";

/** One line's words, with each chord standing over the syllable it belongs to. */
export function Words({ line, chords }: { line: Line; chords: boolean }) {
  if (!chords || !line.chords.length) return <>{line.text}</>;
  const cuts = [...line.chords].sort((a, b) => a.at - b.at);
  return <>{line.text.slice(0, cuts[0]!.at)}{cuts.map((c, i) => {
    const words = line.text.slice(c.at, cuts[i + 1]?.at ?? undefined);
    // the chord and its first word stay together; the rest of the words wrap as usual
    const first = words.split(" ", 1)[0]!;
    return <span key={i}><span className="inline-block text-left"><span className="block pr-[0.4em] text-[length:max(0.5em,0.75rem)] leading-tight font-medium opacity-80">{c.name}</span>{first || "\u00a0"}</span>{words.slice(first.length)}</span>;
  })}</>;
}

export function LyricsText({ items, chords, starts }: { items: Item[]; chords: boolean; starts?: (number | null)[] }) {
  return <div className="flex flex-col gap-1 text-base leading-relaxed" translate="no">
    {items.map((i, n) => i.kind === "line"
      ? <div key={n} className={cn("flex items-end gap-3", i.gap && "mt-4")}>{starts && <span className="w-14 shrink-0 text-right text-xs leading-6 text-muted-foreground tabular-nums">{starts[i.index] != null ? fine(starts[i.index]!) : "–"}</span>}
        <span className="min-w-0"><Words line={i} chords={chords} /></span></div>
      : i.kind === "chords" ? chords && <div key={n} className={cn("flex flex-wrap gap-x-4 font-medium text-muted-foreground", starts && "pl-[4.25rem]", i.gap && "mt-4")}>{i.names.map((c, k) => <span key={k}>{c}</span>)}</div>
      : <div key={n} className={cn("eyebrow flex items-center gap-2 text-muted-foreground", starts && "pl-[4.25rem]", (i.gap || n > 0) && "mt-4")}>{i.text}{i.kind === "break" && <span className="rounded-full bg-muted px-2 py-0.5 tracking-normal normal-case">{i.ms ? clock(i.ms) : t("break")}</span>}</div>)}
  </div>;
}
