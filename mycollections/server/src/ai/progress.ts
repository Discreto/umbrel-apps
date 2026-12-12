/**
 * How long a running "Suggest from the photo" still takes, from its own progress: the model calls it has done
 * (look at the photo, read each page, write) and how long they took on this machine, so the countdown follows
 * the real run instead of a past median that ends in "Almost done…" for minutes (1.5.6).
 * Before the first call ends there is nothing to go by yet: the usual time of past runs (timing.ts) is used.
 */
export interface LiveProgress { done: number; total: number; /** when the run itself began (after its wait in line) */ began: number; /** when the last model call ended */ lastAt: number }

/** Expected total seconds of the job, counted from `started` (its place in line included). */
export function liveExpected(job: { started: number; expected: number | null; progress?: LiveProgress }, now: number): number | null {
  const p = job.progress;
  if (!p || p.done < 1 || p.lastAt <= p.began) return job.expected;
  const perCall = (p.lastAt - p.began) / p.done;
  const left = Math.max(0, p.total - p.done);
  if (!left) return Math.round((now - job.started) / 1000) + 5;
  const inCall = Math.max(0, now - p.lastAt);
  // the call running now: what's left of a usual call, and never less than a few seconds while it runs
  const remaining = perCall * (left - 1) + Math.max(perCall - inCall, 5000);
  return Math.round((now - job.started + remaining) / 1000);
}
