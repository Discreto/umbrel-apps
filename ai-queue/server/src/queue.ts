/**
 * The line itself: one request runs at a time (Ollama answers one at a time anyway, and a home server's CPU
 * has no room for two models), the rest wait in arrival order. It lives in memory only: after a restart the
 * apps simply send their requests again. Nothing about a request's content is kept here, only who asked
 * (the app), which model, and since when.
 */
export interface Ticket {
  /** the caller's own id for this request (header x-queue-ticket), to ask for its position */
  id: string;
  app: string;
  /** the app's display name, e.g. "CV Matcher" */
  label: string;
  model: string;
  queuedAt: number;
  startedAt: number | null;
}

export class QueueFullError extends Error {}
export class WaitTimeoutError extends Error {}
export class CancelledError extends Error {}

interface Entry { t: Ticket; go: () => void; fail: (e: Error) => void; timer: NodeJS.Timeout | null }

export class AiQueue {
  private readonly line: Entry[] = [];
  private running: Entry | null = null;

  constructor(private readonly limits: { maxWaiting: number; maxWaitingPerApp: number; maxWaitMs: number }, private readonly now: () => number = Date.now) {}

  /**
   * Joins the line. Resolves with a release function once it is this request's turn (call it exactly when the
   * request has finished, failed or was abandoned); rejects when the line is full, the wait was too long, or the
   * caller gave up (signal).
   */
  enter(t: Omit<Ticket, "queuedAt" | "startedAt">, signal?: AbortSignal): Promise<() => void> {
    const waiting = this.line.length;
    if (waiting >= this.limits.maxWaiting) return Promise.reject(new QueueFullError(`${waiting} requests are already waiting.`));
    if (this.line.filter((e) => e.t.app === t.app).length >= this.limits.maxWaitingPerApp) return Promise.reject(new QueueFullError("This app already has the most requests waiting."));
    if (signal?.aborted) return Promise.reject(new CancelledError("Cancelled."));
    return new Promise((resolve, reject) => {
      const ticket: Ticket = { ...t, queuedAt: this.now(), startedAt: null };
      let released = false;
      const entry: Entry = {
        t: ticket, timer: null,
        go: () => {
          signal?.removeEventListener("abort", onAbort);
          if (entry.timer) clearTimeout(entry.timer);
          ticket.startedAt = this.now();
          this.running = entry;
          resolve(() => { if (released) return; released = true; if (this.running === entry) this.running = null; this.pump(); });
        },
        fail: (e) => { signal?.removeEventListener("abort", onAbort); if (entry.timer) clearTimeout(entry.timer); reject(e); },
      };
      const leave = (e: Error) => { const i = this.line.indexOf(entry); if (i >= 0) { this.line.splice(i, 1); entry.fail(e); } };
      const onAbort = () => leave(new CancelledError("Cancelled."));
      signal?.addEventListener("abort", onAbort, { once: true });
      entry.timer = setTimeout(() => leave(new WaitTimeoutError("Waited too long for Ollama.")), this.limits.maxWaitMs);
      entry.timer.unref?.();
      this.line.push(entry);
      this.pump();
    });
  }

  private pump(): void {
    if (this.running) return;
    const next = this.line.shift();
    if (next) next.go();
  }

  /**
   * Where an app's own request stands: 0 = running now, n = n requests ahead of it (with their apps' names).
   * null when this app has no such request (another app's tickets can't be looked up).
   */
  position(app: string, ticket: string): { position: number; ahead: string[]; waitingSeconds: number } | null {
    const now = this.now();
    if (this.running && this.running.t.app === app && this.running.t.id === ticket) return { position: 0, ahead: [], waitingSeconds: 0 };
    const i = this.line.findIndex((e) => e.t.app === app && e.t.id === ticket);
    if (i < 0) return null;
    const before = [...(this.running ? [this.running] : []), ...this.line.slice(0, i)];
    return { position: before.length, ahead: before.map((e) => e.t.label), waitingSeconds: Math.round((now - this.line[i]!.t.queuedAt) / 1000) };
  }

  /** The whole line without ids, for the status page and any app: app name, model and how long. */
  snapshot(): { running: { app: string; model: string; seconds: number } | null; waiting: { app: string; model: string; seconds: number }[] } {
    const now = this.now();
    const show = (e: Entry, since: number) => ({ app: e.t.label, model: e.t.model, seconds: Math.max(0, Math.round((now - since) / 1000)) });
    return {
      running: this.running ? show(this.running, this.running.t.startedAt ?? now) : null,
      waiting: this.line.map((e) => show(e, e.t.queuedAt)),
    };
  }
}
