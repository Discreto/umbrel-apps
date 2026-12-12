import { describe, expect, it } from "vitest";
import { liveExpected } from "../server/src/ai/progress.js";

describe("the countdown follows the run itself (1.5.6)", () => {
  const t0 = 1_000_000;
  it("uses the usual time until the first model call has finished", () => {
    expect(liveExpected({ started: t0, expected: 540 }, t0 + 30_000)).toBe(540);
    expect(liveExpected({ started: t0, expected: null, progress: { done: 0, total: 10, began: t0, lastAt: t0 } }, t0 + 30_000)).toBeNull();
  });
  it("estimates the rest from how long its calls took on this machine", () => {
    // 3 of 10 calls in 6 minutes (2 min each), 30 s into the 4th: 1.5 min of it + 6 calls × 2 min left
    const job = { started: t0, expected: 540, progress: { done: 3, total: 10, began: t0, lastAt: t0 + 360_000 } };
    expect(liveExpected(job, t0 + 390_000)).toBe(390 + 90 + 720);
    // a slow call: never "done" while calls are left
    expect(liveExpected(job, t0 + 600_000)).toBe(600 + 5 + 720);
  });
  it("counts the wait in line in the total, and ends just after the last call", () => {
    const job = { started: t0, expected: 540, progress: { done: 2, total: 4, began: t0 + 60_000, lastAt: t0 + 180_000 } };
    expect(liveExpected(job, t0 + 180_000)).toBe(180 + 60 + 60);
    expect(liveExpected({ ...job, progress: { ...job.progress, done: 4 } }, t0 + 300_000)).toBe(305);
  });
});
