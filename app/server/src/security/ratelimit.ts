/** Fixed-window rate limiter kept in memory (A06-2, A06-3). Enough for one container on a home server. */
export class RateLimiter {
  private hits = new Map<string, { count: number; reset: number }>();
  constructor(private limit: number, private windowMs: number) {}
  /** Counts a hit; returns 0 when allowed, otherwise seconds until the window resets. */
  hit(key: string, now = Date.now()): number {
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.reset <= now) this.hits.delete(k);
    const h = this.hits.get(key);
    if (!h || h.reset <= now) { this.hits.set(key, { count: 1, reset: now + this.windowMs }); return 0; }
    h.count++;
    return h.count > this.limit ? Math.ceil((h.reset - now) / 1000) : 0;
  }
}

/** Progressive lockout after repeated failures (A07-4): 5 failures → 1 min, then doubling up to 15 min. */
export class Lockout {
  private state = new Map<string, { fails: number; until: number }>();
  constructor(private free = 5, private baseMs = 60_000, private maxMs = 15 * 60_000) {}
  /** Seconds the key is still locked, or 0. */
  lockedFor(key: string, now = Date.now()) { const s = this.state.get(key); return s && s.until > now ? Math.ceil((s.until - now) / 1000) : 0; }
  fail(key: string, now = Date.now()) {
    const s = this.state.get(key) || { fails: 0, until: 0 };
    s.fails++;
    if (s.fails >= this.free) s.until = now + Math.min(this.maxMs, this.baseMs * 2 ** (s.fails - this.free));
    this.state.set(key, s);
    return this.lockedFor(key, now);
  }
  reset(key: string) { this.state.delete(key); }
}
