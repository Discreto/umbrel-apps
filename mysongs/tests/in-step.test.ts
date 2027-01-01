import { expect, it } from "vitest";
import { inStep } from "../web/src/lib/in-step.js";

const list = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: `s${n}`, updatedAt: n }));
const fail = (status: number) => Object.assign(new Error("x"), { status });

it("fetches only what is new or changed, and keeps the order", async () => {
  const asked: string[] = [];
  const had = new Map([["s1", { id: "s1", updatedAt: 1, old: true }], ["s2", { id: "s2", updatedAt: 99, old: true }], ["gone", { id: "gone", updatedAt: 1, old: true }]]);
  const out = await inStep(list, had, async (x) => { asked.push(x.id); return { ...x, old: false }; });
  expect(asked).not.toContain("s1"); expect(asked).toContain("s2");
  expect(out.map((x) => x.id)).toEqual(list.map((x) => x.id));
  expect(out[0]!.old).toBe(true);
});
it("leaves out what was deleted meanwhile", async () => {
  expect((await inStep(list, new Map<string, { id: string; updatedAt: number }>(), async (x) => { if (x.id === "s3") throw fail(404); return x; })).length).toBe(7);
});
it("never gives half a copy when the connection or the session ends", async () => {
  for (const s of [0, 401, 500]) await expect(inStep(list, new Map<string, { id: string; updatedAt: number }>(), async (x) => { if (x.id === "s5") throw fail(s); return x; })).rejects.toThrow();
});
