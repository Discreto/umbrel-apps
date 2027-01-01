import { describe, expect, it } from "vitest";
import { CODES_AT_ONCE, daysLeftOn, keepAll, renewed, slimVoucher, type SavedVoucher } from "../web/src/lib/slim-voucher.js";

const v = { id: "v", organisation: "IKEA", title: "", currency: "EUR", amount: 5000, balance: 5000, expiresOn: "2030-06-01", codeFormat: "", codeHint: "1234", hasCode: true, hasPin: false, note: "", updatedAt: 1, status: "active", offersUrl: "https://x.example", files: [1] };
const had: SavedVoucher = { voucher: slimVoucher(v), code: "old", pin: "" };
const fail = (status: number) => async () => { throw Object.assign(new Error("x"), { status }); };
const never = async () => { throw new Error("the code must not be asked for"); };

describe("a voucher kept on a device", () => {
  it("leaves offers and files out", () => { expect(had.voucher).not.toHaveProperty("offersUrl"); expect(had.voucher).not.toHaveProperty("files"); });
  it("goes away when used or deleted", async () => {
    expect(await renewed(had, async () => ({ ...v, status: "used", updatedAt: 2 }), never)).toBe("remove");
    expect(await renewed(had, fail(404), never)).toBe("remove");
  });
  it("stays when the Umbrel can't be reached or the session ended", async () => {
    await expect(renewed(had, fail(0), never)).rejects.toThrow();
    await expect(renewed(had, fail(401), never)).rejects.toThrow();
  });
  it("asks for the code again only after a change", async () => {
    expect(await renewed(had, async () => v, never)).toBe("keep");
    expect(await renewed(had, async () => ({ ...v, balance: 100, updatedAt: 2 }), async () => ({ code: "new", pin: "1" }))).toMatchObject({ voucher: { balance: 100 }, code: "new", pin: "1" });
  });
  it("counts the days left on the device's own day", () => {
    const noon = new Date(2030, 4, 31, 23, 30);
    expect([daysLeftOn("2030-06-01", noon), daysLeftOn("2030-05-31", noon), daysLeftOn("2030-05-30", noon), daysLeftOn(null, noon)]).toEqual([1, 0, -1, null]);
  });
});

describe("keeping all vouchers", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...v, id: `v${i}` }));
  const code = async (x: { id: string }) => ({ code: `code-${x.id}`, pin: "" });
  it("reads codes only for new and changed vouchers and drops those no longer in use", async () => {
    const asked: string[] = [], a = { ...v, id: "a" }, b = { ...v, id: "b", updatedAt: 2 }, c = { ...v, id: "c" };
    const before = ["a", "b", "used"].map((id) => ({ voucher: slimVoucher({ ...v, id }), code: "old", pin: "" }));
    const r = await keepAll([a, b, c], before, async (x) => { asked.push(x.id); return code(x); });
    expect(asked).toEqual(["b", "c"]);
    expect(r).toMatchObject({ left: 0, all: [{ id: "a", data: { code: "old" } }, { id: "b", data: { code: "code-b" } }, { id: "c" }] });
  });
  it("stays under the Umbrel's limit and goes on from there the next time", async () => {
    const list = many(CODES_AT_ONCE + 5), first = await keepAll(list, [], code);
    expect([first.all.length, first.left]).toEqual([CODES_AT_ONCE, 5]);
    const second = await keepAll(list, first.all.map((x) => x.data), code);
    expect([second.all.length, second.left]).toEqual([CODES_AT_ONCE + 5, 0]);
  });
  it("keeps what is done and the older copies when reading stops halfway", async () => {
    const list = many(4).map((x) => ({ ...x, updatedAt: 2 }));
    const r = await keepAll(list, [{ voucher: slimVoucher({ ...v, id: "v3" }), code: "old", pin: "" }], async (x) => { if (x.id !== "v0") throw new Error("429"); return code(x); });
    expect(r.left).toBe(3);
    expect(r.all.map((x) => [x.id, x.data.code])).toEqual([["v0", "code-v0"], ["v3", "old"]]);
  });
});
