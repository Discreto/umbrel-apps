/**
 * AI requests run in the background: a model on a home server can need minutes, longer than a tunnel or a phone keeps a
 * request open. The page gets a job and asks how it is going. Jobs live in memory; what they make is saved by the
 * job itself, so closing the page loses nothing, and after a restart the page offers to try again.
 */
import { HttpError, notFound } from "./security/http.js";
import { newId } from "./security/crypto.js";
import { newTicket } from "./ai/queue.js";
import { RateLimiter } from "./security/ratelimit.js";
import { logError } from "./security/log.js";

export interface Job { id: string; owner: string; /** what it is about: one at a time for each */ about: string; kind: string; ticket: string; startedAt: number; endedAt: number | null; result?: unknown; error?: { code: string; message: string } }

const KEEP_MS = 10 * 60_000;
export const MAX_AT_ONCE = 3;

export class Jobs {
  private jobs = new Map<string, Job>();
  /** how long each kind took lately (seconds), for the countdown */
  private usual = new Map<string, number>();
  private burst = new RateLimiter(40, 5 * 60_000);
  private day = new RateLimiter(600, 24 * 60 * 60_000);

  /** Throws when this person can't start one now (L-04). Called before anything is saved. */
  check(owner: string, about: string): void {
    const mine = [...this.jobs.values()].filter((j) => j.owner === owner && !j.endedAt);
    if (mine.some((j) => j.about === about)) throw new HttpError(409, "busy", "The AI is still answering. Wait for it to finish.");
    if (mine.length >= MAX_AT_ONCE) throw new HttpError(429, "busy", "The AI is still busy with your other requests. Try again in a moment.");
    if (this.burst.take(owner) || this.day.take(owner)) throw new HttpError(429, "rate_limited", "That's a lot of AI requests. Take a short break and try again.");
  }

  start(owner: string, about: string, kind: string, work: (ticket: string) => Promise<unknown>): Job {
    this.sweep();
    const job: Job = { id: newId(), owner, about, kind, ticket: newTicket(), startedAt: Date.now(), endedAt: null };
    this.jobs.set(job.id, job);
    void (async () => {
      try {
        job.result = await work(job.ticket);
        const s = (Date.now() - job.startedAt) / 1000, was = this.usual.get(kind);
        this.usual.set(kind, was === undefined ? s : was * 0.6 + s * 0.4);
      } catch (e) {
        if (e instanceof HttpError) job.error = { code: e.code, message: e.publicMessage };
        else { logError("job_failed", e, { kind }); job.error = { code: "internal", message: "Something went wrong. Try again." }; }
      }
      job.endedAt = Date.now();
    })();
    return job;
  }

  /** A person's own job; anyone else's is "not found" [A01-2]. */
  get(owner: string, id: string): Job {
    const j = this.jobs.get(id);
    if (!j || j.owner !== owner) throw notFound();
    return j;
  }
  running(owner: string, about: string): Job | undefined {
    return [...this.jobs.values()].find((j) => j.owner === owner && j.about === about && !j.endedAt);
  }
  view(j: Job) {
    return { id: j.id, kind: j.kind, state: !j.endedAt ? "running" : j.error ? "failed" : "done", seconds: Math.round(((j.endedAt ?? Date.now()) - j.startedAt) / 1000), expected: this.usual.get(j.kind) ?? null, result: j.result ?? null, error: j.error ?? null };
  }
  private sweep() { for (const [id, j] of this.jobs) if (j.endedAt && Date.now() - j.endedAt > KEEP_MS) this.jobs.delete(id); }
}
