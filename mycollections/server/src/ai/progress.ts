/**
 * How long a running "Suggest from the photo" still takes, from its own progress: the model calls it has done
 * (look at the photo, read each page, write) and how long they took on this machine, so the countdown follows
 * the real run instead of a past median that ends in "Almost done…" for minutes (1.5.6).
 * Before the first call ends: the usual time of past runs (timing.ts) shared over the calls still to come, so it
 * never says "Almost done…" while calls are left; before the run starts (waiting in line): the usual time.
 */
export interface LiveProgress { done: number; total: number; /** when the run itself began (after its wait in line) */ began: number; /** when the last model call ended */ lastAt: number }

/** Expected total seconds of the job, counted from `started` (its place in line included). */
export function liveExpected(job: { started: number; expected: number | null; progress?: LiveProgress }, now: number): number | null {
  const p = job.progress;
  if (!p || p.total < 1) return job.expected;
  // before the first call ends: a usual run's time shared over its calls (or a minute each without one); the
  // first call (the photo, and loading the model from disk) can take several, so it counts as at least 3 minutes
  const measured = p.done >= 1 && p.lastAt > p.began;
  const perCall = measured ? (p.lastAt - p.began) / p.done : Math.max(((job.expected ?? 0) * 1000) / p.total, 60_000);
  if (!measured) {
    const inFirst = Math.max(0, now - p.began);
    const remaining = perCall * (p.total - 1) + Math.max(Math.max(perCall, 180_000) - inFirst, 15_000);
    return Math.round((now - job.started + remaining) / 1000);
  }
  const left = Math.max(0, p.total - p.done);
  if (!left) return Math.round((now - job.started) / 1000) + 5;
  const inCall = Math.max(0, now - p.lastAt);
  // the call running now: what's left of a usual call, and never less than a few seconds while it runs
  const remaining = perCall * (left - 1) + Math.max(perCall - inCall, 5000);
  return Math.round((now - job.started + remaining) / 1000);
}
