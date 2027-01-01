/** What of a voucher is kept on a device, and when a copy is renewed or removed. */
export interface SlimVoucher {
  id: string; organisation: string; title: string; currency: string; amount: number | null; balance: number | null;
  expiresOn: string | null; codeFormat: string; codeHint: string; hasCode: boolean; hasPin: boolean; note: string; updatedAt: number;
}
/** With the code and PIN, as they are needed at the till. Offers, website, photos and files stay on the Umbrel. */
export interface SavedVoucher { voucher: SlimVoucher; code: string; pin: string }

export const slimVoucher = ({ id, organisation, title, currency, amount, balance, expiresOn, codeFormat, codeHint, hasCode, hasPin, note, updatedAt }: SlimVoucher): SlimVoucher =>
  ({ id, organisation, title, currency, amount, balance, expiresOn, codeFormat, codeHint, hasCode, hasPin, note, updatedAt });

/** What to do with a copy: "remove" when the voucher is used or gone, "keep" when nothing changed (its code isn't asked
 *  for again, as each time is logged as "Code shown"), else the new copy. Any other failure is thrown: the copy stays. */
export async function renewed<V extends SlimVoucher & { status: string }>(had: SavedVoucher, get: () => Promise<V>, reveal: () => Promise<{ code: string; pin: string }>): Promise<"remove" | "keep" | SavedVoucher> {
  let v: V;
  try { v = await get(); } catch (e) { if ((e as { status?: number }).status === 404) return "remove"; throw e; }
  if (v.status !== "active") return "remove";
  if (v.updatedAt === had.voucher.updatedAt) return "keep";
  return { voucher: slimVoucher(v), ...(await reveal()) };
}

/** Days left on a date, counted on the device's own day: the copy may be weeks old. null = no expiry date. */
export function daysLeftOn(expiresOn: string | null, now = new Date()): number | null {
  if (!expiresOn) return null;
  return Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400e3);
}
