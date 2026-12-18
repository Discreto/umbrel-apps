/** Flight pieces used on several screens: the status pill, one airport's side, the list card and the side panel. */
import { ArrowRight, Plane } from "lucide-react";
import { useEffect, useState } from "react";
import { Flag } from "@/components/kit/flag";
import { clock, dayAt, duration, listFlights, statusOf, TONE, until, when, type Flight, type Place } from "@/lib/flights";
import { regionName, t } from "@/lib/i18n";
import { useNav } from "@/lib/router";
import { cn } from "@/lib/utils";

export function StatusPill({ f, className }: { f: Flight; className?: string }) {
  const s = statusOf(f);
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONE[s.tone], className)}>{s.label}</span>;
}

/** Big time (struck-through schedule when it moved: green when earlier, red when later), airport code, city with flag. */
export function Side({ p, align = "left", big = false }: { p: Place; align?: "left" | "right"; big?: boolean }) {
  const moved = p.scheduled && when(p) && Math.abs(when(p)! - p.scheduled) >= 60_000;
  // earlier than planned is good news (green), later is bad (red)
  const early = moved && when(p)! < p.scheduled!;
  return <div className={cn("flex min-w-0 flex-col", align === "right" && "items-end text-right")}>
    <div className={cn("flex items-baseline gap-1.5 tabular-nums", align === "right" && "flex-row-reverse")}>
      <span className={cn("font-medium", big ? "text-3xl" : "text-xl", moved && (early ? "text-positive" : "text-negative"))}>{clock(when(p), p.offset)}</span>
      {moved && <span className="text-xs text-muted-foreground line-through">{clock(p.scheduled, p.offset)}</span>}
    </div>
    <div className={cn("font-medium", big ? "text-lg" : "text-sm")} translate="no">{p.iata || "—"}</div>
    <div className={cn("flex max-w-full items-center gap-1.5 text-xs text-muted-foreground", align === "right" && "flex-row-reverse")}>
      {p.country && <Flag code={p.country} name={regionName(p.country)} size="sm" />}
      <span className="truncate" translate="no">{p.city || p.name}</span>
    </div>
  </div>;
}

export function FlightCard({ f }: { f: Flight }) {
  const { go } = useNav();
  const dep = when(f.dep), arr = when(f.arr);
  return <button type="button" onClick={() => go(`flight/${f.id}`)} className="flex w-full flex-col gap-3 rounded-xl bg-card p-4 text-left shadow-border-xs transition-shadow hover:shadow-md">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <span className="font-medium" translate="no">{f.number}</span>
        {f.airline && <span className="truncate text-muted-foreground" translate="no">{f.airline}</span>}
      </div>
      <div className="flex items-center gap-2">
        {!f.over && <span className="text-xs text-muted-foreground whitespace-nowrap">{until(dep)}</span>}
        <StatusPill f={f} />
      </div>
    </div>
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
      <Side p={f.dep} />
      <div className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
        <div className="flex items-center gap-1"><span className="h-px w-6 bg-border sm:w-12" /><Plane className="size-4" /><span className="h-px w-6 bg-border sm:w-12" /></div>
        {dep && arr && <span className="whitespace-nowrap">{duration(arr - dep)}</span>}
      </div>
      <Side p={f.arr} align="right" />
    </div>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span>{dayAt(dep, f.dep.offset, true)}</span>
      {f.dep.terminal && <span>{t("Terminal {x}", { x: f.dep.terminal })}</span>}
      {f.dep.gate && <span className="font-medium text-foreground">{t("Gate {x}", { x: f.dep.gate })}</span>}
      {f.seat && <span>{t("Seat {x}", { x: f.seat })}</span>}
      {f.arr.baggage && <span>{t("Belt {x}", { x: f.arr.baggage })}</span>}
    </div>
  </button>;
}

/** Side panel: the next flight in short, then the ones after it. */
export function UpcomingPanel({ onNavigate }: { onNavigate: () => void }) {
  const { go, view, id } = useNav();
  const [list, setList] = useState<Flight[] | null>(null);
  useEffect(() => {
    const load = () => listFlights("upcoming").then(setList, () => setList([]));
    void load();
    window.addEventListener("flights-changed", load);
    return () => window.removeEventListener("flights-changed", load);
  }, []);
  const next = list?.find((f) => !f.over);
  return <div className="flex flex-col gap-4">
    <div><div className="text-sm text-muted-foreground">{t("Next flight")}</div>
      {next ? <div className="text-2xl font-medium tabular-nums">{next.dep.actual ? t("In the air") : until(when(next.dep)) || clock(when(next.dep), next.dep.offset)}</div>
        : <div className="text-2xl font-medium">{list ? t("None planned") : "…"}</div>}</div>
    <div className="flex flex-col gap-1">
      {(list ?? []).map((f) => <button key={f.id} type="button" onClick={() => { go(`flight/${f.id}`); onNavigate(); }}
        className={cn("flex flex-col gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-accent", view === "flight" && id === f.id && "bg-accent")}>
        <div className="flex items-center justify-between gap-2 text-sm"><span className="flex items-center gap-1.5 font-medium" translate="no">{f.dep.iata}<ArrowRight className="size-3.5 text-muted-foreground" />{f.arr.iata}</span><StatusPill f={f} /></div>
        <div className="text-xs text-muted-foreground"><span translate="no">{f.number}</span> · {dayAt(when(f.dep), f.dep.offset)} · {clock(when(f.dep), f.dep.offset)}</div>
      </button>)}
    </div>
  </div>;
}
