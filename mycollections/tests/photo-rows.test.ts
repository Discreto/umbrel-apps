/** The items shown like MyGallery (1.23.0): justified rows. */
import { describe, expect, it } from "vitest";
import { justify } from "../web/src/lib/photo-shape.js";

const widthOf = (r: { items: { w: number }[] }, gap: number) => r.items.reduce((a, x) => a + x.w, 0) + gap * (r.items.length - 1);

describe("justified rows", () => {
  const shapes = [4 / 3, 3 / 4, 1, 2.6, 0.5, 1, 1.5, 0.8, 1, 1.2, 0.7];
  it("fills the width in every row but the last, and keeps the order and each photo's shape", () => {
    const rows = justify(shapes, (x) => x, 340, 110, 4);
    expect(rows.flatMap((r) => r.items.map((i) => i.x))).toEqual(shapes);
    for (const r of rows.slice(0, -1)) { expect(widthOf(r, 4)).toBeCloseTo(340, 5); expect(r.h).toBeLessThanOrEqual(110); }
    for (const r of rows) for (const i of r.items) expect(i.w / r.h).toBeCloseTo(i.x, 5);
  });
  it("never makes the last row taller than the target, nor any row wider than the screen", () => {
    expect(justify([1], (x) => x, 340, 110, 4)).toEqual([{ h: 110, items: [{ x: 1, w: 110 }] }]);
    for (const r of justify([3, 3, 3, 3, 3], (x) => x, 300, 220, 4)) expect(widthOf(r, 4)).toBeLessThanOrEqual(300.001);
  });
  it("limits extreme shapes and treats an unknown one as square", () => {
    const [r] = justify([20, 0.01, Number.NaN], (x) => x, 5000, 100, 4);
    expect(r!.items.map((i) => Math.round(i.w))).toEqual([300, 33, 100]);
  });
  it("gives no rows for no photos", () => expect(justify([], () => 1, 300, 110, 4)).toEqual([]));
});
