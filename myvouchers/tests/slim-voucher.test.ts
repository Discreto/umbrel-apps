import { describe, expect, it } from "vitest";
import { daysLeftOn, renewed, slimVoucher, type SavedVoucher } from "../web/src/lib/slim-voucher.js";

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
