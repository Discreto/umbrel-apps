/** The vouchers someone keeps on this device, with their code and PIN: chosen one by one, or all of them (Settings). */
import { api } from "./api";
import { keptFor, listSaved, putSaved, removeSaved, renewSaved, replaceKept } from "./saved";
import { keepAll, renewed, slimVoucher, type SavedVoucher } from "./slim-voucher";
import { getVoucher, listVouchers, type Voucher } from "./vouchers";

const reveal = async (v: Pick<Voucher, "id" | "hasCode" | "hasPin">) => {
  if (!v.hasCode && !v.hasPin) return { code: "", pin: "" };
  const { code, pin } = await api<{ code: string; pin: string }>("POST", `/api/vouchers/${encodeURIComponent(v.id)}/reveal`);
  return { code, pin };
};
export async function saveVoucher(user: string, id: string): Promise<void> {
  const v = await getVoucher(id);
  await putSaved<SavedVoucher>(user, id, { voucher: slimVoucher(v), ...(await reveal(v)) });
}
/** Every voucher in use, in the place of what was saved. Returns how many are still to come. */
export async function renewAll(user: string): Promise<number> {
  const list = await listVouchers("active");
  const { all, left } = await keepAll(list, (await listSaved<SavedVoucher>()).filter((x) => x.user === user).map((x) => x.data), reveal);
  if (list.length && !all.length) throw new Error("nothing could be saved");
  await replaceKept(user, all);
  return left;
}
/** Brings the saved vouchers up to date; used and deleted ones leave this device. */
export async function renewVouchers(user: string): Promise<void> {
  if ((await keptFor()) === user) { await renewAll(user); return; }
  for (const { id, data } of await listSaved<SavedVoucher>()) {
    let v: Voucher | undefined;
    const next = await renewed(data, async () => (v = await getVoucher(id)), () => reveal(v!));
    if (next === "remove") await removeSaved(id); else if (next !== "keep") await renewSaved(user, id, next);
  }
}
