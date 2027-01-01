/** The vouchers someone keeps on this device, one by one, with their code and PIN. */
import { api } from "./api";
import { listSaved, putSaved, removeSaved, renewSaved } from "./saved";
import { renewed, slimVoucher, type SavedVoucher } from "./slim-voucher";
import { getVoucher, type Voucher } from "./vouchers";

const reveal = async (v: Pick<Voucher, "id" | "hasCode" | "hasPin">) => {
  if (!v.hasCode && !v.hasPin) return { code: "", pin: "" };
  const { code, pin } = await api<{ code: string; pin: string }>("POST", `/api/vouchers/${encodeURIComponent(v.id)}/reveal`);
  return { code, pin };
};
export async function saveVoucher(user: string, id: string): Promise<void> {
  const v = await getVoucher(id);
  await putSaved<SavedVoucher>(user, id, { voucher: slimVoucher(v), ...(await reveal(v)) });
}
/** Brings the saved vouchers up to date; used and deleted ones leave this device. */
export async function renewVouchers(user: string): Promise<void> {
  for (const { id, data } of await listSaved<SavedVoucher>()) {
    let v: Voucher | undefined;
    const next = await renewed(data, async () => (v = await getVoucher(id)), () => reveal(v!));
    if (next === "remove") await removeSaved(id); else if (next !== "keep") await renewSaved(user, id, next);
  }
}
