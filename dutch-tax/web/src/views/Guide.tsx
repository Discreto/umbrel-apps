import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { YEARS, daysLeft, openYear, thisYear } from "@tax/shared";
import { Chips, PageHeader, Section } from "@/components/tax";
import { useData } from "@/lib/data";
import { steps, type Track } from "@/lib/guide";
import { useNav } from "@/lib/router";

export default function Guide() {
  const d = useData();
  const { go } = useNav();
  const y = d.cur;
  const [pick, setPick] = useState<Track | null>(null);
  const track: Track = pick ?? (y >= thisYear() ? "file" : "fix");
  const title = { file: "File a yearly return", fix: "Correct an earlier year", box3: "Report your box 3 actual return" }[track];
  const desc = track === "file" ? `The return for ${y} is filed in ${y + 1}: from 1 March, due 1 May ${y + 1}.`
    : openYear(y) ? `${y} can be changed until 31 December ${y + 5} (${daysLeft(y)} days left).`
    : y < thisYear() ? `${y} can no longer be changed: the 5-year window ended on 31 December ${y + 5}.` : `${y} has not been filed yet. Use “File a yearly return” first.`;
  const goCalc = <a href="#return" onClick={(e) => { e.preventDefault(); go("return"); }} className="underline underline-offset-4">Tax return {y}</a>;

  return <>
    <PageHeader title={<>Step-by-step guide · <span className="text-primary">{y}</span></>} description={desc}
      action={<Chips label="Tax year" items={YEARS.map((v) => [v, String(v)] as [number, string])} value={y} onPick={(v) => d.setCur(v)} className="max-w-full overflow-x-auto" />} />
    <div className="flex flex-col gap-4">
      <div className="segmented max-w-full overflow-x-auto" role="tablist">
        {([["file", "File a yearly return"], ["fix", "Correct an earlier year"], ["box3", "Box 3 actual return"]] as const).map(([k, l]) => <button key={k} aria-pressed={track === k} onClick={() => setPick(k)}>{l}</button>)}
      </div>
      <Section title={title}>
        <ol className="flex flex-col">
          {steps(track, y, goCalc).map((s, i) => (
            <li key={s.title} className="grid grid-cols-[2.25rem_1fr] gap-4 border-b py-5 first:pt-0 last:border-0 last:pb-0">
              <span className="flex size-8 items-center justify-center rounded-full bg-container-inset text-sm font-medium shadow-border-xs">{i + 1}</span>
              <div className="grid gap-2 text-sm leading-relaxed">
                <h3 className="text-base font-medium">{s.title}</h3>
                {s.body}
                {s.links.length > 0 && <div className="flex flex-wrap gap-x-4 gap-y-1">{s.links.map(([t, u]) => <a key={t} href={u} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground">{t}<ExternalLink className="size-3" /></a>)}</div>}
              </div>
            </li>
          ))}
        </ol>
      </Section>
      <p className="text-xs text-muted-foreground">Every step links to the Belastingdienst page it is based on. Menu names are as the Belastingdienst describes them and may change. Checked on 27 November 2026.</p>
    </div>
  </>;
}
