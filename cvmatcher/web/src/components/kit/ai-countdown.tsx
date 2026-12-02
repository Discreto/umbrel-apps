/**
 * How long until the AI is done: a countdown from the time it usually takes (each app works that out from
 * how long its last runs took), not a stopwatch of how long it has been running. Every AI wait in every app
 * uses this, so they all look and read the same.
 *
 *   <AiCountdown elapsed={secondsRunning} expected={usualSeconds} />          a line with a bar
 *   <AiCountdown elapsed={…} expected={…} compact />                          text only (in buttons)
 *
 * It ticks every second by itself between the app's own updates. Without an expected time yet (the very
 * first run) it says it's working out how long it takes; past the expected time it says it's almost done,
 * then (well past it) that it's taking longer than usual. It never counts below zero.
 */
import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** "About 2 min left", "About 40 s left": minutes above a minute (rounded up), else seconds in fives. */
export function timeLeftText(seconds: number): string {
  if (seconds >= 60) return t("About {x} left", { x: t("{x} min", { x: Math.ceil(seconds / 60) }) });
  return t("About {x} left", { x: t("{x} s", { x: Math.max(5, Math.ceil(seconds / 5) * 5) }) });
}

/** Seconds running now, ticking locally from the last value the app passed in. */
function useTicking(elapsed: number, running: boolean): number {
  const base = useRef({ elapsed, at: Date.now() });
  const [, setTick] = useState(0);
  useEffect(() => { base.current = { elapsed, at: Date.now() }; }, [elapsed]);
  useEffect(() => {
    if (!running) return;
    const h = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(h);
  }, [running]);
  return base.current.elapsed + (Date.now() - base.current.at) / 1000;
}

export function countdownState(now: number, expected: number | null | undefined) {
  if (!expected || expected <= 0) return { text: t("Working out how long this takes…"), fraction: null as number | null };
  const left = expected - now;
  if (left > 0) return { text: timeLeftText(left), fraction: Math.min(0.98, now / expected) };
  return { text: now > expected * 1.5 + 30 ? t("Taking longer than usual…") : t("Almost done…"), fraction: 0.98 };
}

export function AiCountdown({ elapsed = 0, expected, compact, running = true, className }: {
  /** seconds it has been running (0 when it's about to start) */
  elapsed?: number;
  /** seconds it usually takes; null/undefined while there's nothing to go by yet */
  expected?: number | null;
  /** text only, for inside a button or a sentence */
  compact?: boolean;
  running?: boolean;
  className?: string;
}) {
  const now = useTicking(elapsed, running);
  const { text, fraction } = countdownState(now, expected);
  if (compact) return <span className={cn("tabular-nums whitespace-nowrap", className)}>{text}</span>;
  return <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
    <span className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 shrink-0 animate-spin" /><span className="tabular-nums">{text}</span></span>
    <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={t("AI progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}>
      {fraction === null ? <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/40" /> : <div className="h-full rounded-full bg-primary transition-[width] duration-1000 ease-linear" style={{ width: `${fraction * 100}%` }} />}
    </div>
  </div>;
}
