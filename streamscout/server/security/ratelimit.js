"use strict";
// Fixed-window rate limiter in memory, keyed by IP or session [A06-2]. Bounded so it can't eat memory.

function makeRateLimiter({ windowMs, max, maxKeys = 10000 }) {
  const hits = new Map();
  return {
    // Returns 0 when allowed, otherwise the seconds to wait.
    check(key) {
      const now = Date.now();
      let e = hits.get(key);
      if (!e || now - e.start >= windowMs) {
        if (!e && hits.size >= maxKeys) {
          for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
          if (hits.size >= maxKeys) hits.delete(hits.keys().next().value);
        }
        e = { start: now, count: 0 };
        hits.set(key, e);
      }
      e.count++;
      return e.count > max ? Math.ceil((e.start + windowMs - now) / 1000) : 0;
    },
    reset(key) { hits.delete(key); },
    clear() { hits.clear(); },
  };
}

// Progressive delay after repeated failures (per IP): after 5 failures wait 1 min, doubling up to 15 min [A07-4].
function makeFailureTracker({ freeTries = 5, baseMs = 60_000, maxMs = 15 * 60_000, forgetMs = 24 * 3600_000, maxKeys = 10000 } = {}) {
  const state = new Map();
  const delayFor = (count) => (count < freeTries ? 0 : Math.min(maxMs, baseMs * 2 ** (count - freeTries)));
  return {
    // Seconds the caller must wait before another attempt (0 = go ahead).
    waitSeconds(key) {
      const s = state.get(key);
      if (!s) return 0;
      if (Date.now() - s.last > forgetMs) { state.delete(key); return 0; }
      return Math.max(0, Math.ceil((s.until - Date.now()) / 1000));
    },
    fail(key) {
      const now = Date.now();
      if (!state.has(key) && state.size >= maxKeys) state.delete(state.keys().next().value);
      const s = state.get(key) || { count: 0, until: 0, last: now };
      s.count++; s.last = now; s.until = now + delayFor(s.count);
      state.set(key, s);
      return s.count;
    },
    succeed(key) { state.delete(key); },
    delayFor,
    clear() { state.clear(); },
  };
}

module.exports = { makeRateLimiter, makeFailureTracker };
